pub mod backup;
pub mod connection;
pub mod migrations;
pub mod models;

use anyhow::Result;
use rusqlite::Connection;
use crate::services::key_store::{move_plaintext_secrets, system_store, Prefer};
use std::sync::{Arc, Mutex};

// 全域資料庫連接
static DB_INSTANCE: std::sync::OnceLock<Arc<Mutex<Connection>>> = std::sync::OnceLock::new();

/// 初始化資料庫連接。打不開時可以排除原因再呼叫一次
pub fn init_database() -> Result<()> {
    if DB_INSTANCE.get().is_some() {
        return Ok(());
    }
    let now = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    backup::keep_leftover_wal(&connection::get_db_path()?, &now).map_err(anyhow::Error::msg)?;
    let db = connection::create_connection()?;
    // 要在留副本之前搬，不然金鑰會跟著副本留下來
    move_secrets_to_keychain(&db);
    keep_copy_before_upgrade(&db);
    migrations::run_migrations(&db)?;

    let _ = DB_INSTANCE.set(Arc::new(Mutex::new(db)));

    log::info!("資料庫初始化完成");
    Ok(())
}

/// 搬不動也繼續啟動：金鑰留在原處仍然能用，下次啟動再試
fn move_secrets_to_keychain(db: &Connection) {
    match move_plaintext_secrets(db, system_store(), Prefer::Database) {
        Ok(report) => {
            if report.moved > 0 {
                log::info!("已把 {} 組金鑰從資料庫搬進系統鑰匙圈", report.moved);
            }
            for reason in report.failed {
                log::warn!("金鑰還沒搬進鑰匙圈，下次啟動再試。{}", reason);
            }
        }
        Err(e) => log::warn!("檢查舊金鑰失敗: {}", e),
    }
}

/// 升級 schema 之前留一份舊資料。
///
/// 留不下來也繼續：升級本身是交易，失敗會自己退回，不該因此讓使用者打不開程式。
fn keep_copy_before_upgrade(db: &Connection) {
    let upgrading = matches!(
        migrations::get_current_version(db),
        Ok(v) if v > 0 && v < migrations::DB_VERSION
    );
    if !upgrading {
        return;
    }
    let result = connection::get_db_path().map_err(|e| e.to_string()).and_then(|path| {
        let timestamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
        backup::create_safety_copy(&path, &backup::backup_dir_for_db(&path), "upgrade", &timestamp)
    });
    match result {
        Ok(path) => log::info!("升級前的資料已備份到 {}", path.display()),
        Err(e) => log::warn!("升級前備份失敗，繼續升級: {}", e),
    }
}

/// 獲取資料庫連接
pub fn get_db() -> Result<Arc<Mutex<Connection>>> {
    DB_INSTANCE.get()
        .ok_or_else(|| anyhow::anyhow!("Database not initialized"))
        .map(|db| db.clone())
}