//! 金鑰放在哪裡，以及怎麼把以前留在資料庫裡的金鑰搬走。
//!
//! 資料庫只留一個標記，表示「這筆的金鑰在鑰匙圈」。鑰匙圈寫不進去時
//! 直接告訴使用者，不會退回去存在資料庫。

use crate::services::ai_providers::destination;
use rusqlite::{params, Connection};

/// 資料庫裡代替金鑰的標記
pub const IN_KEYCHAIN: &str = "keychain:v1";

/// 同上，用在 AI 服務：鑰匙圈的帳號名稱寫著金鑰給哪裡用。
/// AI 服務也有過 v1，那時的名稱只有服務的編號，啟動時會換過來
pub const IN_KEYCHAIN_BOUND: &str = "keychain:v2";

pub const POLLINATIONS_ACCOUNT: &str = "pollinations-token";

/// 名稱的最後一段是金鑰會送去的地方，金鑰就只找得到自己的位址。
/// 資料庫裡的服務和位址不論是還原備份換掉的，還是被人改過，都拿不到給別處用的那組
pub fn provider_account(provider_id: &str, destination: &str) -> String {
    // Windows 讀名稱只讀到 NUL 為止，後面的位址會不見
    format!("ai-provider:{}@{}", provider_id, destination).replace('\0', "")
}

pub fn is_in_keychain(stored: &str) -> bool {
    [IN_KEYCHAIN, IN_KEYCHAIN_BOUND].contains(&stored)
}

/// 這筆的金鑰現在放在鑰匙圈的哪個帳號。不在鑰匙圈就是 None
pub fn account_in_use(provider_id: &str, destination: &str, stored: Option<&str>) -> Option<String> {
    match stored {
        Some(IN_KEYCHAIN_BOUND) => Some(provider_account(provider_id, destination)),
        Some(IN_KEYCHAIN) => Some(format!("ai-provider:{}", provider_id)),
        _ => None,
    }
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
    destination: &str,
    stored: Option<&str>,
) -> Result<Option<String>, String> {
    if let Some(account) = account_in_use(provider_id, destination, stored) {
        return store.get(&account)?.map(Some).ok_or_else(|| {
            "這台電腦的鑰匙圈裡沒有這組金鑰，請到 AI 設定重新輸入".to_string()
        });
    }
    Ok(stored.filter(|legacy| !legacy.is_empty()).map(decode_legacy))
}

#[derive(Debug, Default, PartialEq)]
pub struct MoveReport {
    pub moved: usize,
    pub failed: Vec<String>,
}

/// 啟動時把資料庫裡的明文金鑰搬進鑰匙圈，名稱只有服務編號的也換成寫著位址的。
///
/// 鑰匙圈原本就有的會換掉：資料庫裡出現明文，代表使用者曾用舊版重新輸入過，那份比較新。
/// 每一筆都先寫進鑰匙圈、讀回來確認一樣，才清掉資料庫那份。
/// 搬不動的留在原地，下次啟動再試，不會讓使用者的金鑰憑空消失。
pub fn move_plaintext_secrets(conn: &Connection, store: &dyn SecretStore) -> Result<MoveReport, String> {
    let mut report = MoveReport::default();
    let mut erased = 0;

    if !has_table(conn, "ai_providers")? {
        return Ok(report);
    }
    // 讓 SQLite 把清掉的內容寫成零，不只是標成可用空間
    conn.pragma_update(None, "secure_delete", "ON")
        .map_err(|e| e.to_string())?;

    for ProviderSecret { id, name, stored, account, .. } in provider_secrets(conn)? {
        if stored == IN_KEYCHAIN_BOUND {
            continue;
        }
        let unbound = account_in_use(&id, "", Some(&stored));
        let key = match &unbound {
            // 鑰匙圈裡已經沒有的，資料庫也不再說有
            Some(unbound) => store.get(unbound).map(Option::unwrap_or_default),
            None => Ok(decode_legacy(&stored)),
        };
        let moved = key.and_then(|key| match key.as_str() {
            "" => Ok(None),
            key => put_and_verify(store, &account, key).map(|_| Some(IN_KEYCHAIN_BOUND)),
        });
        let marker = match moved {
            Ok(marker) => marker,
            Err(e) => {
                report.failed.push(format!("{}：{}", name, e));
                continue;
            }
        };
        report.moved += usize::from(marker.is_some());
        erased += conn
            .execute(
                "UPDATE ai_providers SET api_key_encrypted = ?1 WHERE id = ?2 AND api_key_encrypted = ?3",
                params![marker, id, stored],
            )
            .map_err(|e| e.to_string())?;
        if let Some(Err(e)) = unbound.map(|unbound| store.delete(&unbound)) {
            log::warn!("金鑰已經換了帳號名稱，舊的那筆還留在鑰匙圈: {}", e);
        }
    }

    if has_table(conn, "pollinations_tokens")? {
        // 停用的是使用者按過「移除」的，當時只標記、沒有真的刪掉
        erased += conn
            .execute("DELETE FROM pollinations_tokens WHERE is_active = FALSE", [])
            .map_err(|e| e.to_string())?;

        if let Some((id, token)) = plaintext_pollinations_token(conn)? {
            match put_and_verify(store, POLLINATIONS_ACCOUNT, token.trim()) {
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

/// 備份檔會被複製到別的地方，還沒搬走的金鑰也不能留在裡面
pub fn leave_keys_out_of_copy(copy: &Connection) -> Result<(), String> {
    replace_keys_with_markers(copy)?;
    // 以前改掉、刪掉的還留在檔案的空白處，重整之後才真的不見
    copy.execute_batch("VACUUM").map_err(|e| format!("無法整理備份: {}", e))
}

/// 改成鑰匙圈標記，還原時才知道要請使用者重新輸入哪幾個。原本的位置當場蓋掉，不必重整檔案
pub fn replace_keys_with_markers(copy: &Connection) -> Result<(), String> {
    copy.pragma_update(None, "secure_delete", "ON").map_err(|e| e.to_string())?;
    let mut statements = Vec::new();
    if has_table(copy, "ai_providers")? {
        statements.push((
            "UPDATE ai_providers SET api_key_encrypted = ?1
             WHERE api_key_encrypted <> '' AND api_key_encrypted <> ?1",
            IN_KEYCHAIN_BOUND,
        ));
    }
    if has_table(copy, "pollinations_tokens")? {
        statements.push(("DELETE FROM pollinations_tokens WHERE is_active = FALSE AND api_token <> ?1", IN_KEYCHAIN));
        statements.push(("UPDATE pollinations_tokens SET api_token = ?1 WHERE api_token <> ?1", IN_KEYCHAIN));
    }

    for (sql, marker) in statements {
        copy.execute(sql, [marker]).map_err(|e| format!("無法從備份移除金鑰: {}", e))?;
    }
    Ok(())
}

/// 還原時，備份裡的金鑰處理完的結果
#[derive(Default)]
pub struct RestoredKeys {
    /// 很舊的備份自己帶著的金鑰。資料真的換上去才放進鑰匙圈，還原沒做成就不能動到它
    carried: Vec<BackupKey>,
    /// 這台電腦沒有金鑰，要請使用者重新輸入的服務
    pub to_reenter: Vec<String>,
    /// 同上，而且連到自訂的位址。備份可能被人改過，要先請使用者確認位址
    pub to_check: Vec<String>,
}

struct BackupKey {
    /// 空的是 Pollinations
    provider_id: Option<String>,
    name: String,
    account: String,
    is_custom: bool,
    /// 舊版的備份才有，空的代表只有標記
    plaintext: Option<String>,
}

/// 換上去之前先把備份裡的金鑰處理好：明文全部拿掉，標記只留給這台電腦真的有金鑰的服務。
///
/// 鑰匙圈裡的金鑰只給原本的位址，備份裡的位址不同就會找不到，等於沒有。
pub fn settle_backup_keys(backup: &Connection, store: &dyn SecretStore) -> Result<RestoredKeys, String> {
    let mut keys = RestoredKeys::default();
    let providers = provider_secrets(backup)?;
    let token = plaintext_pollinations_token(backup)?;
    leave_keys_out_of_copy(backup)?;

    for ProviderSecret { id, name, stored, account, is_custom } in providers {
        let plaintext = (!is_in_keychain(&stored)).then(|| decode_legacy(&stored));
        let key = BackupKey { provider_id: Some(id), name, account, is_custom, plaintext };
        if key.plaintext.as_deref() == Some("") {
            forget_key(backup, &key)?;
        } else {
            keys.settle(backup, store, key)?;
        }
    }
    let has_token: bool = backup
        .query_row("SELECT EXISTS (SELECT 1 FROM pollinations_tokens)", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    if has_token {
        let key = BackupKey {
            provider_id: None,
            name: "Pollinations".to_string(),
            account: POLLINATIONS_ACCOUNT.to_string(),
            is_custom: false,
            plaintext: token.map(|(_, token)| token.trim().to_string()),
        };
        keys.settle(backup, store, key)?;
    }
    Ok(keys)
}

/// 資料庫不再說有這組金鑰
fn forget_key(conn: &Connection, key: &BackupKey) -> Result<(), String> {
    match &key.provider_id {
        Some(id) => conn.execute("UPDATE ai_providers SET api_key_encrypted = NULL WHERE id = ?1", [id]),
        None => conn.execute("DELETE FROM pollinations_tokens", []),
    }
    .map(|_| ())
    .map_err(|e| e.to_string())
}

impl RestoredKeys {
    fn settle(&mut self, backup: &Connection, store: &dyn SecretStore, key: BackupKey) -> Result<(), String> {
        match store.get(&key.account) {
            // 這台電腦現在用的比備份裡的新
            Ok(Some(_)) => Ok(()),
            _ if key.plaintext.is_some() && !key.is_custom => {
                self.carried.push(key);
                Ok(())
            }
            // 現在讀不到（例如使用者按了拒絕）不等於沒有，標記留著
            Err(e) if key.plaintext.is_none() => {
                log::warn!("無法確認鑰匙圈裡有沒有金鑰: {}", e);
                Ok(())
            }
            _ => self.ask_again(backup, key),
        }
    }

    fn ask_again(&mut self, conn: &Connection, key: BackupKey) -> Result<(), String> {
        let forgotten = forget_key(conn, &key);
        let list = if key.is_custom { &mut self.to_check } else { &mut self.to_reenter };
        list.push(key.name);
        forgotten
    }

    /// 資料換上去之後，把備份自己帶著的金鑰放進鑰匙圈。放不進去的請使用者重新輸入，不留在資料庫裡
    pub fn put_away(&mut self, live: &Connection, store: &dyn SecretStore) {
        for key in std::mem::take(&mut self.carried) {
            let secret = key.plaintext.as_deref().unwrap_or_default();
            let stored = store.get(&key.account).and_then(|current| match current {
                Some(_) => Ok(()),
                None => put_and_verify(store, &key.account, secret),
            });
            let Err(e) = stored else { continue };
            log::warn!("備份裡的金鑰放不進鑰匙圈: {}", e);
            if let Err(e) = self.ask_again(live, key) {
                log::error!("沒有金鑰的服務還標記成有: {}", e);
            }
        }
    }
}

fn put_and_verify(store: &dyn SecretStore, account: &str, secret: &str) -> Result<(), String> {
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

pub(crate) fn has_table(conn: &Connection, name: &str) -> Result<bool, String> {
    conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
        [name],
        |row| row.get::<_, i64>(0),
    )
    .map(|count| count > 0)
    .map_err(|e| e.to_string())
}

/// 資料庫裡說有金鑰的服務。`stored` 是標記，或舊版留下的明文
struct ProviderSecret {
    id: String,
    name: String,
    stored: String,
    account: String,
    is_custom: bool,
}

fn provider_secrets(conn: &Connection) -> Result<Vec<ProviderSecret>, String> {
    conn.prepare(
        "SELECT id, name, api_key_encrypted, provider_type, endpoint FROM ai_providers
         WHERE api_key_encrypted IS NOT NULL ORDER BY created_at",
    )
    .and_then(|mut stmt| {
        stmt.query_map([], |row| {
            let (id, kind, endpoint): (String, String, Option<String>) = (row.get(0)?, row.get(3)?, row.get(4)?);
            let site = destination(&kind, endpoint.as_deref());
            Ok(ProviderSecret {
                account: provider_account(&id, &site),
                is_custom: site != destination(&kind, None),
                name: row.get(1)?,
                stored: row.get(2)?,
                id,
            })
        })?
        .collect()
    })
    .map_err(|e| format!("無法讀取金鑰設定: {}", e))
}

fn plaintext_pollinations_token(conn: &Connection) -> Result<Option<(i64, String)>, String> {
    query_all(
        conn,
        "SELECT id, api_token FROM pollinations_tokens
         WHERE api_token <> ?1 AND is_active IS NOT FALSE ORDER BY updated_at DESC LIMIT 1",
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
    const OPENAI: &str = "https://api.openai.com";

    /// 測試裡的服務都是沒有填位址的 OpenAI，另外寫的除外
    fn account(id: &str) -> String {
        provider_account(id, OPENAI)
    }

    fn key_of(conn: &Connection, store: &MemoryStore, id: &str) -> Result<Option<String>, String> {
        provider_key(store, id, OPENAI, stored(conn, id).as_deref())
    }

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
        std::fs::read_dir(dir).unwrap().any(|entry| file_contains(&entry.unwrap().path(), needle))
    }

    fn file_contains(path: &std::path::Path, needle: &str) -> bool {
        std::fs::read(path).unwrap().windows(needle.len()).any(|window| window == needle.as_bytes())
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
        let report = move_plaintext_secrets(&conn, &store).unwrap();

        assert_eq!(report, MoveReport { moved: 2, failed: vec![] });
        assert_eq!(store.get(&account("a")).unwrap().as_deref(), Some(KEY));
        assert_eq!(store.get(POLLINATIONS_ACCOUNT).unwrap().as_deref(), Some(TOKEN));
        for secret in every_form {
            assert!(!files_contain(dir.path(), &secret), "檔案裡還有 {}", secret);
        }

        assert_eq!(key_of(&conn, &store, "a").unwrap().as_deref(), Some(KEY));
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
        let elsewhere = settle_backup_keys(&Connection::open(&copy).unwrap(), &MemoryStore::default()).unwrap();
        assert_eq!(elsewhere.to_reenter, ["a", "Pollinations"], "換一台電腦還原時，要知道少了哪幾個");
    }

    /// 金鑰還沒搬走就刪掉服務的話，內容會留在檔案的空白處。備份和還原都不能帶著走
    #[test]
    fn a_service_deleted_earlier_leaves_no_trace_in_copies() {
        let dir = tempfile::tempdir().unwrap();
        let (live, copies) = (dir.path().join("app.db"), dir.path().join("copies"));
        let conn = old_database(&live);
        conn.execute_batch("DELETE FROM ai_providers; DELETE FROM pollinations_tokens").unwrap();
        let write_out = || conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())).unwrap();
        write_out();
        let key = STANDARD.encode(KEY);
        assert!([&key, TOKEN].iter().all(|secret| file_contains(&live, secret)), "測試資料要先真的留著殘跡");

        crate::database::backup::backup_db_file(&live, &copies.join("backup.db")).unwrap();
        settle_backup_keys(&conn, &MemoryStore::default()).unwrap();
        write_out();

        for secret in [&key, TOKEN] {
            assert!(!files_contain(&copies, secret), "備份裡還有 {}", secret);
            assert!(!file_contains(&live, secret), "整理過要換上去的資料裡還有 {}", secret);
        }
    }

    #[test]
    fn nothing_is_erased_when_the_keychain_refuses() {
        let dir = tempfile::tempdir().unwrap();
        let conn = old_database(&dir.path().join("app.db"));
        let store = MemoryStore::default();
        store.lock_out(true);

        let report = move_plaintext_secrets(&conn, &store).unwrap();
        assert_eq!(report.moved, 0);
        assert_eq!(report.failed.len(), 2);
        assert!(report.failed.iter().all(|m| !m.contains(KEY) && !m.contains(TOKEN)));
        assert_eq!(key_of(&conn, &store, "a").unwrap().as_deref(), Some(KEY));

        store.lock_out(false);
        assert_eq!(move_plaintext_secrets(&conn, &store).unwrap().moved, 2);
        assert_eq!(stored(&conn, "a").as_deref(), Some(IN_KEYCHAIN_BOUND));
    }

    #[test]
    fn a_write_that_does_not_read_back_is_not_trusted() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        add_provider(&conn, "a", Some(&STANDARD.encode(KEY)));
        let store = MemoryStore::default();
        store.garble();

        let report = move_plaintext_secrets(&conn, &store).unwrap();
        assert_eq!((report.moved, report.failed.len()), (0, 1));
        assert_eq!(stored(&conn, "a"), Some(STANDARD.encode(KEY)));
    }

    #[test]
    fn a_delete_that_leaves_the_key_behind_is_not_trusted() {
        let store = MemoryStore::default();
        store.set(&account("a"), KEY).unwrap();
        store.keep_what_it_deletes(true);
        let said = store.delete(&account("a")).unwrap_err();
        assert!(said.contains("還在") && !said.contains(KEY), "{}", said);
        store.delete(&account("never-saved")).expect("本來就沒有的，刪除算成功");

        store.keep_what_it_deletes(false);
        store.delete(&account("a")).unwrap();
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

            let report = move_plaintext_secrets(&conn, &MemoryStore::default()).unwrap();
            assert_eq!(report, MoveReport { moved, failed: vec![] });
            assert!(!files_contain(dir.path(), secret), "檔案裡還有 {}", secret);
        }
    }

    #[test]
    fn running_twice_or_without_secrets_changes_nothing() {
        let conn = Connection::open_in_memory().unwrap();
        let store = MemoryStore::default();
        assert_eq!(
            move_plaintext_secrets(&conn, &store).unwrap(),
            MoveReport::default(),
            "全新的資料庫還沒有這些表"
        );

        run_migrations(&conn).unwrap();
        add_provider(&conn, "local", None);
        add_provider(&conn, "blank", Some(""));
        add_provider(&conn, "a", Some(&STANDARD.encode(KEY)));
        assert_eq!(move_plaintext_secrets(&conn, &store).unwrap().moved, 1);
        assert_eq!(
            move_plaintext_secrets(&conn, &store).unwrap(),
            MoveReport::default()
        );
        assert_eq!(stored(&conn, "local"), None);
        assert_eq!(stored(&conn, "blank"), None);
        assert_eq!(key_of(&conn, &store, "local").unwrap(), None);
    }

    /// 使用者曾退回舊版重新輸入過金鑰：資料庫裡的明文比鑰匙圈那組新
    #[test]
    fn a_key_typed_into_an_older_version_wins_at_startup() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        add_provider(&conn, "a", Some(&STANDARD.encode(KEY)));
        let store = MemoryStore::default();
        store.set(&account("a"), OLD_KEY).unwrap();

        move_plaintext_secrets(&conn, &store).unwrap();

        assert_eq!(store.get(&account("a")).unwrap().as_deref(), Some(KEY));
    }

    /// 以前的帳號名稱只有服務編號，看不出金鑰給哪裡用。啟動時換成寫著位址的
    #[test]
    fn keys_under_the_old_name_are_renamed_at_startup() {
        const MINE: &str = "https://mine.example";
        let conn = backup_with(&[("a", Some(MINE), Some(IN_KEYCHAIN)), ("gone", None, Some(IN_KEYCHAIN))]);
        let store = MemoryStore::default();
        store.set("ai-provider:a", KEY).unwrap();
        let usable = || provider_key(&store, "a", MINE, stored(&conn, "a").as_deref()).unwrap();

        store.lock_out(true);
        assert_eq!(move_plaintext_secrets(&conn, &store).unwrap().failed.len(), 2);
        store.lock_out(false);
        assert_eq!(usable().as_deref(), Some(KEY), "還沒換過來也要能用");

        assert_eq!(move_plaintext_secrets(&conn, &store).unwrap(), MoveReport { moved: 1, failed: vec![] });
        assert_eq!(stored(&conn, "a").as_deref(), Some(IN_KEYCHAIN_BOUND));
        assert_eq!(usable().as_deref(), Some(KEY));
        assert_eq!(store.get("ai-provider:a").unwrap(), None, "舊名稱的那筆不留著");
        assert_eq!(stored(&conn, "gone"), None, "鑰匙圈裡沒有，就不能說有");
        assert_eq!(move_plaintext_secrets(&conn, &store).unwrap(), MoveReport::default());
    }

    /// 資料庫裡的服務和位址不論怎麼換，都拿不到給別處用的金鑰
    #[test]
    fn a_key_only_answers_to_its_own_address() {
        let mine = Some("https://mine.example/v1");
        let (openai, openai_at) = (("openai", None), |address| ("openai", Some(address)));
        // 存金鑰時的服務與位址、資料庫後來寫的、拿不拿得到
        for (saved_for, now, found) in [
            (openai, openai, true),
            (openai, openai_at(" "), true),
            (openai, openai_at("https://api.openai.com/v1"), true),
            (("openai", mine), openai_at("https://MINE.example:443/v2"), true),
            (("openai", mine), openai, false),
            (("openai", mine), openai_at(""), false),
            (openai, ("openai", mine), false),
            (openai, ("openrouter", None), false),
            (openai, ("沒有這種服務", None), false),
            (("openai", mine), openai_at("https://evil.example/v1"), false),
            (("openai", mine), openai_at("http://mine.example/v1"), false),
            (("openai", mine), openai_at("https://mine.example:8443/v1"), false),
            (("openai", mine), openai_at("https://mine.example.evil.example/v1"), false),
            (openai, openai_at("讀不懂的位址"), false),
        ] {
            let store = MemoryStore::default();
            store.set(&provider_account("a", &destination(saved_for.0, saved_for.1)), KEY).unwrap();
            let key = provider_key(&store, "a", &destination(now.0, now.1), Some(IN_KEYCHAIN_BOUND));
            assert_eq!(key.is_ok(), found, "{:?} → {:?}", saved_for, now);
        }
    }

    /// 備份裡的服務編號可以是任何文字，不能靠編號湊出別人的帳號名稱
    #[test]
    fn a_crafted_id_does_not_reach_another_key() {
        let store = MemoryStore::default();
        store.set(&provider_account("a", "https://mine.example"), KEY).unwrap();
        store.set("ai-provider:b", KEY).unwrap();
        let crafted = backup_with(&[
            ("a@https://mine.example", None, Some(IN_KEYCHAIN_BOUND)),
            ("a@https://mine.example ", None, Some(IN_KEYCHAIN)),
            ("b", None, Some(IN_KEYCHAIN)),
        ]);

        let mut keys = settle_backup_keys(&crafted, &store).unwrap();
        keys.put_away(&crafted, &store);

        assert_eq!(keys.to_reenter.len(), 3);
        for id in ["a@https://mine.example", "a@https://mine.example ", "b"] {
            assert_eq!(key_of(&crafted, &store, id).unwrap(), None, "{}", id);
        }
    }

    /// Windows 讀名稱只讀到 NUL 為止，後面接的位址會不見
    #[test]
    fn the_address_is_never_cut_off_the_account_name() {
        let name = provider_account("a@https://mine.example.genesis-chronicle\0", "https://other.example");
        assert!(!name.contains('\0'));
        assert!(name.ends_with("@https://other.example"), "{:?}", name);
    }

    /// 一份備份，每個服務是一種情況。測試時當成還原到這台電腦
    fn backup_with(services: &[(&str, Option<&str>, Option<&str>)]) -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        for (id, endpoint, value) in services {
            let value = value.map(|key| if is_in_keychain(key) { key.to_string() } else { STANDARD.encode(key) });
            add_provider(&conn, id, value.as_deref());
            conn.execute("UPDATE ai_providers SET endpoint = ?1 WHERE id = ?2", params![endpoint, id]).unwrap();
        }
        conn
    }

    /// 還原之後每個服務拿到哪組金鑰，拿不到的要說清楚。同一份備份還原幾次都一樣
    #[test]
    fn a_restored_service_only_gets_a_key_meant_for_its_address() {
        const OFFICIAL: Option<&str> = None;
        let mine = Some("https://mine.example/v1");
        let evil = Some("https://evil.example/v1");
        let marker = Some(IN_KEYCHAIN_BOUND);
        let (keeps, reenter, check) = ("", "重新輸入", "先確認位址");
        // 服務、鑰匙圈裡那組是給哪個位址的、備份裡的位址、備份裡的金鑰、還原後拿到的、告訴使用者什麼
        let cases = [
            ("same_site", Some(mine), Some("https://mine.example/v2"), marker, Some(KEY), keeps),
            ("official", Some(OFFICIAL), OFFICIAL, marker, Some(KEY), keeps),
            ("official_typed_in", Some(OFFICIAL), Some("https://api.openai.com/v1"), marker, Some(KEY), keeps),
            ("older_marker", Some(OFFICIAL), OFFICIAL, Some(IN_KEYCHAIN), Some(KEY), keeps),
            ("redirected", Some(mine), evil, marker, None, check),
            ("newly_custom", Some(OFFICIAL), mine, marker, None, check),
            ("back_to_official", Some(mine), OFFICIAL, marker, None, reenter),
            ("other_computer", None, OFFICIAL, marker, None, reenter),
            ("other_computer_typed_in", None, Some("https://api.openai.com/v1"), marker, None, reenter),
            ("current_is_newer", Some(OFFICIAL), OFFICIAL, Some(OLD_KEY), Some(KEY), keeps),
            ("carried", None, OFFICIAL, Some(OLD_KEY), Some(OLD_KEY), keeps),
            ("carried_to_official", Some(mine), OFFICIAL, Some(OLD_KEY), Some(OLD_KEY), keeps),
            ("carried_elsewhere", None, evil, Some(OLD_KEY), None, check),
            ("never_had_one", None, OFFICIAL, None, None, keeps),
            ("blank", None, OFFICIAL, Some(""), None, keeps),
            ("only_spaces", None, OFFICIAL, Some("  "), None, keeps),
        ];
        let account_at = |id: &str, endpoint| provider_account(id, &destination("openai", endpoint));
        let store = MemoryStore::default();
        for (id, saved_for, ..) in cases {
            if let Some(endpoint) = saved_for {
                store.set(&account_at(id, endpoint), KEY).unwrap();
            }
        }
        for again in [false, true] {
            let backup = backup_with(&cases.map(|(id, _, endpoint, value, ..)| (id, endpoint, value)));

            let mut keys = settle_backup_keys(&backup, &store).unwrap();
            keys.put_away(&backup, &store);

            for (id, _, endpoint, _, expected, told) in cases {
                let site = destination("openai", endpoint);
                let got = provider_key(&store, id, &site, stored(&backup, id).as_deref());
                assert_eq!(got.unwrap().as_deref(), expected, "{}（第二次：{}）", id, again);
                assert_eq!(keys.to_reenter.iter().any(|name| name == id), told == reenter, "{}", id);
                assert_eq!(keys.to_check.iter().any(|name| name == id), told == check, "{}", id);
            }
        }
        let untouched = store.get(&account_at("redirected", mine)).unwrap();
        assert_eq!(untouched.as_deref(), Some(KEY), "選錯備份再還原回來時，原本的金鑰要還在");
    }

    /// 還原沒做成，鑰匙圈就不能多出東西，下次還原別份備份時會用到不對的那組
    #[test]
    fn a_backup_that_was_not_restored_leaves_the_keychain_alone() {
        let backup = backup_with(&[("a", None, Some(OLD_KEY))]);
        add_token(&backup, "default", TOKEN, true);
        let store = MemoryStore::default();

        let mut keys = settle_backup_keys(&backup, &store).unwrap();
        assert!(store.is_empty());

        keys.put_away(&backup, &store);
        assert_eq!(store.get(&account("a")).unwrap().as_deref(), Some(OLD_KEY));
        assert_eq!(store.get(POLLINATIONS_ACCOUNT).unwrap().as_deref(), Some(TOKEN));
    }

    /// 還原時鑰匙圈一時讀不到，換好之後又讀得到了：裡面那組比備份裡的新
    #[test]
    fn a_key_found_later_is_not_replaced_by_the_one_in_the_backup() {
        let backup = backup_with(&[("a", None, Some(OLD_KEY))]);
        let store = MemoryStore::default();
        store.set(&account("a"), KEY).unwrap();

        store.lock_out(true);
        let mut keys = settle_backup_keys(&backup, &store).unwrap();
        store.lock_out(false);
        keys.put_away(&backup, &store);

        assert_eq!(key_of(&backup, &store, "a").unwrap().as_deref(), Some(KEY));
        assert!(keys.to_reenter.is_empty());
    }

    /// 金鑰收不進去，連資料庫都寫不進去，至少要讓使用者知道
    #[test]
    fn a_missing_key_is_reported_even_when_the_library_cannot_be_changed() {
        let backup = backup_with(&[("a", None, Some(OLD_KEY))]);
        let store = MemoryStore::default();
        let mut keys = settle_backup_keys(&backup, &store).unwrap();
        backup
            .execute_batch("CREATE TRIGGER full BEFORE UPDATE ON ai_providers BEGIN SELECT RAISE(ABORT, '磁碟滿了'); END")
            .unwrap();

        store.lock_out(true);
        keys.put_away(&backup, &store);

        assert_eq!(keys.to_reenter, ["a"]);
    }

    /// 鑰匙圈不能用就明說，不能把舊備份裡的明文留在還原好的資料庫
    #[test]
    fn a_restore_never_leaves_plaintext_when_the_keychain_refuses() {
        let backup = backup_with(&[
            ("carried", None, Some(OLD_KEY)),
            ("here", None, Some(IN_KEYCHAIN_BOUND)),
            ("elsewhere", Some("https://mine.example/v1"), Some(OLD_KEY)),
        ]);
        add_token(&backup, "default", TOKEN, true);
        let store = MemoryStore::default();
        store.set(&account("here"), KEY).unwrap();
        store.lock_out(true);

        let mut keys = settle_backup_keys(&backup, &store).unwrap();
        keys.put_away(&backup, &store);

        assert_eq!(keys.to_reenter, ["carried", "Pollinations"]);
        assert_eq!(keys.to_check, ["elsewhere"], "明文拿掉了，要說");
        assert_eq!(stored(&backup, "carried"), None);
        assert_eq!(backup.query_row("SELECT COUNT(*) FROM pollinations_tokens", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        store.lock_out(false);
        assert_eq!(key_of(&backup, &store, "here").unwrap().as_deref(), Some(KEY), "暫時讀不到不等於沒有");
    }

    /// 明文從備份裡拿掉之後，換上去的檔案裡也找不到殘跡
    #[test]
    fn a_settled_backup_has_no_trace_of_its_keys() {
        let dir = tempfile::tempdir().unwrap();
        let conn = old_database(&dir.path().join("backup.db"));
        assert!(files_contain(dir.path(), &STANDARD.encode(KEY)), "測試資料要先真的含有金鑰");

        settle_backup_keys(&conn, &MemoryStore::default()).unwrap();
        crate::database::backup::backup_db_file(&dir.path().join("backup.db"), &dir.path().join("restored/live.db")).unwrap();

        for secret in [OLD_KEY, KEY].map(|key| STANDARD.encode(key)).iter().map(String::as_str).chain([TOKEN, REMOVED_TOKEN]) {
            assert!(!files_contain(&dir.path().join("restored"), secret), "還有 {}", secret);
        }
    }

    /// 停用的 Pollinations 權杖是使用者按過「移除」的，不能因為還原又撿回來用
    #[test]
    fn a_removed_token_does_not_come_back() {
        let backup = backup_with(&[]);
        add_token(&backup, "earlier", REMOVED_TOKEN, false);
        let store = MemoryStore::default();

        let mut keys = settle_backup_keys(&backup, &store).unwrap();
        keys.put_away(&backup, &store);

        assert!(store.is_empty() && keys.to_reenter.is_empty());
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
