//! Pollinations 金鑰管理。金鑰在鑰匙圈，資料庫只記錄「有設定」與層級。

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::database::connection::create_connection;
use crate::services::image_ai::{ImageClient, ImageService};
use crate::services::key_store::{
    keep_key_if_saved, system_store, SecretStore, IN_KEYCHAIN, POLLINATIONS_ACCOUNT,
};

/// 給畫面看的狀態，不含金鑰本身
#[derive(Debug, Serialize, PartialEq)]
pub struct PollinationsTokenInfo {
    pub token_tier: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct TokenTestResult {
    pub valid: bool,
    pub message: String,
}

fn save_token(
    conn: &mut Connection,
    store: &dyn SecretStore,
    token: &str,
    tier: &str,
) -> Result<(), String> {
    let token = token.trim();
    if token.is_empty() {
        return Err("請先輸入 API token".to_string());
    }
    keep_key_if_saved(store, POLLINATIONS_ACCOUNT, token, || {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM pollinations_tokens", []).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO pollinations_tokens (user_name, api_token, token_tier, is_active)
             VALUES ('default', ?1, ?2, TRUE)",
            params![IN_KEYCHAIN, tier],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())
    })
}

fn token_info(conn: &Connection) -> Result<Option<PollinationsTokenInfo>, String> {
    conn.query_row(
        "SELECT token_tier, updated_at FROM pollinations_tokens
         WHERE is_active = TRUE ORDER BY updated_at DESC LIMIT 1",
        [],
        |row| Ok(PollinationsTokenInfo { token_tier: row.get(0)?, updated_at: row.get(1)? }),
    )
    .optional()
    .map_err(|e| format!("查詢 token 資訊失敗: {}", e))
}

fn remove_token(conn: &Connection, store: &dyn SecretStore) -> Result<bool, String> {
    let in_keychain: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pollinations_tokens WHERE api_token = ?1",
            [IN_KEYCHAIN],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if in_keychain > 0 {
        store.delete(POLLINATIONS_ACCOUNT)?;
    }
    let removed = conn
        .execute("DELETE FROM pollinations_tokens", [])
        .map_err(|e| format!("移除 token 失敗: {}", e))?;
    Ok(removed > 0)
}

/// 後端產圖時使用
pub fn active_token(conn: &Connection, store: &dyn SecretStore) -> Result<Option<String>, String> {
    let stored: Option<String> = conn
        .query_row(
            "SELECT api_token FROM pollinations_tokens
             WHERE is_active = TRUE ORDER BY updated_at DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("查詢 token 失敗: {}", e))?;
    match stored.as_deref() {
        Some(IN_KEYCHAIN) => store.get(POLLINATIONS_ACCOUNT)?.map(Some).ok_or_else(|| {
            "這台電腦的鑰匙圈裡沒有 Pollinations token，請重新輸入或移除".to_string()
        }),
        // 還沒能搬進鑰匙圈的舊資料
        _ => Ok(stored),
    }
}

/// 儲存 Pollinations API token
#[tauri::command]
pub async fn save_pollinations_token(token: String, token_tier: Option<String>) -> Result<(), String> {
    let mut conn = create_connection().map_err(|e| e.to_string())?;
    save_token(&mut conn, system_store(), &token, token_tier.as_deref().unwrap_or("seed"))
}

/// 目前有沒有設定 token
#[tauri::command]
pub async fn get_pollinations_token_info() -> Result<Option<PollinationsTokenInfo>, String> {
    let conn = create_connection().map_err(|e| e.to_string())?;
    token_info(&conn)
}

/// 移除 Pollinations API token
#[tauri::command]
pub async fn remove_pollinations_token() -> Result<bool, String> {
    let conn = create_connection().map_err(|e| e.to_string())?;
    remove_token(&conn, system_store())
}

async fn check(client: ImageClient) -> TokenTestResult {
    match client.check_key().await {
        Ok(true) => TokenTestResult { valid: true, message: "金鑰可以使用".to_string() },
        Ok(false) => TokenTestResult { valid: false, message: "金鑰已經停用或過期".to_string() },
        Err(e) => TokenTestResult { valid: false, message: e.to_string() },
    }
}

/// 問服務這把金鑰能不能用，不產圖。沒有傳金鑰時測已經存好的那組。
#[tauri::command]
pub async fn test_pollinations_token(token: Option<String>) -> Result<TokenTestResult, String> {
    let token = match token.map(|t| t.trim().to_string()).filter(|t| !t.is_empty()) {
        Some(token) => token,
        None => {
            let conn = create_connection().map_err(|e| e.to_string())?;
            active_token(&conn, system_store())?.ok_or("請先輸入金鑰")?
        }
    };
    let client = ImageClient::new(ImageService::Pollinations, Some(token), None).map_err(|e| e.to_string())?;
    Ok(check(client).await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::migrations::run_migrations;
    use crate::services::key_store::memory::MemoryStore;

    const TOKEN: &str = "fake-pollinations-token";

    fn database() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn
    }

    fn rows(conn: &Connection) -> Vec<String> {
        conn.prepare("SELECT api_token FROM pollinations_tokens")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    }

    #[test]
    fn the_token_lives_in_the_keychain_and_never_reaches_the_screen() {
        let (mut conn, store) = (database(), MemoryStore::default());
        save_token(&mut conn, &store, &format!(" {} ", TOKEN), "flower").unwrap();

        assert_eq!(rows(&conn), [IN_KEYCHAIN]);
        assert_eq!(active_token(&conn, &store).unwrap().as_deref(), Some(TOKEN));
        let shown = serde_json::to_string(&token_info(&conn).unwrap()).unwrap();
        assert!(shown.contains("flower") && !shown.contains(TOKEN));
    }

    #[test]
    fn removing_really_removes() {
        let (mut conn, store) = (database(), MemoryStore::default());
        save_token(&mut conn, &store, TOKEN, "seed").unwrap();
        assert!(remove_token(&mut conn, &store).unwrap());
        assert!(rows(&conn).is_empty());
        assert_eq!(store.get(POLLINATIONS_ACCOUNT).unwrap(), None);
        assert_eq!(active_token(&conn, &store).unwrap(), None);
        assert!(!remove_token(&mut conn, &store).unwrap());
    }

    #[test]
    fn a_token_that_is_still_in_the_keychain_is_not_reported_as_removed() {
        let (mut conn, store) = (database(), MemoryStore::default());
        save_token(&mut conn, &store, TOKEN, "seed").unwrap();
        store.keep_what_it_deletes(true);
        assert!(remove_token(&mut conn, &store).is_err());
        assert_eq!(rows(&conn), [IN_KEYCHAIN], "紀錄要留著，才能再移除一次");
        store.keep_what_it_deletes(false);
        assert!(remove_token(&mut conn, &store).unwrap());
        assert!(store.is_empty() && rows(&conn).is_empty());
    }

    #[test]
    fn a_token_never_moved_to_the_keychain_can_be_removed_while_it_is_locked() {
        let (mut conn, store) = (database(), MemoryStore::default());
        save_token(&mut conn, &store, TOKEN, "seed").unwrap();
        conn.execute("UPDATE pollinations_tokens SET api_token = ?1", [TOKEN]).unwrap();
        store.lock_out(true);
        assert!(remove_token(&mut conn, &store).unwrap());
        assert!(rows(&conn).is_empty());
    }

    #[test]
    fn a_locked_keychain_saves_nothing_and_says_so() {
        let (mut conn, store) = (database(), MemoryStore::default());
        store.lock_out(true);
        assert!(save_token(&mut conn, &store, TOKEN, "seed").is_err());
        assert!(rows(&conn).is_empty(), "不能退回去存明文");
        assert!(save_token(&mut conn, &store, "  ", "seed").is_err());
    }

    #[test]
    fn the_database_is_free_while_a_keychain_dialog_is_open() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("book.db");
        let mut conn = Connection::open(&path).unwrap();
        conn.pragma_update(None, "journal_mode", "WAL").unwrap();
        run_migrations(&conn).unwrap();
        let store = MemoryStore::default();
        store.while_dialog_is_open(move || {
            let other = Connection::open(&path).unwrap();
            other.busy_timeout(std::time::Duration::ZERO).unwrap();
            other.execute("UPDATE projects SET name = name", []).unwrap();
            other.execute_batch("BEGIN IMMEDIATE; COMMIT").expect("授權視窗開著時稿子要存得進去");
        });
        save_token(&mut conn, &store, TOKEN, "seed").unwrap();
        assert!(remove_token(&mut conn, &store).unwrap());
        assert!(store.is_empty() && rows(&conn).is_empty());
    }

    #[test]
    fn a_token_does_not_stay_behind_when_it_cannot_be_recorded() {
        let (mut conn, store) = (database(), MemoryStore::default());
        conn.execute_batch(
            "CREATE TRIGGER no_insert BEFORE INSERT ON pollinations_tokens BEGIN SELECT RAISE(ABORT, '磁碟滿了'); END;",
        )
        .unwrap();
        assert!(save_token(&mut conn, &store, TOKEN, "seed").is_err());
        assert!(store.is_empty());
    }
}
