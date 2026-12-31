//! 資料庫打不開時，讓使用者知道原因，而且有路可走。

use std::path::Path;

use rusqlite::ErrorCode;

use super::database::RestoreResult;
use crate::database::backup::{backup_dir_for_db, is_damaged, replace_unopened};
use crate::database::connection::get_db_path;
use crate::database::{get_db, init_database};
use crate::services::key_store::{settle_backup_keys, system_store};

#[derive(Debug, serde::Serialize)]
pub struct DatabaseProblem {
    /// 檔案內容壞了，要從備份還原。不是的話，排除原因再試一次就好
    pub damaged: bool,
    /// 別的程式正開著它，這時不能換掉檔案
    pub in_use: bool,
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
    let in_use = is_in_use(&error);
    let damaged = !in_use && is_damaged(&path);
    Some(DatabaseProblem {
        damaged,
        in_use,
        reason: if damaged { "存放作品的檔案已經損壞".to_string() } else { explain(&error) },
        detail: format!("{:#}", error),
        backup_dir: backup_dir_for_db(&path).to_string_lossy().to_string(),
        path: path.to_string_lossy().to_string(),
    })
}

fn error_code(error: &anyhow::Error) -> Option<ErrorCode> {
    error.downcast_ref::<rusqlite::Error>().and_then(rusqlite::Error::sqlite_error_code)
}

fn is_in_use(error: &anyhow::Error) -> bool {
    matches!(error_code(error), Some(ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked))
}

fn explain(error: &anyhow::Error) -> String {
    match error_code(error) {
        Some(ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked) => {
            "另一個程式正在使用這個檔案，請先關掉其他開著的創世紀元".to_string()
        }
        Some(ErrorCode::DiskFull) => "磁碟沒有空間了，請先清出一些空間".to_string(),
        Some(ErrorCode::CannotOpen | ErrorCode::PermissionDenied | ErrorCode::ReadOnly) => {
            "程式沒有權限讀寫這個檔案，或它所在的資料夾".to_string()
        }
        Some(ErrorCode::SystemIoFailure) => "讀寫磁碟時出錯，磁碟可能有問題".to_string(),
        _ => format!("{:#}", error),
    }
}

/// 資料庫沒打開時的還原，`error` 是打不開的原因
pub(super) fn restore_unopened(
    error: &anyhow::Error,
    db_path: &Path,
    source_path: &Path,
    timestamp: &str,
) -> Result<RestoreResult, String> {
    // 檔案是好的，只是有人開著。換掉的話，那個程式之後寫的會落在搬走的那一份裡
    if is_in_use(error) {
        return Err(explain(error));
    }
    let (previous, keys) =
        replace_unopened(db_path, source_path, timestamp, |backup| settle_backup_keys(backup, system_store()))?;
    log::info!("打不開的資料庫已換成備份的內容，原本的檔案在 {}", previous.path.display());

    let db = init_database().and_then(|_| get_db()).map_err(|e| {
        format!(
            "資料已經換成備份的內容，但還是打不開。原本的檔案在 {}。原因：{}",
            previous.path.display(),
            explain(&e)
        )
    })?;
    let live = db.lock().map_err(|_| "資料庫鎖定狀態異常，請重新啟動應用程式".to_string())?;
    Ok(RestoreResult::finish(&live, previous, keys))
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
        assert_eq!(explain(&anyhow::anyhow!("原因").context("升級到版本 5 失敗")), "升級到版本 5 失敗: 原因");
    }

    /// 升級到一半才發現被占用，也是被占用。當成檔案有問題的話，好的檔案會被換掉
    #[test]
    fn being_in_use_is_recognised_during_an_upgrade() {
        let dir = tempfile::tempdir().unwrap();
        let open = || {
            let conn = rusqlite::Connection::open(dir.path().join("live.db")).unwrap();
            conn.busy_timeout(std::time::Duration::ZERO).unwrap();
            conn
        };
        let (conn, other_program) = (open(), open());
        conn.execute_batch("PRAGMA journal_mode = WAL; CREATE TABLE db_version (version INTEGER PRIMARY KEY)").unwrap();
        other_program.execute_batch("BEGIN IMMEDIATE").unwrap();

        let error = crate::database::migrations::run_migrations(&conn).unwrap_err();

        assert!(error.to_string().contains("升級到版本 1 失敗"), "{:#}", error);
        assert!(is_in_use(&error));
        assert!(!is_in_use(&anyhow::anyhow!("其他原因").context("升級到版本 5 失敗")));
    }
}
