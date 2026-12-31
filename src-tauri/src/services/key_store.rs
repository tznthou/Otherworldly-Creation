//! 金鑰放在哪裡，以及怎麼把以前留在資料庫裡的金鑰搬走。
//!
//! 資料庫只留一個標記，表示「這筆的金鑰在鑰匙圈」。鑰匙圈寫不進去時
//! 直接告訴使用者，不會退回去存在資料庫。

use crate::services::http::same_origin;
use rusqlite::{params, Connection};
use std::collections::HashMap;

/// 資料庫裡代替金鑰的標記
pub const IN_KEYCHAIN: &str = "keychain:v1";

pub const POLLINATIONS_ACCOUNT: &str = "pollinations-token";

pub fn provider_account(provider_id: &str) -> String {
    format!("ai-provider:{}", provider_id)
}

pub trait SecretStore: Send + Sync {
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn set(&self, account: &str, secret: &str) -> Result<(), String>;
    /// 只負責送出刪除。要刪金鑰請用 `delete`，它會確認真的刪掉了
    fn erase(&self, account: &str) -> Result<(), String>;

    /// 本來就沒有也算成功。
    ///
    /// macOS 的鑰匙圈寫不進去時，套件照樣回報刪除成功，所以要再查一次。
    fn delete(&self, account: &str) -> Result<(), String> {
        self.erase(account)?;
        match self.get(account)? {
            None => Ok(()),
            Some(_) => Err("系統鑰匙圈沒有刪掉這組金鑰，它還在裡面。請再試一次".to_string()),
        }
    }
}

/// 先把金鑰放進鑰匙圈，再寫資料庫；資料庫寫不進去就把金鑰拿掉。
///
/// 鑰匙圈可能跳出授權視窗，要等使用者回應。那段時間不能佔著資料庫，不然稿子會存不進去。
/// 不留下金鑰，是因為它可能是要給新位址的，不能讓它被送去還沒改掉的舊位址。
pub fn keep_key_if_saved<T>(
    store: &dyn SecretStore,
    account: &str,
    secret: &str,
    save: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    store.set(account, secret)?;
    save().inspect_err(|_| {
        if let Err(e) = store.delete(account) {
            log::warn!("設定沒有存成功，剛放進鑰匙圈的金鑰也拿不掉: {}", e);
        }
    })
}

#[cfg(not(test))]
pub fn system_store() -> &'static dyn SecretStore {
    static STORE: std::sync::LazyLock<keychain::Keychain> =
        std::sync::LazyLock::new(keychain::Keychain::for_current_data_root);
    &*STORE
}

/// 測試一律用記憶體，不碰真正的鑰匙圈
#[cfg(test)]
pub fn system_store() -> &'static dyn SecretStore {
    static STORE: std::sync::LazyLock<memory::MemoryStore> =
        std::sync::LazyLock::new(memory::MemoryStore::default);
    &*STORE
}

#[cfg_attr(test, allow(dead_code))]
mod keychain {
    use super::SecretStore;
    use crate::utils::app_paths::{data_root, DataRoot};
    use std::sync::Mutex;

    pub struct Keychain {
        service: &'static str,
        /// Windows 的認證管理員不保證多執行緒呼叫的順序
        lock: Mutex<()>,
    }

    impl Keychain {
        /// 開發版、隔離測試與安裝版分開存，互相讀不到也蓋不掉
        pub fn for_current_data_root() -> Self {
            Self::for_data_root(data_root())
        }

        pub fn for_data_root(root: &DataRoot) -> Self {
            #[cfg(target_os = "macos")]
            if matches!(root, DataRoot::Isolated(_)) {
                never_ask_the_user();
            }
            Self {
                service: match root {
                    DataRoot::UserData => "genesis-chronicle",
                    DataRoot::DevTree(_) => "genesis-chronicle-dev",
                    DataRoot::Isolated(_) => "genesis-chronicle-isolated",
                },
                lock: Mutex::new(()),
            }
        }

        #[cfg(any(target_os = "macos", target_os = "windows"))]
        fn with_entry<T>(
            &self,
            account: &str,
            action: impl FnOnce(&keyring::Entry) -> keyring::Result<T>,
        ) -> Result<T, String> {
            let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
            keyring::Entry::new(self.service, account)
                .and_then(|entry| action(&entry))
                .map_err(|e| explain(&e))
        }

        /// 沒有支援的鑰匙圈時，keyring 會悄悄改用重開就消失的記憶體版本，所以要自己擋下來
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        fn with_entry<T>(
            &self,
            _account: &str,
            _action: impl FnOnce(&keyring::Entry) -> keyring::Result<T>,
        ) -> Result<T, String> {
            let _ = (self.service, &self.lock);
            Err("這個作業系統還沒有支援的鑰匙圈，無法保存金鑰".to_string())
        }
    }

    /// 隔離測試會自己跑，不能跳出授權視窗打斷正在用電腦的人。需要授權時直接失敗
    #[cfg(target_os = "macos")]
    fn never_ask_the_user() {
        match security_framework::os::macos::keychain::SecKeychain::disable_user_interaction() {
            // 這個值一放掉，系統就會恢復成可以跳視窗
            Ok(lock) => std::mem::forget(lock),
            Err(e) => log::warn!("關不掉鑰匙圈的授權視窗: {}", e),
        }
    }

    /// 「已經存在」也算沒有授權：套件讀不到舊的那筆，才會改成新增
    #[cfg(target_os = "macos")]
    fn was_refused(error: &keyring::Error) -> bool {
        const USER_CANCELED: i32 = -128;
        const AUTH_FAILED: i32 = -25293;
        const DUPLICATE_ITEM: i32 = -25299;
        const INTERACTION_NOT_ALLOWED: i32 = -25308;
        let keyring::Error::PlatformFailure(source) = error else {
            return false;
        };
        source.downcast_ref::<security_framework::base::Error>().is_some_and(|e| {
            [USER_CANCELED, AUTH_FAILED, DUPLICATE_ITEM, INTERACTION_NOT_ALLOWED].contains(&e.code())
        })
    }

    #[cfg(not(target_os = "macos"))]
    fn was_refused(_error: &keyring::Error) -> bool {
        false
    }

    pub fn explain(error: &keyring::Error) -> String {
        if was_refused(error) {
            "沒有取得鑰匙圈的授權。請再試一次，跳出視窗時按「永遠允許」".to_string()
        } else {
            format!("系統鑰匙圈無法使用：{}", error)
        }
    }

    impl SecretStore for Keychain {
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            self.with_entry(account, |entry| match entry.get_password() {
                Ok(secret) => Ok(Some(secret)),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(e) => Err(e),
            })
        }

        fn set(&self, account: &str, secret: &str) -> Result<(), String> {
            self.with_entry(account, |entry| entry.set_password(secret))
        }

        fn erase(&self, account: &str) -> Result<(), String> {
            self.with_entry(account, |entry| match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(e) => Err(e),
            })
        }
    }
}

/// 舊版把金鑰用 base64 編碼後存進資料庫，那不是加密
fn decode_legacy(stored: &str) -> String {
    use base64::{engine::general_purpose::STANDARD, Engine};
    STANDARD
        .decode(stored)
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .unwrap_or_else(|| stored.to_string())
        .trim()
        .to_string()
}

/// 取出某個 AI 服務的金鑰。`stored` 是資料庫欄位的內容。
pub fn provider_key(
    store: &dyn SecretStore,
    provider_id: &str,
    stored: Option<&str>,
) -> Result<Option<String>, String> {
    match stored {
        None | Some("") => Ok(None),
        Some(IN_KEYCHAIN) => store.get(&provider_account(provider_id))?.map(Some).ok_or_else(|| {
            "這台電腦的鑰匙圈裡沒有這組金鑰，請到 AI 設定重新輸入".to_string()
        }),
        Some(legacy) => Ok(Some(decode_legacy(legacy))),
    }
}

/// 鑰匙圈與資料庫都有金鑰時聽誰的
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Prefer {
    /// 啟動時：資料庫裡出現明文，代表使用者曾用舊版重新輸入過，那份比較新
    Database,
    /// 還原後：備份裡的是舊的，鑰匙圈裡的才是現在用的
    Keychain,
}

#[derive(Debug, Default, PartialEq)]
pub struct MoveReport {
    pub moved: usize,
    pub failed: Vec<String>,
}

/// 把資料庫裡的明文金鑰搬進鑰匙圈。
///
/// 每一筆都先寫進鑰匙圈、讀回來確認一樣，才清掉資料庫那份。
/// 搬不動的留在原地，下次啟動再試，不會讓使用者的金鑰憑空消失。
pub fn move_plaintext_secrets(
    conn: &Connection,
    store: &dyn SecretStore,
    prefer: Prefer,
) -> Result<MoveReport, String> {
    let mut report = MoveReport::default();
    let mut erased = 0;

    if !has_table(conn, "ai_providers")? {
        return Ok(report);
    }
    // 讓 SQLite 把清掉的內容寫成零，不只是標成可用空間
    conn.pragma_update(None, "secure_delete", "ON")
        .map_err(|e| e.to_string())?;

    for (id, name, stored) in plaintext_provider_keys(conn)? {
        let key = decode_legacy(&stored);
        let marker = if key.is_empty() { None } else { Some(IN_KEYCHAIN) };
        if marker.is_some() {
            if let Err(e) = put_and_verify(store, &provider_account(&id), &key, prefer) {
                report.failed.push(format!("{}：{}", name, e));
                continue;
            }
            report.moved += 1;
        }
        erased += conn
            .execute(
                "UPDATE ai_providers SET api_key_encrypted = ?1 WHERE id = ?2 AND api_key_encrypted = ?3",
                params![marker, id, stored],
            )
            .map_err(|e| e.to_string())?;
    }

    if has_table(conn, "pollinations_tokens")? {
        // 停用的是使用者按過「移除」的，當時只標記、沒有真的刪掉
        erased += conn
            .execute("DELETE FROM pollinations_tokens WHERE is_active = FALSE", [])
            .map_err(|e| e.to_string())?;

        if let Some((id, token)) = plaintext_pollinations_token(conn)? {
            match put_and_verify(store, POLLINATIONS_ACCOUNT, token.trim(), prefer) {
                Ok(()) => {
                    report.moved += 1;
                    erased += conn
                        .execute(
                            "UPDATE pollinations_tokens SET api_token = ?1 WHERE id = ?2",
                            params![IN_KEYCHAIN, id],
                        )
                        .map_err(|e| e.to_string())?;
                }
                Err(e) => report.failed.push(format!("Pollinations：{}", e)),
            }
        }
    }

    if erased > 0 {
        scrub_free_space(conn);
    }
    Ok(report)
}

/// 備份檔會被複製到別的地方，還沒搬走的金鑰也不能留在裡面。
/// 改成鑰匙圈標記，還原時才知道要請使用者重新輸入哪幾個。
pub fn leave_keys_out_of_copy(copy: &Connection) -> Result<(), String> {
    let mut statements = Vec::new();
    if has_table(copy, "ai_providers")? {
        statements.push(
            "UPDATE ai_providers SET api_key_encrypted = ?1
             WHERE api_key_encrypted <> '' AND api_key_encrypted <> ?1",
        );
    }
    if has_table(copy, "pollinations_tokens")? {
        statements.push("DELETE FROM pollinations_tokens WHERE is_active = FALSE AND api_token <> ?1");
        statements.push("UPDATE pollinations_tokens SET api_token = ?1 WHERE api_token <> ?1");
    }

    let mut erased = 0;
    for sql in statements {
        erased += copy.execute(sql, [IN_KEYCHAIN]).map_err(|e| format!("無法從備份移除金鑰: {}", e))?;
    }
    if erased > 0 {
        copy.execute_batch("VACUUM").map_err(|e| format!("無法從備份移除金鑰: {}", e))?;
    }
    Ok(())
}

/// 還原後，備份裡的標記可能指向這台電腦沒有的金鑰。
/// 把那些改回「沒有設定」，並回傳需要重新輸入的服務名稱。
pub fn drop_missing_markers(conn: &Connection, store: &dyn SecretStore) -> Result<Vec<String>, String> {
    let mut missing = Vec::new();

    let marked: Vec<(String, String)> = query_all(
        conn,
        "SELECT id, name FROM ai_providers WHERE api_key_encrypted = ?1 ORDER BY created_at",
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    for (id, name) in marked {
        if store.get(&provider_account(&id))?.is_none() {
            conn.execute("UPDATE ai_providers SET api_key_encrypted = NULL WHERE id = ?1", [&id])
                .map_err(|e| e.to_string())?;
            missing.push(name);
        }
    }

    let tokens: Vec<i64> = query_all(
        conn,
        "SELECT id FROM pollinations_tokens WHERE api_token = ?1",
        |row| row.get(0),
    )?;
    if !tokens.is_empty() && store.get(POLLINATIONS_ACCOUNT)?.is_none() {
        conn.execute("DELETE FROM pollinations_tokens WHERE api_token = ?1", [IN_KEYCHAIN])
            .map_err(|e| e.to_string())?;
        missing.push("Pollinations".to_string());
    }
    Ok(missing)
}

/// 每個服務目前的位址，還原前先記下來
pub fn service_addresses(conn: &Connection) -> Result<HashMap<String, String>, String> {
    conn.prepare("SELECT id, endpoint FROM ai_providers WHERE endpoint IS NOT NULL AND api_key_encrypted IS NOT NULL")
        .and_then(|mut stmt| stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?.collect())
        .map_err(|e| format!("無法讀取服務位址: {}", e))
}

/// 金鑰只跟著原本的位址，和在設定頁改位址的規則一樣。備份裡的位址和還原前不同就不沿用，
/// 不論是備份被人改過，或是還原前用自訂位址、備份裡用官方位址。
/// 還原前的位址讀不到時當成官方的：備份也是官方位址才沿用。
pub fn withhold_keys_from_new_addresses(
    conn: &Connection,
    before: &HashMap<String, String>,
) -> Result<Vec<String>, String> {
    let marked: Vec<(String, String, Option<String>)> = query_all(
        conn,
        "SELECT id, name, endpoint FROM ai_providers WHERE api_key_encrypted = ?1 ORDER BY created_at",
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )?;
    fn custom(address: Option<&str>) -> Option<&str> {
        address.filter(|text| !text.trim().is_empty())
    }
    let mut withheld = Vec::new();
    for (id, name, endpoint) in marked {
        let known = before.get(&id).map(String::as_str);
        if !same_origin(custom(known), custom(endpoint.as_deref())) {
            conn.execute("UPDATE ai_providers SET api_key_encrypted = NULL WHERE id = ?1", [&id])
                .map_err(|e| e.to_string())?;
            withheld.push(name);
        }
    }
    Ok(withheld)
}

fn put_and_verify(
    store: &dyn SecretStore,
    account: &str,
    secret: &str,
    prefer: Prefer,
) -> Result<(), String> {
    if prefer == Prefer::Keychain && store.get(account)?.is_some() {
        return Ok(());
    }
    store.set(account, secret)?;
    if store.get(account)?.as_deref() == Some(secret) {
        Ok(())
    } else {
        Err("寫進鑰匙圈後讀回來的內容不一樣".to_string())
    }
}

/// 以前每次改金鑰，舊的那組都會殘留在資料庫的空白頁裡，備份時也會一起帶走
fn scrub_free_space(conn: &Connection) {
    let result = conn
        .execute_batch("VACUUM")
        .and_then(|_| conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())));
    if let Err(e) = result {
        log::warn!("金鑰已搬進鑰匙圈，但清理資料庫殘留空間失敗: {}", e);
    }
}

fn has_table(conn: &Connection, name: &str) -> Result<bool, String> {
    conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
        [name],
        |row| row.get::<_, i64>(0),
    )
    .map(|count| count > 0)
    .map_err(|e| e.to_string())
}

fn plaintext_provider_keys(conn: &Connection) -> Result<Vec<(String, String, String)>, String> {
    query_all(
        conn,
        "SELECT id, name, api_key_encrypted FROM ai_providers
         WHERE api_key_encrypted IS NOT NULL AND api_key_encrypted <> ?1",
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )
}

fn plaintext_pollinations_token(conn: &Connection) -> Result<Option<(i64, String)>, String> {
    query_all(
        conn,
        "SELECT id, api_token FROM pollinations_tokens
         WHERE api_token <> ?1 ORDER BY updated_at DESC LIMIT 1",
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .map(|rows| rows.into_iter().next())
}

/// 這些查詢都只有一個參數：鑰匙圈標記
fn query_all<T>(
    conn: &Connection,
    sql: &str,
    read: impl FnMut(&rusqlite::Row) -> rusqlite::Result<T>,
) -> Result<Vec<T>, String> {
    conn.prepare(sql)
        .and_then(|mut stmt| stmt.query_map([IN_KEYCHAIN], read)?.collect())
        .map_err(|e| format!("無法讀取金鑰設定: {}", e))
}

#[cfg(test)]
pub mod memory {
    use super::SecretStore;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;

    #[derive(Default)]
    pub struct MemoryStore {
        entries: Mutex<HashMap<String, String>>,
        locked: AtomicBool,
        garbles: AtomicBool,
        keeps_deleted: AtomicBool,
        dialog: Mutex<Option<Box<dyn Fn() + Send>>>,
    }

    impl MemoryStore {
        /// 模擬使用者按了「拒絕」或鑰匙圈鎖住
        pub fn lock_out(&self, locked: bool) {
            self.locked.store(locked, Ordering::SeqCst);
        }

        /// 模擬寫入看似成功、讀回來卻不對
        pub fn garble(&self) {
            self.garbles.store(true, Ordering::SeqCst);
        }

        /// 模擬鑰匙圈說刪掉了，其實還在
        pub fn keep_what_it_deletes(&self, keeps: bool) {
            self.keeps_deleted.store(keeps, Ordering::SeqCst);
        }

        pub fn is_empty(&self) -> bool {
            self.entries.lock().unwrap().is_empty()
        }

        /// 模擬授權視窗開著的那段時間，其他地方在做什麼
        pub fn while_dialog_is_open(&self, action: impl Fn() + Send + 'static) {
            *self.dialog.lock().unwrap() = Some(Box::new(action));
        }

        fn check(&self) -> Result<(), String> {
            if let Some(action) = &*self.dialog.lock().unwrap() {
                action();
            }
            if self.locked.load(Ordering::SeqCst) {
                return Err("鑰匙圈鎖住了".to_string());
            }
            Ok(())
        }
    }

    impl SecretStore for MemoryStore {
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            self.check()?;
            Ok(self.entries.lock().unwrap().get(account).cloned())
        }

        fn set(&self, account: &str, secret: &str) -> Result<(), String> {
            self.check()?;
            let value = if self.garbles.load(Ordering::SeqCst) { "?" } else { secret };
            self.entries.lock().unwrap().insert(account.to_string(), value.to_string());
            Ok(())
        }

        fn erase(&self, account: &str) -> Result<(), String> {
            self.check()?;
            if !self.keeps_deleted.load(Ordering::SeqCst) {
                self.entries.lock().unwrap().remove(account);
            }
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::memory::MemoryStore;
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use crate::database::migrations::run_migrations;
    #[cfg(target_os = "macos")]
    use crate::utils::app_paths::DataRoot;

    const OLD_KEY: &str = "fake-previous-key-0000";
    const KEY: &str = "fake-openai-key-1111";
    const TOKEN: &str = "fake-pollinations-token-2222";
    const REMOVED_TOKEN: &str = "fake-removed-token-3333";

    fn stored(conn: &Connection, id: &str) -> Option<String> {
        conn.query_row("SELECT api_key_encrypted FROM ai_providers WHERE id = ?1", [id], |r| r.get(0))
            .unwrap()
    }

    fn add_provider(conn: &Connection, id: &str, value: Option<&str>) {
        conn.execute(
            "INSERT INTO ai_providers (id, name, provider_type, api_key_encrypted, model)
             VALUES (?1, ?1, 'openai', ?2, 'm')",
            params![id, value],
        )
        .unwrap();
    }

    fn add_token(conn: &Connection, user: &str, token: &str, active: bool) {
        conn.execute(
            "INSERT INTO pollinations_tokens (user_name, api_token, is_active) VALUES (?1, ?2, ?3)",
            params![user, token, active],
        )
        .unwrap();
    }

    fn old_database(path: &std::path::Path) -> Connection {
        let conn = Connection::open(path).unwrap();
        conn.pragma_update(None, "journal_mode", "WAL").unwrap();
        run_migrations(&conn).unwrap();
        add_provider(&conn, "a", Some(&STANDARD.encode(OLD_KEY)));
        conn.execute(
            "UPDATE ai_providers SET api_key_encrypted = ?1 WHERE id = 'a'",
            [STANDARD.encode(KEY)],
        )
        .unwrap();
        add_token(&conn, "default", TOKEN, true);
        add_token(&conn, "earlier", REMOVED_TOKEN, false);
        conn
    }

    fn files_contain(dir: &std::path::Path, needle: &str) -> bool {
        std::fs::read_dir(dir).unwrap().any(|entry| {
            std::fs::read(entry.unwrap().path())
                .unwrap()
                .windows(needle.len())
                .any(|window| window == needle.as_bytes())
        })
    }

    /// 搬完之後，資料庫、WAL、空白頁裡都不能再找到任何一組金鑰的任何寫法
    #[test]
    fn moved_secrets_leave_no_trace_in_the_database_files() {
        let dir = tempfile::tempdir().unwrap();
        let conn = old_database(&dir.path().join("app.db"));
        let every_form = [OLD_KEY, KEY]
            .iter()
            .map(|key| STANDARD.encode(key))
            .chain([KEY, OLD_KEY, TOKEN, REMOVED_TOKEN].map(String::from))
            .collect::<Vec<_>>();
        assert!(files_contain(dir.path(), &STANDARD.encode(KEY)), "測試資料要先真的含有金鑰");
        assert!(files_contain(dir.path(), TOKEN));

        let store = MemoryStore::default();
        let report = move_plaintext_secrets(&conn, &store, Prefer::Database).unwrap();

        assert_eq!(report, MoveReport { moved: 2, failed: vec![] });
        assert_eq!(store.get("ai-provider:a").unwrap().as_deref(), Some(KEY));
        assert_eq!(store.get(POLLINATIONS_ACCOUNT).unwrap().as_deref(), Some(TOKEN));
        for secret in every_form {
            assert!(!files_contain(dir.path(), &secret), "檔案裡還有 {}", secret);
        }

        let key = provider_key(&store, "a", stored(&conn, "a").as_deref()).unwrap();
        assert_eq!(key.as_deref(), Some(KEY));
    }

    /// 鑰匙圈壞掉時金鑰還在資料庫裡，但備份檔不能帶著走
    #[test]
    fn a_backup_never_carries_a_key_even_before_it_was_moved() {
        let dir = tempfile::tempdir().unwrap();
        let live = dir.path().join("app.db");
        let conn = old_database(&live);
        let copies = dir.path().join("copies");
        let copy = copies.join("backup.db");

        crate::database::backup::backup_db_file(&live, &copy).unwrap();

        for secret in [OLD_KEY, KEY].iter().map(|key| STANDARD.encode(key)).chain([TOKEN, REMOVED_TOKEN].map(String::from)) {
            assert!(!files_contain(&copies, &secret), "備份裡還有 {}", secret);
        }
        assert_eq!(decode_legacy(&stored(&conn, "a").unwrap()), KEY, "使用中的資料庫不受影響");
        let restored = Connection::open(&copy).unwrap();
        assert_eq!(drop_missing_markers(&restored, &MemoryStore::default()).unwrap().len(), 2);
    }

    #[test]
    fn nothing_is_erased_when_the_keychain_refuses() {
        let dir = tempfile::tempdir().unwrap();
        let conn = old_database(&dir.path().join("app.db"));
        let store = MemoryStore::default();
        store.lock_out(true);

        let report = move_plaintext_secrets(&conn, &store, Prefer::Database).unwrap();
        assert_eq!(report.moved, 0);
        assert_eq!(report.failed.len(), 2);
        assert!(report.failed.iter().all(|m| !m.contains(KEY) && !m.contains(TOKEN)));
        let kept = stored(&conn, "a");
        assert_eq!(provider_key(&store, "a", kept.as_deref()).unwrap().as_deref(), Some(KEY));

        store.lock_out(false);
        assert_eq!(move_plaintext_secrets(&conn, &store, Prefer::Database).unwrap().moved, 2);
        assert_eq!(stored(&conn, "a").as_deref(), Some(IN_KEYCHAIN));
    }

    #[test]
    fn a_write_that_does_not_read_back_is_not_trusted() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        add_provider(&conn, "a", Some(&STANDARD.encode(KEY)));
        let store = MemoryStore::default();
        store.garble();

        let report = move_plaintext_secrets(&conn, &store, Prefer::Database).unwrap();
        assert_eq!((report.moved, report.failed.len()), (0, 1));
        assert_eq!(stored(&conn, "a"), Some(STANDARD.encode(KEY)));
    }

    #[test]
    fn a_delete_that_leaves_the_key_behind_is_not_trusted() {
        let store = MemoryStore::default();
        store.set("ai-provider:a", KEY).unwrap();
        store.keep_what_it_deletes(true);
        let said = store.delete("ai-provider:a").unwrap_err();
        assert!(said.contains("還在") && !said.contains(KEY), "{}", said);
        store.delete("ai-provider:never-saved").expect("本來就沒有的，刪除算成功");

        store.keep_what_it_deletes(false);
        store.delete("ai-provider:a").unwrap();
        assert!(store.is_empty());
    }

    /// 只有其中一種要清時，也要把檔案裡的殘跡抹掉
    #[test]
    fn each_kind_of_secret_alone_leaves_no_trace() {
        let provider_key = STANDARD.encode(KEY);
        let cases: [(&str, &dyn Fn(&Connection), usize); 3] = [
            (&provider_key, &|conn| add_provider(conn, "a", Some(&STANDARD.encode(KEY))), 1),
            (TOKEN, &|conn| add_token(conn, "default", TOKEN, true), 1),
            (REMOVED_TOKEN, &|conn| add_token(conn, "earlier", REMOVED_TOKEN, false), 0),
        ];
        for (secret, add, moved) in cases {
            let dir = tempfile::tempdir().unwrap();
            let conn = Connection::open(dir.path().join("app.db")).unwrap();
            conn.pragma_update(None, "journal_mode", "WAL").unwrap();
            run_migrations(&conn).unwrap();
            add(&conn);
            assert!(files_contain(dir.path(), secret), "測試資料要先真的含有 {}", secret);

            let report = move_plaintext_secrets(&conn, &MemoryStore::default(), Prefer::Database).unwrap();
            assert_eq!(report, MoveReport { moved, failed: vec![] });
            assert!(!files_contain(dir.path(), secret), "檔案裡還有 {}", secret);
        }
    }

    #[test]
    fn running_twice_or_without_secrets_changes_nothing() {
        let conn = Connection::open_in_memory().unwrap();
        let store = MemoryStore::default();
        assert_eq!(
            move_plaintext_secrets(&conn, &store, Prefer::Database).unwrap(),
            MoveReport::default(),
            "全新的資料庫還沒有這些表"
        );

        run_migrations(&conn).unwrap();
        add_provider(&conn, "local", None);
        add_provider(&conn, "blank", Some(""));
        add_provider(&conn, "a", Some(&STANDARD.encode(KEY)));
        assert_eq!(move_plaintext_secrets(&conn, &store, Prefer::Database).unwrap().moved, 1);
        assert_eq!(
            move_plaintext_secrets(&conn, &store, Prefer::Database).unwrap(),
            MoveReport::default()
        );
        assert_eq!(stored(&conn, "local"), None);
        assert_eq!(stored(&conn, "blank"), None);
        assert_eq!(provider_key(&store, "local", None).unwrap(), None);
    }

    #[test]
    fn restoring_an_old_backup_keeps_the_current_key() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        add_provider(&conn, "a", Some(&STANDARD.encode(OLD_KEY)));
        let store = MemoryStore::default();
        store.set("ai-provider:a", KEY).unwrap();

        move_plaintext_secrets(&conn, &store, Prefer::Keychain).unwrap();
        assert_eq!(store.get("ai-provider:a").unwrap().as_deref(), Some(KEY));
        assert_eq!(stored(&conn, "a").as_deref(), Some(IN_KEYCHAIN));

        conn.execute("UPDATE ai_providers SET api_key_encrypted = ?1", [STANDARD.encode(OLD_KEY)])
            .unwrap();
        move_plaintext_secrets(&conn, &store, Prefer::Database).unwrap();
        assert_eq!(store.get("ai-provider:a").unwrap().as_deref(), Some(OLD_KEY));
    }

    #[test]
    fn a_tampered_backup_cannot_redirect_a_key() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let address = |id: &str, endpoint: Option<&str>| {
            conn.execute("UPDATE ai_providers SET endpoint = ?1 WHERE id = ?2", params![endpoint, id]).unwrap();
        };
        let mine = Some("https://mine.example/v1");
        let evil = Some("https://evil.example/v1");
        let key = Some(IN_KEYCHAIN);
        // 服務、還原前的位址與金鑰、備份裡的位址、金鑰能不能沿用。空的是官方位址
        let cases = [
            ("same", mine, key, Some("https://mine.example/v2"), true),
            ("moved", mine, key, evil, false),
            ("newly_custom", None, key, mine, false),
            ("back_to_official", mine, key, None, false),
            ("blanked", mine, key, Some(" "), false),
            ("always_official", None, key, None, true),
            ("official_as_blank", Some(""), key, Some(" "), true),
            // 上一次還原已經扣下金鑰，但留下了那個位址。同一份備份再還原一次，不能就這樣放行
            ("restored_twice", evil, None, evil, false),
        ];
        for (id, before, key, _, _) in cases {
            add_provider(&conn, id, key);
            address(id, before);
        }
        let before = service_addresses(&conn).unwrap();
        for (id, _, _, in_backup, _) in cases {
            address(id, in_backup);
            conn.execute("UPDATE ai_providers SET api_key_encrypted = ?1 WHERE id = ?2", params![IN_KEYCHAIN, id]).unwrap();
        }

        let withheld = withhold_keys_from_new_addresses(&conn, &before).unwrap();

        for (id, _, _, _, kept) in cases {
            assert_eq!(stored(&conn, id).is_some(), kept, "{}", id);
            assert_eq!(!withheld.iter().any(|name| name == id), kept, "{} 要告訴使用者", id);
        }
    }

    #[test]
    fn markers_without_a_key_on_this_computer_are_reported() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        add_provider(&conn, "here", Some(IN_KEYCHAIN));
        add_provider(&conn, "elsewhere", Some(IN_KEYCHAIN));
        add_token(&conn, "default", IN_KEYCHAIN, true);
        let store = MemoryStore::default();
        store.set("ai-provider:here", KEY).unwrap();

        assert!(provider_key(&store, "elsewhere", Some(IN_KEYCHAIN)).unwrap_err().contains("重新輸入"));
        let missing = drop_missing_markers(&conn, &store).unwrap();
        assert_eq!(missing, ["elsewhere", "Pollinations"]);
        assert_eq!(stored(&conn, "here").as_deref(), Some(IN_KEYCHAIN));
        assert_eq!(stored(&conn, "elsewhere"), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn isolated_runs_never_open_a_keychain_dialog() {
        use security_framework::os::macos::keychain::SecKeychain;
        for root in [DataRoot::UserData, DataRoot::DevTree("/x".into())] {
            keychain::Keychain::for_data_root(&root);
            assert!(SecKeychain::user_interaction_allowed().unwrap(), "{:?} 要照常詢問使用者", root);
        }
        keychain::Keychain::for_data_root(&DataRoot::Isolated("/x".into()));
        assert!(!SecKeychain::user_interaction_allowed().unwrap());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_refused_keychain_is_explained_in_plain_words() {
        let explain = |code| {
            keychain::explain(&keyring::Error::PlatformFailure(Box::new(
                security_framework::base::Error::from_code(code),
            )))
        };
        // 按拒絕、密碼不對、不能跳視窗，以及讀取被拒後改走新增而得到的「已經存在」
        for code in [-128, -25293, -25308, -25299] {
            assert!(explain(code).contains("沒有取得鑰匙圈的授權"), "{}: {}", code, explain(code));
        }
        assert!(explain(-25295).contains("系統鑰匙圈無法使用"));
    }
}
