use std::path::{Path, PathBuf};
use rusqlite::Connection;
use crate::database::backup::{
    backup_db_file, backup_dir_for_db, check_integrity, create_backup_in_dir, restore_into, sidecar_path,
};
use crate::database::connection::get_db_path;
use crate::services::key_store::{
    drop_missing_markers, has_table, move_plaintext_secrets, service_addresses, system_store,
    withhold_keys_from_new_addresses, Prefer, SecretStore,
};

/// 手動備份到使用者選的位置
#[tauri::command]
pub async fn backup_database(path: String) -> Result<(), String> {
    let source_path = get_db_path().map_err(|e| e.to_string())?;
    backup_db_file(&source_path, Path::new(&path))?;
    log::info!("資料庫已備份至: {}", path);
    Ok(())
}

/// 回傳預設備份目錄，給設定畫面顯示「沒有自訂位置時會存到哪」
#[tauri::command]
pub async fn get_default_backup_dir() -> Result<String, String> {
    let db_path = get_db_path().map_err(|e| e.to_string())?;
    Ok(backup_dir_for_db(&db_path).to_string_lossy().to_string())
}

/// 執行一次自動備份，回傳備份檔完整路徑
///
/// location 留空時落到預設目錄；max_files 決定保留幾份。
#[tauri::command]
pub async fn create_auto_backup(
    location: Option<String>,
    max_files: Option<usize>,
) -> Result<String, String> {
    log::info!(
        "開始自動備份 (location={:?}, max_files={:?})",
        location,
        max_files
    );
    let db_path = get_db_path().map_err(|e| e.to_string())?;

    let dir = match location.as_deref().map(str::trim) {
        Some(custom) if !custom.is_empty() => PathBuf::from(custom),
        _ => backup_dir_for_db(&db_path),
    };

    let timestamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let backup_path = create_backup_in_dir(&db_path, &dir, &timestamp, max_files)?;

    log::info!("自動備份完成: {}", backup_path.display());
    Ok(backup_path.to_string_lossy().to_string())
}

#[derive(Debug, serde::Serialize)]
pub struct RestoreResult {
    /// 還原前的資料放在哪，選錯檔案時還救得回來
    pub safety_copy: String,
    /// 備份裡不帶金鑰，這台電腦也沒有的，要請使用者重新輸入
    pub keys_to_reenter: Vec<String>,
    /// 備份裡的連線位址和還原前不同，金鑰沒有跟著沿用的服務
    pub address_changed: Vec<String>,
}

/// 舊備份可能帶著明文金鑰，還原後立刻搬進鑰匙圈
fn settle_restored_secrets(conn: &Connection, store: &dyn SecretStore) -> Vec<String> {
    match move_plaintext_secrets(conn, store, Prefer::Keychain) {
        Ok(report) => report
            .failed
            .iter()
            .for_each(|e| log::warn!("備份裡的金鑰還沒搬進鑰匙圈，下次啟動再試。{}", e)),
        Err(e) => log::warn!("檢查備份裡的金鑰失敗: {}", e),
    }
    drop_missing_markers(conn, store).unwrap_or_else(|e| {
        log::warn!("無法確認鑰匙圈裡有沒有金鑰: {}", e);
        Vec::new()
    })
}

/// 從備份還原
#[tauri::command]
pub async fn restore_database(path: String) -> Result<RestoreResult, String> {
    let db_path = get_db_path().map_err(|e| e.to_string())?;
    let db = crate::database::get_db().map_err(|e| e.to_string())?;
    let mut live = db
        .lock()
        .map_err(|_| "資料庫鎖定狀態異常，請重新啟動應用程式".to_string())?;

    let addresses = service_addresses(&live)?;
    let timestamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let safety = restore_into(
        &mut live,
        &db_path,
        Path::new(&path),
        &backup_dir_for_db(&db_path),
        &timestamp,
    )?;

    log::info!("資料庫已從備份還原: {}，還原前的資料在 {}", path, safety.display());
    let keys_to_reenter = settle_restored_secrets(&live, system_store());
    let address_changed = withhold_keys_from_new_addresses(&live, &addresses).map_err(|e| {
        format!(
            "資料已還原，但無法確認備份裡的服務位址。使用 AI 功能之前，請先到 AI 設定檢查每個服務的位址。還原前的資料在 {}。原因：{}",
            safety.display(),
            e
        )
    })?;
    Ok(RestoreResult {
        safety_copy: safety.to_string_lossy().to_string(),
        keys_to_reenter,
        address_changed,
    })
}

const REQUIRED_TABLES: [&str; 5] = ["projects", "chapters", "characters", "character_relationships", "settings"];

#[derive(Debug, serde::Serialize)]
pub struct DatabaseIssue {
    pub description: String,
    pub suggestion: String,
}

#[derive(Debug, serde::Serialize)]
pub struct DatabaseHealth {
    pub issues: Vec<DatabaseIssue>,
    /// 讀不到就是 None，不能說成 0
    pub projects: Option<i64>,
    pub chapters: Option<i64>,
    pub characters: Option<i64>,
    pub size: u64,
    /// 刪掉的內容還佔著的位元組數
    pub reclaimable: i64,
    pub path: String,
}

/// 還沒併進主檔的 -wal 也佔空間
fn size_on_disk(db_path: &Path) -> u64 {
    [db_path.to_path_buf(), sidecar_path(db_path, "-wal")]
        .iter()
        .map(|path| std::fs::metadata(path).map_or(0, |file| file.len()))
        .sum()
}

fn damage_in(conn: &Connection) -> Option<String> {
    let found: Vec<String> = conn
        .prepare("PRAGMA integrity_check")
        .and_then(|mut stmt| stmt.query_map([], |row| row.get(0))?.collect())
        .unwrap_or_else(|e| vec![e.to_string()]);
    if found == ["ok"] {
        return None;
    }
    let lines = found.iter().flat_map(|part| part.lines()).filter(|line| !line.starts_with("***"));
    Some(lines.take(3).collect::<Vec<_>>().join("\n"))
}

fn examine(conn: &Connection, db_path: &Path) -> DatabaseHealth {
    let number = |sql: &str| conn.query_row(sql, [], |row| row.get::<_, i64>(0)).ok();
    let mut issues = Vec::new();

    if let Some(damage) = damage_in(conn) {
        // quick_check 不比對索引，過得了就表示只有索引對不上
        let suggestion = match check_integrity(conn) {
            Ok(()) => "只有索引和內容對不上，按「整理資料庫」就會重建。",
            Err(_) => "請按「另存備份或還原」，選一份以前的備份還原。",
        };
        issues.push(DatabaseIssue {
            description: format!("資料庫有損壞：{}", damage),
            suggestion: suggestion.to_string(),
        });
    } else {
        let missing: Vec<&str> = REQUIRED_TABLES
            .into_iter()
            .filter(|table| !matches!(has_table(conn, table), Ok(true)))
            .collect();
        if !missing.is_empty() {
            issues.push(DatabaseIssue {
                description: format!("少了必要的資料表：{}", missing.join("、")),
                suggestion: "請按「另存備份或還原」，選一份以前的備份還原。".to_string(),
            });
        }
    }

    DatabaseHealth {
        issues,
        projects: number("SELECT COUNT(*) FROM projects"),
        chapters: number("SELECT COUNT(*) FROM chapters"),
        characters: number("SELECT COUNT(*) FROM characters"),
        size: size_on_disk(db_path),
        reclaimable: number("PRAGMA freelist_count").unwrap_or(0) * number("PRAGMA page_size").unwrap_or(0),
        path: db_path.to_string_lossy().to_string(),
    }
}

#[tauri::command]
pub async fn health_check() -> Result<DatabaseHealth, String> {
    let db_path = get_db_path().map_err(|e| e.to_string())?;
    let conn = Connection::open(&db_path).map_err(|e| format!("無法連接資料庫: {}", e))?;
    Ok(examine(&conn, &db_path))
}

/// 內容已經損壞時不動它：整理會重寫整個檔案，讀不出來的部分可能就此消失
fn tidy(conn: &Connection) -> Result<(), String> {
    check_integrity(conn).map_err(|e| format!("{}\n沒有整理。請從以前的備份還原。", e))?;
    conn.execute_batch("REINDEX; VACUUM; ANALYZE; PRAGMA wal_checkpoint(TRUNCATE);")
        .map_err(|e| format!("整理資料庫失敗: {}", e))
}

#[tauri::command]
pub async fn run_database_maintenance() -> Result<u64, String> {
    let db_path = get_db_path().map_err(|e| e.to_string())?;
    let conn = Connection::open(&db_path).map_err(|e| format!("無法連接資料庫: {}", e))?;
    let before = size_on_disk(&db_path);
    tidy(&conn)?;
    let freed = before.saturating_sub(size_on_disk(&db_path));
    log::info!("資料庫整理完成，收回 {} 位元組", freed);
    Ok(freed)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCHEMA: &str = "
        PRAGMA journal_mode = WAL;
        CREATE TABLE projects (id TEXT); CREATE TABLE characters (id TEXT);
        CREATE TABLE character_relationships (id TEXT); CREATE TABLE settings (id TEXT);
        CREATE TABLE chapters (id INTEGER PRIMARY KEY, title TEXT, content TEXT);
        CREATE INDEX by_title ON chapters (title);";

    struct Fixture {
        _dir: tempfile::TempDir,
        path: PathBuf,
        conn: Connection,
    }

    fn database(chapters: usize) -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        for n in 0..chapters {
            conn.execute(
                "INSERT INTO chapters (title, content) VALUES (?1, ?2)",
                [format!("第{}章", n), "起霧了。".repeat(2000)],
            )
            .unwrap();
        }
        Fixture { _dir: dir, path, conn }
    }

    /// 內文很長時會接著放在好幾頁，每頁開頭 4 個位元組是下一頁的編號。寫壞其中一頁，後面就斷了
    fn break_a_chapter(Fixture { _dir, path, conn }: Fixture) -> Fixture {
        conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)").unwrap();
        let size: i64 = conn.query_row("PRAGMA page_size", [], |row| row.get(0)).unwrap();
        conn.close().unwrap();
        let mut bytes = std::fs::read(&path).unwrap();
        let middle = bytes
            .chunks_mut(size as usize)
            .find(|page| page[0] == 0 && page[..4] != [0; 4] && page.windows(9).any(|part| part == "起霧了".as_bytes()))
            .unwrap();
        middle.fill(0xff);
        std::fs::write(&path, bytes).unwrap();
        let conn = Connection::open(&path).unwrap();
        Fixture { _dir, path, conn }
    }

    fn advice(db: &Fixture) -> Vec<(String, String)> {
        examine(&db.conn, &db.path).issues.into_iter().map(|issue| (issue.description, issue.suggestion)).collect()
    }

    #[test]
    fn a_healthy_database_reports_what_is_really_there() {
        let db = database(3);
        let health = examine(&db.conn, &db.path);
        assert!(health.issues.is_empty(), "{:?}", health.issues);
        assert_eq!((health.projects, health.chapters, health.characters), (Some(0), Some(3), Some(0)));
        assert_eq!(health.reclaimable, 0);
        assert_eq!(health.path, db.path.to_string_lossy());
        let main = std::fs::metadata(&db.path).unwrap().len();
        let wal = std::fs::metadata(sidecar_path(&db.path, "-wal")).unwrap().len();
        assert!(wal > 0);
        assert_eq!(health.size, main + wal, "還沒併進主檔的內容也佔空間");
    }

    #[test]
    fn a_missing_table_is_reported_and_tidying_does_not_pretend_to_fix_it() {
        let db = database(1);
        db.conn.execute_batch("DROP TABLE characters; DROP TABLE settings").unwrap();
        let before = advice(&db);
        assert_eq!(before.len(), 1);
        assert_eq!(before[0].0, "少了必要的資料表：characters、settings");
        assert_eq!(examine(&db.conn, &db.path).characters, None, "讀不到不能說成 0");
        assert!(before[0].1.contains("備份還原"));

        tidy(&db.conn).unwrap();
        assert_eq!(advice(&db), before);
    }

    #[test]
    fn an_index_that_no_longer_matches_is_rebuilt_by_tidying() {
        let db = database(3);
        db.conn
            .execute_batch(
                "PRAGMA writable_schema = ON;
                 UPDATE sqlite_master SET sql = 'CREATE INDEX by_title ON chapters (content)' WHERE name = 'by_title';
                 PRAGMA writable_schema = RESET;",
            )
            .unwrap();
        let found = advice(&db);
        assert_eq!(found.len(), 1);
        assert!(found[0].0.contains("by_title"), "{}", found[0].0);
        assert!(found[0].1.contains("整理資料庫"), "{}", found[0].1);

        tidy(&db.conn).unwrap();
        assert_eq!(advice(&db), []);
    }

    #[test]
    fn damaged_chapters_are_left_untouched() {
        let db = break_a_chapter(database(3));
        let found = advice(&db);
        assert_eq!(found.len(), 1);
        assert!(found[0].0.starts_with("資料庫有損壞：Tree "), "{}", found[0].0);
        assert_eq!(found[0].0.lines().count(), 3, "{}", found[0].0);
        assert!(found[0].1.contains("備份還原"), "{}", found[0].1);

        let before = std::fs::read(&db.path).unwrap();
        let refused = tidy(&db.conn).unwrap_err();
        assert!(refused.contains("沒有整理") && refused.contains("備份還原"), "{}", refused);
        assert_eq!(std::fs::read(&db.path).unwrap(), before);
    }

    #[test]
    fn a_file_that_cannot_even_be_checked_is_not_called_healthy() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        std::fs::write(&path, "起霧了".repeat(500)).unwrap();
        let health = examine(&Connection::open(&path).unwrap(), &path);
        assert_eq!(health.issues.len(), 1);
        assert_eq!(health.issues[0].description, "資料庫有損壞：file is not a database");
        assert!(health.issues[0].suggestion.contains("備份還原"));
        assert_eq!(health.projects, None);
    }

    #[test]
    fn tidying_gives_back_the_space_of_deleted_chapters() {
        let db = database(200);
        db.conn.execute("DELETE FROM chapters WHERE id > 10", []).unwrap();
        let before = examine(&db.conn, &db.path);
        assert!(before.reclaimable > 1_000_000, "{}", before.reclaimable);

        tidy(&db.conn).unwrap();
        let after = examine(&db.conn, &db.path);
        assert_eq!((after.reclaimable, after.chapters), (0, Some(10)));
        assert!(after.size < before.size / 4, "{} → {}", before.size, after.size);
        assert_eq!(std::fs::metadata(sidecar_path(&db.path, "-wal")).unwrap().len(), 0);
    }
}
