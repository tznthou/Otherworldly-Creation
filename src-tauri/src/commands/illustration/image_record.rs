//! 插畫記錄的共用查詢。
//!
//! 插畫分散在兩張欄位名稱不同的表。以前各處自己寫 SQL，都假設兩張表長得一樣，
//! 於是 `illustration_generations` 的圖刪不掉、改不了名、進了垃圾桶也查不出來。

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ImageTable {
    Pollinations,
    Illustration,
}

impl ImageTable {
    pub const ALL: [ImageTable; 2] = [ImageTable::Pollinations, ImageTable::Illustration];

    pub fn name(self) -> &'static str {
        match self {
            ImageTable::Pollinations => "pollinations_generations",
            ImageTable::Illustration => "illustration_generations",
        }
    }

    /// 存放圖片檔名的欄位
    pub fn file_column(self) -> &'static str {
        match self {
            ImageTable::Pollinations => "local_file_path",
            ImageTable::Illustration => "image_url",
        }
    }

    pub fn prompt_column(self) -> &'static str {
        match self {
            ImageTable::Pollinations => "original_prompt",
            ImageTable::Illustration => "scene_description",
        }
    }
}

#[derive(Debug, Clone)]
pub struct ImageRecord {
    pub table: ImageTable,
    /// 本機檔名；只有遠端網址或沒有檔案時是 None
    pub file: Option<String>,
    pub trash_file: Option<String>,
    pub display_name: String,
    pub in_trash: bool,
}

pub fn local_file(stored: Option<String>) -> Option<String> {
    stored.filter(|s| {
        !s.trim().is_empty() && !s.starts_with("http://") && !s.starts_with("https://")
    })
}

/// 永久刪除的記錄視為不存在
pub fn find_image_record(conn: &Connection, image_id: &str) -> Result<ImageRecord, String> {
    for table in ImageTable::ALL {
        let sql = format!(
            "SELECT {file}, deleted_file_path, COALESCE(display_name, {prompt}), deleted_at IS NOT NULL
             FROM {table} WHERE id = ?1 AND COALESCE(is_permanently_deleted, 0) = 0",
            file = table.file_column(),
            prompt = table.prompt_column(),
            table = table.name(),
        );
        // 查詢本身出錯要往上拋。吞掉的話，SQL 寫錯會變成「找不到圖片」，永遠查不出原因。
        let record = conn
            .query_row(&sql, [image_id], |row| {
                Ok(ImageRecord {
                    table,
                    file: local_file(row.get(0)?),
                    trash_file: local_file(row.get(1)?),
                    display_name: row.get(2)?,
                    in_trash: row.get(3)?,
                })
            })
            .optional()
            .map_err(|e| format!("查詢插畫記錄失敗: {}", e))?;
        if let Some(record) = record {
            return Ok(record);
        }
    }
    Err(format!("找不到圖片: {}", image_id))
}

/// 列出屬於某個專案、已經採用而且沒有被刪除的圖片檔名
///
/// 所有專案的圖片放在同一個目錄，匯出 EPUB 或 PDF 時必須靠這份清單篩選，
/// 否則匯出任一本書都會夾帶其他作品尚未公開的插畫。
pub fn project_image_filenames(
    conn: &Connection,
    project_id: &str,
) -> Result<HashSet<String>, String> {
    let mut filenames = HashSet::new();
    for table in ImageTable::ALL {
        let sql = format!(
            "SELECT {} FROM {} WHERE project_id = ?1 AND deleted_at IS NULL
               AND COALESCE(is_permanently_deleted, 0) = 0 AND COALESCE(status, '') <> 'draft'",
            table.file_column(),
            table.name(),
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| format!("查詢專案插畫失敗: {}", e))?;
        let rows = stmt
            .query_map([project_id], |row| row.get::<_, Option<String>>(0))
            .map_err(|e| format!("查詢專案插畫失敗: {}", e))?;
        for row in rows {
            let stored = row.map_err(|e| format!("讀取插畫記錄失敗: {}", e))?;
            // 歷史資料可能存成完整路徑，只取檔名
            if let Some(name) = local_file(stored)
                .as_deref()
                .and_then(|s| crate::utils::path_utils::file_name_only(s).ok())
            {
                filenames.insert(name.to_string());
            }
        }
    }
    Ok(filenames)
}

#[cfg(test)]
pub mod test_support {
    use super::*;

    /// 跑完真正 migration 的資料庫。手寫 CREATE TABLE 會讓測試對著想像中的 schema 通過，
    /// 這個模組要解決的問題就是那樣來的。
    pub fn test_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::database::migrations::run_migrations(&conn).unwrap();
        for project in ["p1", "p2"] {
            conn.execute("INSERT INTO projects (id, name) VALUES (?1, ?1)", [project]).unwrap();
        }
        conn
    }

    pub fn insert_image(conn: &Connection, table: ImageTable, id: &str, project: &str, file: Option<&str>) {
        match table {
            ImageTable::Pollinations => conn.execute(
                "INSERT INTO pollinations_generations (id, project_id, original_prompt, model, local_file_path)
                 VALUES (?1, ?2, '夕陽下的城', 'flux', ?3)",
                rusqlite::params![id, project, file],
            ),
            ImageTable::Illustration => conn.execute(
                "INSERT INTO illustration_generations
                   (id, project_id, scene_description, translated_prompt, api_model, image_url, image_size)
                 VALUES (?1, ?2, '夕陽下的城', 'a city at sunset', 'gemini', ?3, '1024x1024')",
                rusqlite::params![id, project, file],
            ),
        }
        .unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::*;
    use super::*;

    #[test]
    fn finds_images_in_both_tables() {
        let conn = test_db();
        for table in ImageTable::ALL {
            let id = table.name();
            insert_image(&conn, table, id, "p1", Some("a.jpg"));
            let record = find_image_record(&conn, id).unwrap();
            assert_eq!(record.table, table);
            assert_eq!(record.file.as_deref(), Some("a.jpg"));
            assert_eq!(record.display_name, "夕陽下的城");
            assert!(!record.in_trash);
        }
        assert!(find_image_record(&conn, "nope").is_err());
    }

    #[test]
    fn remote_url_is_not_a_local_file() {
        let conn = test_db();
        insert_image(&conn, ImageTable::Illustration, "r", "p1", Some("https://example.com/a.jpg"));
        assert_eq!(find_image_record(&conn, "r").unwrap().file, None);
    }

    #[test]
    fn project_filenames_exclude_other_projects_deleted_images_and_drafts() {
        let conn = test_db();
        for table in ImageTable::ALL {
            let n = table.name();
            insert_image(&conn, table, &format!("{n}-mine"), "p1", Some(&format!("/old/path/{n}-mine.jpg")));
            insert_image(&conn, table, &format!("{n}-other"), "p2", Some(&format!("{n}-other.jpg")));
            insert_image(&conn, table, &format!("{n}-trash"), "p1", Some(&format!("{n}-trash.jpg")));
            insert_image(&conn, table, &format!("{n}-gone"), "p1", Some(&format!("{n}-gone.jpg")));
            conn.execute(&format!("UPDATE {n} SET deleted_at = CURRENT_TIMESTAMP WHERE id = '{n}-trash'"), []).unwrap();
            conn.execute(&format!("UPDATE {n} SET is_permanently_deleted = 1 WHERE id = '{n}-gone'"), []).unwrap();
            insert_image(&conn, table, &format!("{n}-draft"), "p1", Some(&format!("{n}-draft.jpg")));
            conn.execute(&format!("UPDATE {n} SET status = 'draft' WHERE id = '{n}-draft'"), []).unwrap();
            conn.execute(&format!("UPDATE {n} SET status = NULL WHERE id = '{n}-mine'"), []).unwrap();
        }

        let mut names: Vec<_> = project_image_filenames(&conn, "p1").unwrap().into_iter().collect();
        names.sort();

        assert_eq!(names, ["illustration_generations-mine.jpg", "pollinations_generations-mine.jpg"]);
    }
}
