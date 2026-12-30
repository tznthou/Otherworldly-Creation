//! 插畫的刪除、垃圾桶與還原。
//!
//! 檔案與資料庫必須一起成功或一起維持原狀：先搬檔，資料庫更新失敗就把檔案搬回去。

use std::path::PathBuf;

use rusqlite::{params, Connection};
use serde_json::{json, Value};

use super::image_record::{find_image_record, ImageTable};
use crate::database::connection::create_connection;
use crate::utils::path_utils::{image_path_in, move_file_safe};
use crate::utils::app_paths;

struct ImageDirs {
    images: PathBuf,
    trash: PathBuf,
}

impl ImageDirs {
    fn current() -> Result<Self, String> {
        Ok(Self {
            images: app_paths::images_dir().map_err(|e| e.to_string())?,
            trash: app_paths::trash_dir().map_err(|e| e.to_string())?,
        })
    }
}

fn path_in(dir: &std::path::Path, name: &str) -> Result<PathBuf, String> {
    image_path_in(dir, name).map_err(|e| e.to_string())
}

/// 移到垃圾桶
fn move_to_trash(
    conn: &Connection,
    dirs: &ImageDirs,
    image_id: &str,
    reason: Option<&str>,
) -> Result<(), String> {
    let record = find_image_record(conn, image_id)?;
    if record.in_trash {
        return Ok(());
    }

    let moved = match &record.file {
        Some(name) => {
            let from = path_in(&dirs.images, name)?;
            let to = path_in(&dirs.trash, name)?;
            // 檔案早就不在的記錄也要能刪，否則使用者永遠清不掉破圖
            if from.is_file() {
                move_file_safe(&from, &to).map_err(|e| e.to_string())?;
                Some((from, to))
            } else {
                None
            }
        }
        None => None,
    };

    let updated = conn.execute(
        &format!(
            "UPDATE {} SET deleted_at = CURRENT_TIMESTAMP, deleted_reason = ?2,
             deleted_file_path = ?3, is_permanently_deleted = 0 WHERE id = ?1",
            record.table.name()
        ),
        params![image_id, reason, moved.as_ref().map(|(_, to)| to.to_string_lossy())],
    );
    if let Err(e) = updated {
        if let Some((from, to)) = moved {
            move_file_safe(&to, &from)
                .map_err(|undo| format!("刪除失敗，檔案留在 {}: {}", to.display(), undo))?;
        }
        return Err(format!("更新刪除狀態失敗: {}", e));
    }
    Ok(())
}

/// 永久刪除，圖片目錄與垃圾桶裡的檔案都清掉
fn delete_forever(
    conn: &Connection,
    dirs: &ImageDirs,
    image_id: &str,
    keep_record: bool,
    reason: Option<&str>,
) -> Result<(), String> {
    let record = find_image_record(conn, image_id)?;

    let in_images = record.file.as_deref().map(|f| path_in(&dirs.images, f)).transpose()?;
    let in_trash = record
        .trash_file
        .as_deref()
        .or(record.file.as_deref().filter(|_| record.in_trash))
        .map(|f| path_in(&dirs.trash, f))
        .transpose()?;
    for path in [in_images, in_trash].into_iter().flatten() {
        if path.is_file() {
            std::fs::remove_file(&path).map_err(|e| format!("刪除檔案失敗: {}", e))?;
        }
    }

    let table = record.table.name();
    let result = if keep_record {
        conn.execute(
            &format!(
                "UPDATE {} SET deleted_at = CURRENT_TIMESTAMP, deleted_reason = ?2,
                 is_permanently_deleted = 1, {} = NULL, deleted_file_path = NULL WHERE id = ?1",
                table,
                record.table.file_column()
            ),
            params![image_id, reason],
        )
    } else {
        conn.execute(&format!("DELETE FROM {} WHERE id = ?1", table), params![image_id])
    };
    result.map_err(|e| format!("更新刪除狀態失敗: {}", e))?;
    Ok(())
}

/// 從垃圾桶還原
fn restore_from_trash(conn: &Connection, dirs: &ImageDirs, image_id: &str) -> Result<(), String> {
    let record = find_image_record(conn, image_id)?;
    if !record.in_trash {
        return Err("這張圖片不在垃圾桶裡".to_string());
    }

    let mut moved = None;
    if let Some(name) = &record.file {
        let home = path_in(&dirs.images, name)?;
        let trashed = path_in(&dirs.trash, record.trash_file.as_deref().unwrap_or(name))?;
        if trashed.is_file() {
            move_file_safe(&trashed, &home).map_err(|e| e.to_string())?;
            moved = Some((trashed, home));
        } else if !home.is_file() {
            // 舊版刪除時沒有真的搬檔，檔案還在原位的可以直接還原；兩邊都沒有才是真的不見了
            return Err("圖片檔案已經不存在，無法還原".to_string());
        }
    }

    let updated = conn.execute(
        &format!(
            "UPDATE {} SET deleted_at = NULL, deleted_reason = NULL, deleted_file_path = NULL,
             is_permanently_deleted = 0 WHERE id = ?1",
            record.table.name()
        ),
        params![image_id],
    );
    if let Err(e) = updated {
        if let Some((trashed, home)) = moved {
            move_file_safe(&home, &trashed)
                .map_err(|undo| format!("還原失敗，檔案留在 {}: {}", home.display(), undo))?;
        }
        return Err(format!("更新還原狀態失敗: {}", e));
    }
    Ok(())
}

/// 逐張執行並如實回報。一張失敗不影響其他張，但不能把失敗說成成功。
fn run_batch(
    image_ids: &[String],
    verb: &str,
    mut action: impl FnMut(&str) -> Result<(), String>,
) -> Value {
    let mut done = Vec::new();
    let mut failed = Vec::new();
    let mut errors = Vec::new();
    for id in image_ids {
        match action(id) {
            Ok(()) => done.push(id.clone()),
            Err(e) => {
                log::error!("[ImageDeletion] {} {:?} 失敗: {}", verb, id, e);
                errors.push(e);
                failed.push(id.clone());
            }
        }
    }

    let message = match (done.len(), failed.len()) {
        (n, 0) => format!("已{} {} 張圖片", verb, n),
        (0, f) => format!("{} 張圖片都無法{}: {}", f, verb, errors[0]),
        (n, f) => format!("已{} {} 張圖片，{} 張失敗: {}", verb, n, f, errors[0]),
    };
    json!({
        "success": !done.is_empty(),
        "deletedCount": done.len(),
        "failedCount": failed.len(),
        "totalRequested": image_ids.len(),
        "deletedImageIds": done,
        "failedImageIds": failed,
        "errors": errors,
        "message": message,
    })
}

#[tauri::command]
#[allow(non_snake_case)]
pub async fn delete_illustrations(
    imageIds: Vec<String>,
    deleteType: String,
    preserveMetadata: Option<bool>,
    reason: Option<String>,
) -> Result<Value, String> {
    let conn = create_connection().map_err(|e| format!("資料庫連接失敗: {}", e))?;
    let dirs = ImageDirs::current()?;
    let reason = reason.as_deref();
    match deleteType.as_str() {
        "soft" => Ok(run_batch(&imageIds, "移至垃圾桶", |id| {
            move_to_trash(&conn, &dirs, id, reason)
        })),
        "permanent" => {
            let keep_record = preserveMetadata.unwrap_or(true);
            Ok(run_batch(&imageIds, "永久刪除", |id| {
                delete_forever(&conn, &dirs, id, keep_record, reason)
            }))
        }
        // 打錯字不能落到永久刪除
        other => Err(format!("不支援的刪除方式: {:?}", other)),
    }
}

#[tauri::command]
#[allow(non_snake_case)]
pub async fn restore_illustrations(imageIds: Vec<String>) -> Result<Value, String> {
    let conn = create_connection().map_err(|e| format!("資料庫連接失敗: {}", e))?;
    let dirs = ImageDirs::current()?;
    Ok(run_batch(&imageIds, "還原", |id| restore_from_trash(&conn, &dirs, id)))
}

fn list_trash(conn: &Connection, dirs: &ImageDirs, project_id: &str) -> Result<Vec<Value>, String> {
    let mut items: Vec<(String, Value)> = Vec::new();
    for table in ImageTable::ALL {
        let sql = format!(
            "SELECT id, COALESCE(display_name, {prompt}), {file}, deleted_file_path, deleted_at, deleted_reason
             FROM {table}
             WHERE project_id = ?1 AND deleted_at IS NOT NULL AND COALESCE(is_permanently_deleted, 0) = 0",
            prompt = table.prompt_column(),
            file = table.file_column(),
            table = table.name(),
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| format!("查詢垃圾桶失敗: {}", e))?;
        let rows = stmt
            .query_map([project_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, Option<String>>(5)?,
                ))
            })
            .map_err(|e| format!("查詢垃圾桶失敗: {}", e))?;
        for row in rows {
            let (id, name, file, trash_file, deleted_at, reason) =
                row.map_err(|e| format!("讀取垃圾桶記錄失敗: {}", e))?;
            let candidates = [
                trash_file.as_deref().or(file.as_deref()).map(|f| path_in(&dirs.trash, f)),
                file.as_deref().map(|f| path_in(&dirs.images, f)),
            ];
            let current = candidates.into_iter().flatten().flatten().find(|p| p.is_file());
            items.push((
                deleted_at.clone(),
                json!({
                    "id": id,
                    "name": name,
                    "file_path": current.as_ref().map(|p| p.to_string_lossy()),
                    // 資料庫存的是 UTC，標明時區前端才不會當成本地時間
                    "deleted_at": format!("{}Z", deleted_at.replacen(' ', "T", 1)),
                    "deleted_reason": reason,
                    "can_restore": current.is_some(),
                }),
            ));
        }
    }
    items.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(items.into_iter().map(|(_, v)| v).collect())
}

#[tauri::command]
pub async fn get_deleted_illustrations(project_id: String) -> Result<Value, String> {
    let conn = create_connection().map_err(|e| format!("資料庫連接失敗: {}", e))?;
    list_trash(&conn, &ImageDirs::current()?, &project_id).map(Value::from)
}

#[cfg(test)]
mod tests {
    use super::super::image_record::test_support::*;
    use super::*;

    struct Fixture {
        conn: Connection,
        dirs: ImageDirs,
        _root: tempfile::TempDir,
    }

    fn fixture() -> Fixture {
        let root = tempfile::tempdir().unwrap();
        let dirs = ImageDirs { images: root.path().join("images"), trash: root.path().join("trash") };
        std::fs::create_dir_all(&dirs.images).unwrap();
        std::fs::create_dir_all(&dirs.trash).unwrap();
        Fixture { conn: test_db(), dirs, _root: root }
    }

    impl Fixture {
        fn add(&self, table: ImageTable, id: &str) -> PathBuf {
            let name = format!("{}.jpg", id);
            let path = self.dirs.images.join(&name);
            std::fs::write(&path, id.as_bytes()).unwrap();
            insert_image(&self.conn, table, id, "p1", Some(&name));
            path
        }
        fn trash_ids(&self) -> Vec<String> {
            list_trash(&self.conn, &self.dirs, "p1")
                .unwrap()
                .iter()
                .map(|v| v["id"].as_str().unwrap().to_string())
                .collect()
        }
        fn break_updates(&self) {
            self.conn.execute_batch("PRAGMA query_only = ON").unwrap();
        }
    }

    /// 兩張表都要能走完「刪除 → 出現在垃圾桶 → 還原」，檔案內容不變
    #[test]
    fn trash_and_restore_round_trip() {
        for table in ImageTable::ALL {
            let f = fixture();
            let path = f.add(table, "img");

            move_to_trash(&f.conn, &f.dirs, "img", Some("重複")).unwrap();
            assert!(!path.exists(), "{:?}: 檔案沒有離開圖片目錄", table);
            assert_eq!(std::fs::read(f.dirs.trash.join("img.jpg")).unwrap(), b"img");
            assert_eq!(f.trash_ids(), ["img"]);
            let deleted_at = list_trash(&f.conn, &f.dirs, "p1").unwrap()[0]["deleted_at"].clone();
            let deleted_at = chrono::DateTime::parse_from_rfc3339(deleted_at.as_str().unwrap()).unwrap();
            assert!((chrono::Utc::now() - deleted_at.to_utc()).num_seconds().abs() < 60);

            restore_from_trash(&f.conn, &f.dirs, "img").unwrap();
            assert_eq!(std::fs::read(&path).unwrap(), b"img");
            assert!(!f.dirs.trash.join("img.jpg").exists());
            assert!(f.trash_ids().is_empty());
            assert!(!find_image_record(&f.conn, "img").unwrap().in_trash);
        }
    }

    #[test]
    fn permanent_delete_removes_file_wherever_it_is() {
        for table in ImageTable::ALL {
            for trashed_first in [false, true] {
                for keep_record in [false, true] {
                    let f = fixture();
                    let path = f.add(table, "img");
                    if trashed_first {
                        move_to_trash(&f.conn, &f.dirs, "img", None).unwrap();
                    }

                    delete_forever(&f.conn, &f.dirs, "img", keep_record, None).unwrap();

                    assert!(!path.exists());
                    assert!(!f.dirs.trash.join("img.jpg").exists());
                    assert!(find_image_record(&f.conn, "img").is_err());
                    assert!(f.trash_ids().is_empty());
                    let rows: i64 = f
                        .conn
                        .query_row(&format!("SELECT COUNT(*) FROM {}", table.name()), [], |r| r.get(0))
                        .unwrap();
                    assert_eq!(rows, keep_record as i64);
                }
            }
        }
    }

    /// 以前一次刪多張時，同一毫秒內的工作會互相覆蓋，只有最後一張真的被刪
    #[test]
    fn deleting_many_at_once_handles_every_image() {
        let f = fixture();
        let ids: Vec<String> = (0..50).map(|i| format!("img{}", i)).collect();
        for (i, id) in ids.iter().enumerate() {
            f.add(ImageTable::ALL[i % 2], id);
        }

        let result = run_batch(&ids, "移至垃圾桶", |id| move_to_trash(&f.conn, &f.dirs, id, None));

        assert_eq!(result["deletedCount"], 50);
        assert_eq!(std::fs::read_dir(&f.dirs.images).unwrap().count(), 0);
        assert_eq!(std::fs::read_dir(&f.dirs.trash).unwrap().count(), 50);
    }

    #[test]
    fn batch_result_tells_the_truth_about_failures() {
        let f = fixture();
        f.add(ImageTable::Pollinations, "ok");
        let ids = ["missing".to_string(), "ok".to_string()];

        let partial = run_batch(&ids, "還原", |id| move_to_trash(&f.conn, &f.dirs, id, None));
        assert_eq!(partial["success"], true);
        assert_eq!(partial["deletedImageIds"], json!(["ok"]));
        assert_eq!(partial["failedImageIds"], json!(["missing"]));

        let all_failed = run_batch(&ids[..1], "還原", |id| move_to_trash(&f.conn, &f.dirs, id, None));
        assert_eq!(all_failed["success"], false, "全部失敗還回報成功");
    }

    #[test]
    fn database_failure_puts_the_file_back() {
        let f = fixture();
        let path = f.add(ImageTable::Illustration, "img");
        f.break_updates();
        assert!(move_to_trash(&f.conn, &f.dirs, "img", None).is_err());
        assert!(path.exists(), "資料庫說還在，檔案卻不見了");
        assert!(!f.dirs.trash.join("img.jpg").exists());

        f.conn.execute_batch("PRAGMA query_only = OFF").unwrap();
        move_to_trash(&f.conn, &f.dirs, "img", None).unwrap();
        f.break_updates();
        assert!(restore_from_trash(&f.conn, &f.dirs, "img").is_err());
        assert!(!path.exists());
        assert!(f.dirs.trash.join("img.jpg").exists());
    }

    #[test]
    fn never_overwrites_an_existing_file() {
        let f = fixture();
        let path = f.add(ImageTable::Pollinations, "img");
        let trashed = f.dirs.trash.join("img.jpg");
        std::fs::write(&trashed, b"other").unwrap();
        assert!(move_to_trash(&f.conn, &f.dirs, "img", None).is_err());
        assert_eq!(std::fs::read(&trashed).unwrap(), b"other");
        assert_eq!(std::fs::read(&path).unwrap(), b"img");
        assert!(!find_image_record(&f.conn, "img").unwrap().in_trash);
    }

    #[test]
    fn broken_entry_can_be_deleted_but_not_restored() {
        let f = fixture();
        std::fs::remove_file(f.add(ImageTable::Illustration, "img")).unwrap();

        move_to_trash(&f.conn, &f.dirs, "img", None).unwrap();
        assert_eq!(list_trash(&f.conn, &f.dirs, "p1").unwrap()[0]["can_restore"], false);
        assert!(restore_from_trash(&f.conn, &f.dirs, "img").is_err());
        assert_eq!(f.trash_ids(), ["img"], "還原失敗就該留在垃圾桶");
    }

    /// 舊版刪除只改了資料庫，檔案還在圖片目錄。這些圖現在救得回來。
    #[test]
    fn images_deleted_by_old_version_are_recoverable() {
        let f = fixture();
        let path = f.add(ImageTable::Pollinations, "img");
        f.conn
            .execute("UPDATE pollinations_generations SET deleted_at = CURRENT_TIMESTAMP", [])
            .unwrap();

        assert_eq!(list_trash(&f.conn, &f.dirs, "p1").unwrap()[0]["can_restore"], true);
        restore_from_trash(&f.conn, &f.dirs, "img").unwrap();
        assert!(path.exists());
        assert!(f.trash_ids().is_empty());
    }

    #[test]
    fn deleting_twice_is_harmless_and_restoring_a_live_image_is_refused() {
        let f = fixture();
        f.add(ImageTable::Illustration, "img");
        assert!(restore_from_trash(&f.conn, &f.dirs, "img").is_err());
        move_to_trash(&f.conn, &f.dirs, "img", None).unwrap();
        move_to_trash(&f.conn, &f.dirs, "img", None).unwrap();
        assert!(f.dirs.trash.join("img.jpg").exists());
    }

    /// 資料庫裡的路徑被竄改時（例如還原別人給的備份），刪除不能碰到圖片目錄以外的檔案
    #[test]
    fn poisoned_path_cannot_delete_files_elsewhere() {
        let f = fixture();
        let outside = tempfile::tempdir().unwrap();
        let victim = outside.path().join("手稿.jpg");
        std::fs::write(&victim, b"precious").unwrap();
        for (id, stored) in [
            ("abs", victim.to_string_lossy().to_string()),
            ("rel", "../../../手稿.jpg".to_string()),
        ] {
            insert_image(&f.conn, ImageTable::Pollinations, id, "p1", Some(&stored));
            delete_forever(&f.conn, &f.dirs, id, false, None).unwrap();
        }
        assert!(victim.exists());
    }

    #[test]
    fn unknown_delete_type_is_rejected() {
        let result = tauri::async_runtime::block_on(delete_illustrations(
            vec!["img".into()],
            "sfot".into(),
            None,
            None,
        ));
        assert!(result.is_err());
    }
}
