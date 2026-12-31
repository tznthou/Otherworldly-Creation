//! 資料庫打不開時，讓使用者知道原因，而且有路可走。

use std::collections::HashMap;
use std::path::Path;

use rusqlite::ErrorCode;

use super::database::{settle_restored_secrets, RestoreResult};
use crate::database::backup::{backup_dir_for_db, is_damaged, replace_unopened};
use crate::database::connection::get_db_path;
use crate::database::init_database;
use crate::services::key_store::{system_store, withhold_keys_from_new_addresses};

#[derive(Debug, serde::Serialize)]
pub struct DatabaseProblem {
    /// 檔案內容壞了，要從備份還原。不是的話，排除原因再試一次就好
    pub damaged: bool,
    pub reason: String,
    /// 原始的錯誤訊息，回報問題時用
    pub detail: String,
    /// 連存放的資料夾都準備不好時是空的
    pub path: String,
    pub backup_dir: String,
}

/// 打開資料庫。已經打開就沒事；打不開時回報原因，排除之後可以再叫一次
#[tauri::command]
pub async fn open_database() -> Option<DatabaseProblem> {
    let error = init_database().err()?;
    log::error!("打不開資料庫: {:#}", error);
    let path = get_db_path().unwrap_or_default();
    let damaged = is_damaged(&path);
    Some(DatabaseProblem {
        damaged,
        reason: if damaged { "存放作品的檔案已經損壞".to_string() } else { explain(&error) },
        detail: format!("{:#}", error),
        backup_dir: backup_dir_for_db(&path).to_string_lossy().to_string(),
        path: path.to_string_lossy().to_string(),
    })
}

fn explain(error: &anyhow::Error) -> String {
    let code = error.downcast_ref::<rusqlite::Error>().and_then(rusqlite::Error::sqlite_error_code);
    match code {
        Some(ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked) => {
            "另一個程式正在使用這個檔案，請先關掉其他開著的創世紀元".to_string()
        }
        Some(ErrorCode::DiskFull) => "磁碟沒有空間了，請先清出一些空間".to_string(),
        Some(ErrorCode::CannotOpen | ErrorCode::PermissionDenied | ErrorCode::ReadOnly) => {
            "程式沒有權限讀寫這個檔案，或它所在的資料夾".to_string()
        }
        Some(ErrorCode::SystemIoFailure) => "讀寫磁碟時出錯，磁碟可能有問題".to_string(),
        _ => error.to_string(),
    }
}

/// 資料庫沒打開時的還原。讀不到原本的服務位址，有自訂位址的一律請使用者重新輸入金鑰
pub(super) fn restore_unopened(
    db_path: &Path,
    source_path: &Path,
    timestamp: &str,
) -> Result<RestoreResult, String> {
    let (previous, (keys_to_reenter, address_changed)) =
        replace_unopened(db_path, source_path, &backup_dir_for_db(db_path), timestamp, |backup| {
            let keys_to_reenter = settle_restored_secrets(backup, system_store());
            Ok((keys_to_reenter, withhold_keys_from_new_addresses(backup, &HashMap::new())?))
        })?;
    let safety_copy = previous.path.to_string_lossy().to_string();
    log::info!("打不開的資料庫已換成備份的內容，原本的檔案在 {}", safety_copy);

    init_database().map_err(|e| {
        format!("資料已經換成備份的內容，但還是打不開。原本的檔案在 {}。原因：{}", safety_copy, explain(&e))
    })?;
    Ok(RestoreResult {
        safety_copy,
        can_restore_again: previous.can_restore_again,
        keys_to_reenter,
        address_changed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn failure(code: std::os::raw::c_int) -> anyhow::Error {
        rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(code), None).into()
    }

    /// 使用者看得懂、也知道接下來要做什麼
    #[test]
    fn common_reasons_are_explained_in_plain_words() {
        use rusqlite::ffi::*;
        for (code, expected) in [
            (SQLITE_BUSY, "另一個程式正在使用"),
            (SQLITE_LOCKED, "另一個程式正在使用"),
            (SQLITE_FULL, "沒有空間"),
            (SQLITE_CANTOPEN, "沒有權限"),
            (SQLITE_PERM, "沒有權限"),
            (SQLITE_READONLY, "沒有權限"),
            (SQLITE_IOERR, "磁碟可能有問題"),
        ] {
            let reason = explain(&failure(code));
            assert!(reason.contains(expected), "{}: {}", code, reason);
        }
        assert_eq!(explain(&anyhow::anyhow!("升級到版本 5 失敗: 原因")), "升級到版本 5 失敗: 原因");
    }
}
