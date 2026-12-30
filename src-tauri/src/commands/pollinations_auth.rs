//! Pollinations 金鑰管理。金鑰在鑰匙圈，資料庫只記錄「有設定」與層級。

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::database::connection::create_connection;
use crate::services::illustration::pollinations_api::{
    PollinationsApiService, PollinationsModel, PollinationsRequest,
};
use crate::services::key_store::{
    system_store, SecretStore, IN_KEYCHAIN, POLLINATIONS_ACCOUNT,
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
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM pollinations_tokens", []).map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO pollinations_tokens (user_name, api_token, token_tier, is_active)
         VALUES ('default', ?1, ?2, TRUE)",
        params![IN_KEYCHAIN, tier],
    )
    .map_err(|e| e.to_string())?;
    store.set(POLLINATIONS_ACCOUNT, token)?;
    tx.commit().map_err(|e| e.to_string())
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

fn remove_token(conn: &mut Connection, store: &dyn SecretStore) -> Result<bool, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let in_keychain: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM pollinations_tokens WHERE api_token = ?1",
            [IN_KEYCHAIN],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    let removed = tx
        .execute("DELETE FROM pollinations_tokens", [])
        .map_err(|e| format!("移除 token 失敗: {}", e))?;
    if in_keychain > 0 {
        store.delete(POLLINATIONS_ACCOUNT)?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(removed > 0)
}

fn active_token(conn: &Connection, store: &dyn SecretStore) -> Result<Option<String>, String> {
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

/// 後端產圖時使用
pub fn get_active_pollinations_token() -> Result<Option<String>, String> {
    let conn = create_connection().map_err(|e| e.to_string())?;
    active_token(&conn, system_store())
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
    let mut conn = create_connection().map_err(|e| e.to_string())?;
    remove_token(&mut conn, system_store())
}

/// 實際產一張小圖來確認 token 能不能用。沒有傳 token 時測已經存好的那組。
#[tauri::command]
pub async fn test_pollinations_token(token: Option<String>) -> Result<TokenTestResult, String> {
    let token = match token.map(|t| t.trim().to_string()).filter(|t| !t.is_empty()) {
        Some(token) => token,
        None => get_active_pollinations_token()?.ok_or("請先輸入 API token")?,
    };
    let service = PollinationsApiService::with_token(token).map_err(|e| e.to_string())?;
    let outcome = service
        .generate_image(PollinationsRequest {
            prompt: "test".to_string(),
            width: Some(256),
            height: Some(256),
            model: Some(PollinationsModel::GptImage),
            seed: Some(42),
            ..Default::default()
        })
        .await;

    Ok(match outcome {
        Ok(_) => TokenTestResult { valid: true, message: "token 可以使用".to_string() },
        Err(e) => {
            let detail = e.to_string();
            let message = if detail.contains("401") {
                "token 無效或已過期".to_string()
            } else if detail.contains("403") {
                "這組 token 沒有使用這個模型的權限".to_string()
            } else {
                format!("沒有測出結果：{}", detail)
            };
            TokenTestResult { valid: false, message }
        }
    })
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
}
