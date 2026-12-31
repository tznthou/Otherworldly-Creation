//! 資料庫的備份與還原。
//!
//! 兩個不變條件：
//! 1. 失敗的備份不會動到既有的備份檔。
//! 2. 還原只有「完整成功」和「原本的資料一個字都沒變」兩種結果，
//!    而且成功時還原前的資料也留有一份。

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use rusqlite::backup::{Backup, StepResult};
use rusqlite::Connection;

use super::migrations;
use crate::services::key_store::leave_keys_out_of_copy;

/// 自動備份檔名前綴。rotation 靠它辨認哪些檔案歸自己管，
/// 使用者放在同一個資料夾的其他檔案不會被掃到。
const AUTO_BACKUP_PREFIX: &str = "genesis-chronicle-backup-";

/// 還原與升級前的安全副本。前綴與自動備份不同，日常輪替才不會把退路刪掉。
const SAFETY_PREFIX: &str = "before-";
const SAFETY_KEEP: usize = 5;

/// 別的連線占用資料庫時最多等這麼久
const LOCK_TIMEOUT: Duration = Duration::from_secs(10);

/// 將資料庫備份到指定路徑
///
/// 走 SQLite Online Backup API 而不是 fs::copy——資料庫是 WAL 模式，
/// 單純複製主檔會漏掉 -wal 裡尚未 checkpoint 的內容，而且備份檔照樣通過
/// integrity_check，看起來健康卻少了最近寫入的章節。
///
/// 先寫到旁邊的暫存檔，檢查過才換上去，所以失敗時原本的備份還在。
pub fn backup_db_file(source_path: &Path, dest_path: &Path) -> Result<(), String> {
    if !source_path.exists() {
        return Err("資料庫檔案不存在".to_string());
    }
    if is_same_file(source_path, dest_path) {
        return Err("不能把備份存到使用中的資料庫檔案上，請換一個檔名或資料夾".to_string());
    }
    if dest_path.exists() && !looks_like_database(dest_path) {
        return Err("那個位置已經有別的檔案，而且不是備份。請換一個檔名".to_string());
    }
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("無法建立目標目錄: {}", e))?;
    }

    let partial = sidecar_path(dest_path, &format!(".partial-{}", uuid::Uuid::new_v4()));
    let result = write_verified_copy(source_path, &partial).and_then(|_| {
        // 舊備份若留有 -wal，會被 SQLite 套用到新的主檔上
        remove_wal_sidecars(dest_path)?;
        fs::rename(&partial, dest_path).map_err(|e| format!("無法寫入備份檔: {}", e))
    });

    if result.is_err() {
        let _ = fs::remove_file(&partial);
        let _ = remove_wal_sidecars(&partial);
    }
    result
}

/// 只有舊備份可以被新備份取代。空檔案是系統存檔視窗預先建立的。
fn looks_like_database(path: &Path) -> bool {
    let mut header = [0u8; 16];
    match fs::File::open(path).and_then(|mut file| file.read(&mut header)) {
        Ok(0) => true,
        Ok(_) => &header == b"SQLite format 3\0",
        Err(_) => false,
    }
}

fn write_verified_copy(source_path: &Path, partial: &Path) -> Result<(), String> {
    let source = Connection::open(source_path).map_err(|e| format!("無法開啟來源資料庫: {}", e))?;
    let mut dest = Connection::open(partial).map_err(|e| format!("無法建立備份檔: {}", e))?;

    copy_database(&source, &mut dest, 100)?;
    check_integrity(&dest)?;
    // 鑰匙圈壞掉時金鑰會暫時留在資料庫裡，但不能跟著備份檔離開這台電腦
    leave_keys_out_of_copy(&dest)?;

    // 收成單一檔案，複製到隨身碟或唯讀位置也能直接開
    dest.pragma_update(None, "journal_mode", "DELETE")
        .map_err(|e| format!("無法完成備份檔: {}", e))?;
    dest.close().map_err(|(_, e)| format!("無法完成備份檔: {}", e))
}

/// 把 source 的內容完整寫進 dest。中途失敗時 SQLite 會把 dest 退回原樣。
fn copy_database(source: &Connection, dest: &mut Connection, pages: i32) -> Result<(), String> {
    let backup = Backup::new(source, dest).map_err(|e| format!("無法開始複製資料庫: {}", e))?;
    let deadline = Instant::now() + LOCK_TIMEOUT;
    loop {
        match backup.step(pages).map_err(|e| format!("複製資料庫失敗: {}", e))? {
            StepResult::Done => return Ok(()),
            StepResult::More => {}
            // rusqlite 的 run_to_completion 在這裡會無限重試，畫面就永遠停在「處理中」
            _ if Instant::now() > deadline => {
                return Err("資料庫正被其他程式使用，請稍後再試".to_string());
            }
            _ => std::thread::sleep(Duration::from_millis(50)),
        }
    }
}

pub(crate) fn check_integrity(conn: &Connection) -> Result<(), String> {
    let result: String = conn
        .query_row("PRAGMA quick_check(1)", [], |row| row.get(0))
        .map_err(|e| format!("無法讀取資料庫內容: {}", e))?;
    if result == "ok" {
        Ok(())
    } else {
        Err(format!("資料庫內容已損壞: {}", result))
    }
}

/// 從備份還原到使用中的連線，回傳還原前資料的安全副本位置
///
/// 不直接覆蓋檔案：app 執行中有連線開著這個檔案，換掉底下的檔案會讓
/// 舊連線的快取寫回新檔，兩份資料混在一起。改成先在暫存目錄把備份檢查完、
/// 升級到目前的 schema，最後才用 SQLite 的交易一次寫入。
pub fn restore_into(
    live: &mut Connection,
    live_path: &Path,
    source_path: &Path,
    safety_dir: &Path,
    timestamp: &str,
) -> Result<PathBuf, String> {
    if !source_path.is_file() {
        return Err("備份檔案不存在".to_string());
    }
    if is_same_file(source_path, live_path) {
        return Err("選到的是目前正在使用的資料庫，不是備份檔".to_string());
    }

    let staging = tempfile::tempdir().map_err(|e| format!("無法建立暫存目錄: {}", e))?;
    let staged = open_staged_copy(source_path, staging.path())?;

    let safety = create_safety_copy(live_path, safety_dir, "restore", timestamp)?;

    // 安全副本不含金鑰，要退回到一字不差得用這一份
    let mut original = Connection::open_in_memory().map_err(|e| format!("無法準備還原: {}", e))?;
    copy_database(live, &mut original, -1)?;

    copy_database(&staged, live, -1)?;
    if let Err(e) = check_integrity(live) {
        copy_database(&original, live, -1)
            .map_err(|e| format!("還原失敗，原本的資料在 {}: {}", safety.display(), e))?;
        return Err(format!("還原後的資料有問題，已退回原本的內容: {}", e));
    }

    Ok(safety)
}

/// 分頁大小不同就不是一對。SQLite 3.54 以前硬讀會把記憶體裡的舊內容當成資料（CVE-2026-119375）
fn wal_belongs_to(wal: &Path, database: &Path) -> bool {
    let read = |path: &Path, at: usize, len: usize| -> Option<u32> {
        let mut header = Vec::new();
        fs::File::open(path).ok()?.take(32).read_to_end(&mut header).ok()?;
        Some(header.get(at..at + len)?.iter().fold(0, |value, byte| (value << 8) | u32::from(*byte)))
    };
    match (read(wal, 8, 4), read(database, 16, 2)) {
        (Some(wal_page), Some(1)) => wal_page == 65536,
        (Some(wal_page), Some(page)) => wal_page == page,
        // 空的 -wal 沒有內容可讀
        (None, _) => true,
        (_, None) => false,
    }
}

/// 複製一份備份到暫存目錄檢查並升級，全程不動使用者的備份檔
fn open_staged_copy(source_path: &Path, staging: &Path) -> Result<Connection, String> {
    let staged_path = staging.join("staged.db");
    fs::copy(source_path, &staged_path).map_err(|e| format!("無法讀取備份檔: {}", e))?;

    // 使用者可能是直接複製整個資料夾來備份的，-wal 裡有還沒併進主檔的章節
    let wal = sidecar_path(source_path, "-wal");
    if wal.is_file() {
        let staged_wal = sidecar_path(&staged_path, "-wal");
        fs::copy(&wal, &staged_wal).map_err(|e| format!("無法讀取備份檔: {}", e))?;
        if !wal_belongs_to(&staged_wal, &staged_path) {
            return Err("備份檔和旁邊的 -wal 檔不是同一份資料，請把 -wal 檔移開再試".to_string());
        }
    }

    let conn = Connection::open(&staged_path).map_err(|e| format!("無法開啟備份檔: {}", e))?;
    check_integrity(&conn).map_err(|_| "這個檔案不是資料庫，或內容已經損壞".to_string())?;

    for table in ["db_version", "projects", "chapters"] {
        let found: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [table],
                |row| row.get(0),
            )
            .map_err(|e| format!("無法讀取備份檔: {}", e))?;
        if found == 0 {
            return Err("這個檔案不是創世紀元的備份".to_string());
        }
    }

    let version = migrations::get_current_version(&conn).map_err(|e| e.to_string())?;
    if version > migrations::DB_VERSION {
        return Err("這份備份來自較新版本的創世紀元，請先更新程式再還原".to_string());
    }
    migrations::run_migrations(&conn)
        .map_err(|e| format!("無法把這份舊備份升級到目前的格式: {}", e))?;

    Ok(conn)
}

/// 做破壞性操作之前留一份退路，只保留最近幾份
pub fn create_safety_copy(
    db_path: &Path,
    dir: &Path,
    reason: &str,
    timestamp: &str,
) -> Result<PathBuf, String> {
    let dest = dir.join(format!("{}{}-{}.db", SAFETY_PREFIX, reason, timestamp));
    backup_db_file(db_path, &dest)
        .map_err(|e| format!("無法先備份目前的資料，為了安全沒有繼續: {}", e))?;
    prune_backups(dir, &format!("{}{}-", SAFETY_PREFIX, reason), SAFETY_KEEP)?;
    Ok(dest)
}

fn is_same_file(a: &Path, b: &Path) -> bool {
    matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

/// SQLite 的 WAL 附屬檔命名是主檔完整檔名後綴 -wal / -shm，
/// 不是替換副檔名——`with_extension` 會把 `foo.db` 變成 `foo-wal` 而不是 `foo.db-wal`。
pub(crate) fn sidecar_path(db_path: &Path, suffix: &str) -> PathBuf {
    let mut name = db_path.as_os_str().to_os_string();
    name.push(suffix);
    PathBuf::from(name)
}

fn remove_wal_sidecars(db_path: &Path) -> Result<(), String> {
    for suffix in ["-wal", "-shm"] {
        let sidecar = sidecar_path(db_path, suffix);
        if sidecar.exists() {
            fs::remove_file(&sidecar)
                .map_err(|e| format!("無法清除 {}: {}", sidecar.display(), e))?;
        }
    }
    Ok(())
}

/// 預設備份目錄：資料庫檔案旁邊的 backups/
pub fn backup_dir_for_db(db_path: &Path) -> PathBuf {
    db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("backups")
}

/// 在指定目錄產生一份備份，並依保留上限刪掉最舊的幾份
///
/// timestamp 由呼叫端傳入而不是在函式內取當前時間，測試才能穩定地
/// 排出多份備份驗證 rotation。
pub fn create_backup_in_dir(
    source_db: &Path,
    dir: &Path,
    timestamp: &str,
    max_files: Option<usize>,
) -> Result<PathBuf, String> {
    let dest = dir.join(format!("{}{}.db", AUTO_BACKUP_PREFIX, timestamp));
    backup_db_file(source_db, &dest)?;

    // 0 視為不限制。若照字面刪到只剩 0 份，會把剛建好的那份也刪掉。
    if let Some(max) = max_files.filter(|max| *max > 0) {
        prune_backups(dir, AUTO_BACKUP_PREFIX, max)?;
    }

    Ok(dest)
}

/// 只保留最新的幾份
///
/// 檔名時間戳是零填補的固定格式，字典序即時間序，不必讀 mtime——
/// 同一秒內建立的檔案 mtime 會相同，排不出先後。
fn prune_backups(dir: &Path, prefix: &str, keep: usize) -> Result<(), String> {
    let mut backups: Vec<PathBuf> = fs::read_dir(dir)
        .map_err(|e| format!("無法讀取備份目錄: {}", e))?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| {
            path.is_file()
                && path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with(prefix) && name.ends_with(".db"))
        })
        .collect();
    backups.sort();

    let excess = backups.len().saturating_sub(keep);
    for path in backups.into_iter().take(excess) {
        fs::remove_file(&path)
            .map_err(|e| format!("無法刪除舊備份 {}: {}", path.display(), e))?;
    }
    Ok(())
}

#[cfg(test)]
mod backup_tests {
    use super::*;
    use rusqlite::Connection;

    /// 建一顆 WAL 模式的測試資料庫：先寫一筆並 checkpoint 進主檔，
    /// 之後關掉 autocheckpoint 再寫，讓新資料留在 -wal 裡。
    ///
    /// 回傳的連線必須保持開啟——一旦關閉，SQLite 會自動把 WAL 併回主檔，
    /// 就再也重現不出「app 執行中備份」的真實狀態。
    fn open_db_with_uncheckpointed_rows(db_path: &Path, wal_rows: usize) -> Connection {
        let conn = Connection::open(db_path).expect("開啟測試資料庫失敗");
        conn.pragma_update(None, "journal_mode", &"WAL")
            .expect("啟用 WAL 模式失敗");
        conn.execute(
            "CREATE TABLE chapters (id INTEGER PRIMARY KEY, content TEXT NOT NULL)",
            [],
        )
        .expect("建立測試表失敗");
        conn.execute("INSERT INTO chapters (content) VALUES ('已存檔的第一章')", [])
            .expect("寫入已存檔資料失敗");

        // 把上面那筆推進主檔，模擬 app 已經跑過一段時間
        conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
            .expect("checkpoint 失敗");

        // 之後的寫入全部留在 WAL，不進主檔
        conn.pragma_update(None, "wal_autocheckpoint", &0i64)
            .expect("關閉 autocheckpoint 失敗");
        for i in 0..wal_rows {
            conn.execute(
                "INSERT INTO chapters (content) VALUES (?1)",
                [format!("尚未 checkpoint 的第 {} 章", i + 1)],
            )
            .expect("寫入 WAL 資料失敗");
        }

        conn
    }

    fn count_chapters(db_path: &Path) -> i64 {
        let conn = Connection::open(db_path).expect("開啟資料庫失敗");
        conn.query_row("SELECT COUNT(*) FROM chapters", [], |row| row.get(0))
            .expect("查詢章節數失敗")
    }

    #[test]
    fn backing_up_does_not_replace_a_file_that_is_not_a_backup() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source.db");
        let _conn = open_db_with_uncheckpointed_rows(&source, 0);
        let letter = dir.path().join("letter.txt");
        fs::write(&letter, "重要的信，內容比十六個位元組還長").unwrap();

        assert!(backup_db_file(&source, &letter).unwrap_err().contains("換一個檔名"));
        assert_eq!(fs::read_to_string(&letter).unwrap(), "重要的信，內容比十六個位元組還長");

        let backup = dir.path().join("old.db");
        fs::write(&backup, "").unwrap();
        backup_db_file(&source, &backup).unwrap();
        backup_db_file(&source, &backup).unwrap();
        assert_eq!(count_chapters(&backup), 1);
    }

    /// 這是整個備份功能的核心保證：app 執行中未 checkpoint 的內容也要進備份。
    /// 單純複製主檔會漏掉 -wal 裡的資料，備份看起來成功卻少了最近的章節。
    #[test]
    fn backup_includes_uncheckpointed_wal_data() {
        let dir = tempfile::tempdir().expect("建立暫存目錄失敗");
        let source = dir.path().join("source.db");
        let dest = dir.path().join("backup.db");

        let conn = open_db_with_uncheckpointed_rows(&source, 3);
        assert_eq!(count_chapters(&source), 4, "來源資料庫應該有 4 筆（連線仍開著）");

        backup_db_file(&source, &dest).expect("備份失敗");

        assert_eq!(
            count_chapters(&dest),
            4,
            "備份漏掉了 WAL 裡尚未 checkpoint 的章節"
        );

        drop(conn);
    }

    /// 備份檔要能獨立開啟並通過完整性檢查，不能依賴來源的 -wal / -shm 陪在旁邊
    #[test]
    fn backup_file_passes_integrity_check() {
        let dir = tempfile::tempdir().expect("建立暫存目錄失敗");
        let source = dir.path().join("source.db");
        let dest = dir.path().join("backup.db");

        let conn = open_db_with_uncheckpointed_rows(&source, 2);
        backup_db_file(&source, &dest).expect("備份失敗");
        drop(conn);

        let backup_conn = Connection::open(&dest).expect("開啟備份檔失敗");
        let result: String = backup_conn
            .query_row("PRAGMA integrity_check", [], |row| row.get(0))
            .expect("完整性檢查失敗");
        assert_eq!(result, "ok", "備份檔未通過完整性檢查");
    }

    #[test]
    fn backup_creates_missing_destination_directory() {
        let dir = tempfile::tempdir().expect("建立暫存目錄失敗");
        let source = dir.path().join("source.db");
        let dest = dir.path().join("nested").join("deeper").join("backup.db");

        let conn = open_db_with_uncheckpointed_rows(&source, 1);
        backup_db_file(&source, &dest).expect("備份失敗");
        drop(conn);

        assert!(dest.exists(), "備份未建立缺少的目標目錄");
    }

    #[test]
    fn creates_backup_under_given_directory_with_timestamped_name() {
        let dir = tempfile::tempdir().expect("建立暫存目錄失敗");
        let source = dir.path().join("source.db");
        let backup_dir = dir.path().join("backups");

        let conn = open_db_with_uncheckpointed_rows(&source, 2);
        let path = create_backup_in_dir(&source, &backup_dir, "20260807-143022", None)
            .expect("備份失敗");
        drop(conn);

        assert_eq!(
            path.file_name().unwrap().to_str().unwrap(),
            "genesis-chronicle-backup-20260807-143022.db"
        );
        assert_eq!(count_chapters(&path), 3, "備份內容不完整");
    }

    #[test]
    fn prunes_oldest_backups_beyond_limit() {
        let dir = tempfile::tempdir().expect("建立暫存目錄失敗");
        let source = dir.path().join("source.db");
        let backup_dir = dir.path().join("backups");

        let conn = open_db_with_uncheckpointed_rows(&source, 1);
        // 時間戳字典序即時間序，最舊的是 01
        for stamp in ["20260807-000001", "20260807-000002", "20260807-000003"] {
            create_backup_in_dir(&source, &backup_dir, stamp, Some(2)).expect("備份失敗");
        }
        drop(conn);

        let mut remaining: Vec<String> = fs::read_dir(&backup_dir)
            .expect("讀取備份目錄失敗")
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        remaining.sort();

        assert_eq!(
            remaining,
            vec![
                "genesis-chronicle-backup-20260807-000002.db",
                "genesis-chronicle-backup-20260807-000003.db",
            ],
            "應該只留下最新的兩份"
        );
    }

    #[test]
    fn keeps_all_backups_when_under_limit() {
        let dir = tempfile::tempdir().expect("建立暫存目錄失敗");
        let source = dir.path().join("source.db");
        let backup_dir = dir.path().join("backups");

        let conn = open_db_with_uncheckpointed_rows(&source, 1);
        for stamp in ["20260807-000001", "20260807-000002"] {
            create_backup_in_dir(&source, &backup_dir, stamp, Some(5)).expect("備份失敗");
        }
        drop(conn);

        let count = fs::read_dir(&backup_dir).expect("讀取備份目錄失敗").count();
        assert_eq!(count, 2, "未達上限不應該刪任何一份");
    }

    /// 使用者可能把備份目錄指到自己的資料夾，rotation 只能碰自己產生的檔案
    #[test]
    fn prune_leaves_unrelated_files_alone() {
        let dir = tempfile::tempdir().expect("建立暫存目錄失敗");
        let source = dir.path().join("source.db");
        let backup_dir = dir.path().join("backups");
        fs::create_dir_all(&backup_dir).expect("建立備份目錄失敗");

        let bystander = backup_dir.join("我的手稿.db");
        fs::write(&bystander, b"not a backup").expect("寫入無關檔案失敗");

        let conn = open_db_with_uncheckpointed_rows(&source, 1);
        for stamp in ["20260807-000001", "20260807-000002"] {
            create_backup_in_dir(&source, &backup_dir, stamp, Some(1)).expect("備份失敗");
        }
        drop(conn);

        assert!(bystander.exists(), "rotation 刪掉了不屬於自己的檔案");
        assert!(
            backup_dir
                .join("genesis-chronicle-backup-20260807-000002.db")
                .exists(),
            "最新的備份應該保留"
        );
    }

    #[test]
    fn default_backup_dir_sits_next_to_the_database() {
        let db = Path::new("/tmp/genesis/genesis-chronicle-dev.db");
        assert_eq!(
            backup_dir_for_db(db),
            PathBuf::from("/tmp/genesis/backups"),
            "備份目錄應該跟著資料庫走"
        );
    }

    #[test]
    fn backup_rejects_missing_source() {
        let dir = tempfile::tempdir().expect("建立暫存目錄失敗");
        let source = dir.path().join("不存在.db");
        let dest = dir.path().join("backup.db");

        let err = backup_db_file(&source, &dest).expect_err("來源不存在時應該回錯誤");
        assert!(err.contains("不存在"), "錯誤訊息未指出來源缺失: {}", err);
        assert!(!dest.exists(), "來源不存在時不應產生備份檔");
    }

    /// 使用者在存檔對話框選到目前的資料庫檔。以前會回報「備份成功」，實際上沒有任何備份。
    #[test]
    fn backing_up_onto_the_live_database_never_deletes_it() {
        let dir = tempfile::tempdir().unwrap();
        let live = dir.path().join("live.db");
        let conn = open_db_with_uncheckpointed_rows(&live, 2);

        assert!(backup_db_file(&live, &live).is_err());

        assert!(live.exists(), "使用中的資料庫被刪掉了");
        drop(conn);
        assert_eq!(count_chapters(&live), 3);
    }

    /// 覆寫舊備份失敗時，舊備份必須還在——那可能是使用者唯一的退路。
    #[test]
    fn failed_backup_keeps_the_previous_backup() {
        let dir = tempfile::tempdir().unwrap();
        let good_source = dir.path().join("good.db");
        let backup = dir.path().join("backup.db");
        drop(open_db_with_uncheckpointed_rows(&good_source, 2));
        backup_db_file(&good_source, &backup).unwrap();

        let broken = dir.path().join("broken.db");
        fs::write(&broken, vec![0x41u8; 8192]).unwrap();
        assert!(backup_db_file(&broken, &backup).is_err(), "壞掉的來源不該回報成功");

        assert_eq!(count_chapters(&backup), 3, "上一份好的備份不見了");
        let leftovers: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok().map(|e| e.file_name().to_string_lossy().to_string()))
            .filter(|n| n.contains("partial"))
            .collect();
        assert!(leftovers.is_empty(), "留下半成品: {:?}", leftovers);
    }

    // ---------- 還原 ----------

    fn open_app_db(path: &Path, chapters: &[&str]) -> Connection {
        let conn = Connection::open(path).unwrap();
        conn.pragma_update(None, "journal_mode", "WAL").unwrap();
        conn.pragma_update(None, "foreign_keys", true).unwrap();
        migrations::run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name) VALUES ('p1', '測試作品')", []).unwrap();
        for (i, content) in chapters.iter().enumerate() {
            conn.execute(
                "INSERT INTO chapters (id, project_id, title, content, order_index)
                 VALUES (?1, 'p1', ?2, ?3, ?4)",
                rusqlite::params![format!("c{}", i), format!("第 {} 章", i + 1), content, i as i64],
            )
            .unwrap();
        }
        conn
    }

    fn contents(conn: &Connection) -> Vec<String> {
        conn.prepare("SELECT content FROM chapters ORDER BY order_index")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    struct Restore {
        dir: tempfile::TempDir,
        live: Connection,
    }

    impl Restore {
        fn new(chapters: &[&str]) -> Self {
            let dir = tempfile::tempdir().unwrap();
            let live = open_app_db(&dir.path().join("live.db"), chapters);
            Self { dir, live }
        }
        fn path(&self, name: &str) -> PathBuf {
            self.dir.path().join(name)
        }
        fn run(&mut self, source: &Path) -> Result<PathBuf, String> {
            let (live_path, safety) = (self.path("live.db"), self.path("backups"));
            restore_into(&mut self.live, &live_path, source, &safety, "20261230-120000")
        }
    }

    /// 完整循環：備份 → 繼續寫壞 → 還原。還原後「同一條連線」和「另一條連線」都要看到舊內容，
    /// 因為 app 執行中不只一條連線。
    #[test]
    fn restore_brings_back_backup_and_keeps_what_was_there() {
        let mut t = Restore::new(&["原稿一", "原稿二"]);
        let backup = t.path("backup.db");
        backup_db_file(&t.path("live.db"), &backup).unwrap();
        t.live.execute("DELETE FROM chapters WHERE id = 'c1'", []).unwrap();
        t.live.execute("UPDATE chapters SET content = '改壞了'", []).unwrap();
        let other = Connection::open(t.path("live.db")).unwrap();
        assert_eq!(contents(&other), ["改壞了"]);

        let safety = t.run(&backup).unwrap();

        assert_eq!(contents(&t.live), ["原稿一", "原稿二"]);
        assert_eq!(contents(&other), ["原稿一", "原稿二"]);
        assert_eq!(
            contents(&Connection::open(safety).unwrap()),
            ["改壞了"],
            "還原前的內容必須留有副本，選錯備份才救得回來"
        );
        t.live.execute("UPDATE chapters SET content = '還原後繼續寫'", []).unwrap();
    }

    /// 選錯檔案是最常見的還原失誤。以前任何檔案都會直接蓋掉資料庫。
    #[test]
    fn restore_refuses_anything_that_is_not_a_usable_backup() {
        let mut t = Restore::new(&["原稿"]);

        let photo = t.path("photo.db");
        fs::write(&photo, b"this is not a database").unwrap();
        let empty = t.path("empty.db");
        fs::write(&empty, b"").unwrap();
        let other_app = t.path("other.db");
        Connection::open(&other_app).unwrap().execute("CREATE TABLE notes (id)", []).unwrap();
        let newer = t.path("newer.db");
        open_app_db(&newer, &["未來"])
            .execute("INSERT INTO db_version (version) VALUES (9999)", [])
            .unwrap();
        let live_itself = t.path("live.db");
        let missing = t.path("missing.db");

        for (source, expected) in [
            (&photo, "不是資料庫"),
            (&empty, "不是創世紀元的備份"),
            (&other_app, "不是創世紀元的備份"),
            (&newer, "較新版本"),
            (&live_itself, "正在使用"),
            (&missing, "不存在"),
        ] {
            let err = t.run(source).unwrap_err();
            assert!(err.contains(expected), "{:?} 的錯誤訊息是: {}", source, err);
            assert_eq!(contents(&t.live), ["原稿"], "{:?} 動到了原本的資料", source);
        }
        assert!(!t.path("backups").exists(), "沒有真的要還原，就不該產生安全副本");
    }

    /// 主檔開頭完好、後半損壞的備份，光看檔頭看不出來
    #[test]
    fn restore_refuses_a_truncated_backup() {
        let mut t = Restore::new(&["原稿"]);
        let backup = t.path("backup.db");
        backup_db_file(&t.path("live.db"), &backup).unwrap();
        let bytes = fs::read(&backup).unwrap();
        fs::write(&backup, &bytes[..bytes.len() / 2]).unwrap();

        assert!(t.run(&backup).is_err());
        assert_eq!(contents(&t.live), ["原稿"]);
    }

    #[test]
    fn only_a_wal_with_the_same_page_size_belongs_to_the_database() {
        let dir = tempfile::tempdir().unwrap();
        let belongs = |wal_page: u32, page: u16| {
            let (wal, database) = (dir.path().join("a-wal"), dir.path().join("a"));
            fs::write(&wal, [&[0; 8][..], &wal_page.to_be_bytes()[..], &[0; 20][..]].concat()).unwrap();
            fs::write(&database, [&[0; 16][..], &page.to_be_bytes()[..], &[0; 80][..]].concat()).unwrap();
            wal_belongs_to(&wal, &database)
        };
        assert!(belongs(4096, 4096) && belongs(65536, 1));
        assert!(!belongs(8192, 4096) && !belongs(1, 1) && !belongs(4096, 1));

        let (empty, database) = (dir.path().join("empty"), dir.path().join("a"));
        fs::write(&empty, "").unwrap();
        assert!(wal_belongs_to(&empty, &database), "空的 -wal 不影響還原");
        assert!(!wal_belongs_to(&dir.path().join("a-wal"), &empty));
    }

    /// 直接複製資料夾得到的備份，最新章節可能還在 -wal 裡
    #[test]
    fn restore_reads_wal_next_to_the_backup_without_touching_it() {
        let mut t = Restore::new(&["目前的內容"]);
        let raw_dir = t.path("raw");
        fs::create_dir(&raw_dir).unwrap();
        let origin = open_app_db(&t.path("origin.db"), &["一"]);
        origin.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())).unwrap();
        origin.pragma_update(None, "wal_autocheckpoint", 0).unwrap();
        origin.execute("UPDATE chapters SET content = '只在 WAL 裡'", []).unwrap();
        for suffix in ["", "-wal"] {
            fs::copy(
                sidecar_path(&t.path("origin.db"), suffix),
                sidecar_path(&raw_dir.join("copy.db"), suffix),
            )
            .unwrap();
        }
        let before = fs::read(raw_dir.join("copy.db-wal")).unwrap();

        t.run(&raw_dir.join("copy.db")).unwrap();

        assert_eq!(contents(&t.live), ["只在 WAL 裡"]);
        assert_eq!(fs::read(raw_dir.join("copy.db-wal")).unwrap(), before);
        assert_eq!(fs::read_dir(&raw_dir).unwrap().count(), 2, "在使用者的備份旁邊留下了檔案");

        let mut foreign = before;
        foreign[8..12].copy_from_slice(&8192u32.to_be_bytes());
        fs::write(raw_dir.join("copy.db-wal"), foreign).unwrap();
        let expected = contents(&t.live);
        assert!(t.run(&raw_dir.join("copy.db")).is_err());
        assert_eq!(contents(&t.live), expected);
    }

    /// 別的連線正握著寫入鎖時要在時限內回報，不能停在「還原中」，也不能動到資料
    #[test]
    fn restore_gives_up_when_database_stays_locked() {
        let mut t = Restore::new(&["原稿"]);
        let backup = t.path("backup.db");
        backup_db_file(&t.path("live.db"), &backup).unwrap();
        let blocker = Connection::open(t.path("live.db")).unwrap();
        blocker.execute_batch("BEGIN IMMEDIATE").unwrap();

        let started = Instant::now();
        assert!(t.run(&backup).is_err());
        assert!(started.elapsed() < LOCK_TIMEOUT * 3);
        blocker.execute_batch("ROLLBACK").unwrap();
        assert_eq!(contents(&t.live), ["原稿"]);
    }

    /// 別的程式只是短暫占用時，等它放開就好，不該直接報錯
    #[test]
    fn copy_waits_for_a_short_lock() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("busy.db");
        let blocker = Connection::open(&path).unwrap();
        blocker.execute_batch("CREATE TABLE t(x); INSERT INTO t VALUES (7); BEGIN EXCLUSIVE").unwrap();
        let source = Connection::open(&path).unwrap();
        source.busy_timeout(Duration::ZERO).unwrap();
        let release = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            blocker.execute_batch("ROLLBACK").unwrap();
        });

        let mut dest = Connection::open_in_memory().unwrap();
        copy_database(&source, &mut dest, 100).unwrap();
        release.join().unwrap();
        assert_eq!(dest.query_row("SELECT x FROM t", [], |r| r.get::<_, i64>(0)).unwrap(), 7);
    }

    /// 大資料庫要分很多次才複製完。把「還沒完」當成「被占用」，稿子一多就備份不了
    #[test]
    fn copying_in_many_steps_is_not_mistaken_for_a_lock() {
        let source = Connection::open_in_memory().unwrap();
        source.execute_batch("CREATE TABLE t(x)").unwrap();
        let text = "稿".repeat(1_000_000);
        source.execute("INSERT INTO t VALUES (?1)", [&text]).unwrap();
        let pages: u128 = source.query_row("PRAGMA page_count", [], |r| r.get::<_, i64>(0)).unwrap() as u128;
        assert!(pages * 50 > LOCK_TIMEOUT.as_millis(), "資料太小，測不出差別: {} 頁", pages);

        let mut dest = Connection::open_in_memory().unwrap();
        copy_database(&source, &mut dest, 1).unwrap();
        assert_eq!(dest.query_row("SELECT x FROM t", [], |r| r.get::<_, String>(0)).unwrap(), text);
    }

    /// 蓋掉舊備份時，旁邊殘留的 -wal 會被 SQLite 套到新備份上，內容就錯了
    #[test]
    fn replacing_a_backup_clears_its_leftover_wal() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source.db");
        let dest = dir.path().join("backup.db");
        drop(open_db_with_uncheckpointed_rows(&source, 1));
        for suffix in ["-wal", "-shm"] {
            fs::write(sidecar_path(&dest, suffix), "殘留").unwrap();
        }

        backup_db_file(&source, &dest).unwrap();

        for suffix in ["-wal", "-shm"] {
            assert!(!sidecar_path(&dest, suffix).exists(), "{} 還在", suffix);
        }
    }

    #[test]
    fn zero_limit_means_unlimited() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source.db");
        drop(open_db_with_uncheckpointed_rows(&source, 1));

        let backup = create_backup_in_dir(&source, dir.path(), "20260101-000000", Some(0)).unwrap();

        assert!(backup.is_file(), "剛建好的備份不能被自己的輪替刪掉");
    }

    #[test]
    fn safety_copies_are_limited_and_survive_daily_rotation() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source.db");
        let backups = dir.path().join("backups");
        drop(open_db_with_uncheckpointed_rows(&source, 1));

        for i in 0..SAFETY_KEEP + 2 {
            create_safety_copy(&source, &backups, "restore", &format!("2026010{}-000000", i)).unwrap();
        }
        create_backup_in_dir(&source, &backups, "20260201-000000", Some(1)).unwrap();
        create_backup_in_dir(&source, &backups, "20260202-000000", Some(1)).unwrap();

        let mut names: Vec<String> = fs::read_dir(&backups)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        names.sort();
        assert_eq!(names.len(), SAFETY_KEEP + 1, "{:?}", names);
        assert_eq!(names[0], "before-restore-20260102-000000.db", "應該刪最舊的");
    }
}
