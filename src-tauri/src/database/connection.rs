use anyhow::Result;
use rusqlite::{Connection, OpenFlags};
use std::path::{Path, PathBuf};

/// 獲取資料庫檔案路徑
pub fn get_db_path() -> Result<PathBuf> {
    crate::utils::app_paths::database_path().map_err(|e| anyhow::anyhow!("無法定位資料庫: {}", e))
}

/// 創建資料庫連接
pub fn create_connection() -> Result<Connection> {
    let db_path = get_db_path()?;
    
    log::info!("正在連接資料庫: {:?}", db_path);

    let conn = Connection::open_with_flags(&db_path, usual_flags() | OpenFlags::SQLITE_OPEN_CREATE)?;
    apply_settings(&conn)?;

    log::info!("資料庫連接成功，已啟用性能優化");
    Ok(conn)
}

fn usual_flags() -> OpenFlags {
    OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_FULL_MUTEX
}

/// 打開已經存在的檔案，不會建新的。還沒有讀，也沒有鎖，設定要另外套
pub fn open_existing(db_path: &Path) -> rusqlite::Result<Connection> {
    Connection::open_with_flags(db_path, usual_flags())
}

/// 每一條連線都要的設定
pub fn apply_settings(conn: &Connection) -> rusqlite::Result<()> {
    // 啟用外鍵約束
    conn.pragma_update(None, "foreign_keys", &true)?;
    
    // === 性能優化設定 ===
    
    // 設置 WAL 模式以提高性能（允許並行讀寫）
    conn.pragma_update(None, "journal_mode", &"WAL")?;
    
    // 設置同步模式為 NORMAL（平衡性能和安全性）
    conn.pragma_update(None, "synchronous", &"NORMAL")?;
    
    // 增加緩存大小（預設 -2000，約 2MB）
    conn.pragma_update(None, "cache_size", &-8000)?; // ~8MB 緩存
    
    // 設置臨時表存儲位置為內存
    conn.pragma_update(None, "temp_store", &"MEMORY")?;
    
    // 設置 mmap 大小以提高大文件性能
    conn.pragma_update(None, "mmap_size", &268435456)?; // 256MB
    
    // 優化查詢計劃器
    conn.pragma_update(None, "optimize", &1000)?;
    
    // 自動清理設置
    conn.pragma_update(None, "auto_vacuum", &"INCREMENTAL")
}
