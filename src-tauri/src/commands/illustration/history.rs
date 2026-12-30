//! 圖庫清單。兩張表合成一份，新的在前面。

use rusqlite::{Connection, Row};
use serde::Serialize;

use super::image_record::{local_file, ImageTable};
use crate::database::connection::create_connection;
use crate::utils::path_utils::{file_name_only, get_images_base_dir};

#[derive(Debug, Serialize)]
pub struct Illustration {
    pub id: String,
    pub project_id: Option<String>,
    pub character_id: Option<String>,
    /// 使用者寫的描述
    pub original_prompt: String,
    /// 實際送給服務的內容
    pub enhanced_prompt: String,
    pub display_name: Option<String>,
    pub provider: String,
    pub model: String,
    pub width: i64,
    pub height: i64,
    pub seed: Option<i64>,
    pub image_path: Option<String>,
    pub full_path: Option<String>,
    pub file_size_bytes: Option<i64>,
    pub generation_time_ms: Option<i64>,
    /// `draft` 是還沒採用的草稿，匯出電子書時不會放進去
    pub status: String,
    pub error_message: Option<String>,
    pub created_at: String,
    pub user_rating: Option<i64>,
}

fn columns(table: ImageTable) -> &'static str {
    match table {
        ImageTable::Pollinations => {
            "id, project_id, character_id, original_prompt, COALESCE(enhanced_prompt, original_prompt) AS sent,
             display_name, 'pollinations' AS provider, model, COALESCE(width, 0) AS width,
             COALESCE(height, 0) AS height, seed, local_file_path AS file, file_size_bytes AS size,
             generation_time_ms, status, error_message, created_at, user_rating"
        }
        // 舊版把服務名稱存進模型欄，當時實際用的模型只有一個
        ImageTable::Illustration => {
            "id, project_id, character_id, scene_description AS original_prompt, translated_prompt AS sent,
             display_name, CASE api_provider WHEN 'gemini-flash' THEN 'openrouter' ELSE api_provider END AS provider,
             CASE WHEN api_model IN ('gemini', 'gemini-flash') THEN 'gemini-2.5-flash-image-preview'
                  ELSE api_model END AS model,
             CAST(SUBSTR(image_size, 1, INSTR(image_size, 'x') - 1) AS INTEGER) AS width,
             CAST(SUBSTR(image_size, INSTR(image_size, 'x') + 1) AS INTEGER) AS height,
             seed_value AS seed, image_url AS file, file_size AS size,
             generation_time_ms, status, error_message, created_at, user_rating"
        }
    }
}

fn from_row(row: &Row) -> rusqlite::Result<Illustration> {
    // 舊資料可能存著完整路徑，那個位置在這台電腦上不一定存在
    let image_path = local_file(row.get("file")?)
        .and_then(|stored| file_name_only(&stored).ok().map(String::from));
    let full_path = image_path.as_ref().and_then(|name| {
        get_images_base_dir().ok().map(|dir| dir.join(name).to_string_lossy().into_owned())
    });
    Ok(Illustration {
        id: row.get("id")?,
        project_id: row.get("project_id")?,
        character_id: row.get("character_id")?,
        original_prompt: row.get("original_prompt")?,
        enhanced_prompt: row.get("sent")?,
        display_name: row.get("display_name")?,
        provider: row.get("provider")?,
        model: row.get("model")?,
        width: row.get::<_, Option<i64>>("width")?.unwrap_or(0),
        height: row.get::<_, Option<i64>>("height")?.unwrap_or(0),
        seed: row.get("seed")?,
        image_path,
        full_path,
        file_size_bytes: row.get("size")?,
        generation_time_ms: row.get("generation_time_ms")?,
        status: row.get::<_, Option<String>>("status")?.unwrap_or_else(|| "completed".to_string()),
        error_message: row.get("error_message")?,
        created_at: row.get("created_at")?,
        user_rating: row.get("user_rating")?,
    })
}

fn select(conn: &Connection, condition: &str, value: &str) -> Result<Vec<Illustration>, String> {
    let mut found = Vec::new();
    for table in ImageTable::ALL {
        let sql = format!(
            "SELECT {} FROM {} WHERE {} = ?1 AND deleted_at IS NULL AND COALESCE(is_permanently_deleted, 0) = 0",
            columns(table),
            table.name(),
            condition,
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| format!("查詢插畫失敗: {}", e))?;
        let rows = stmt.query_map([value], from_row).map_err(|e| format!("查詢插畫失敗: {}", e))?;
        for row in rows {
            found.push(row.map_err(|e| format!("讀取插畫記錄失敗: {}", e))?);
        }
    }
    found.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(found)
}

pub fn project_illustrations(conn: &Connection, project_id: &str) -> Result<Vec<Illustration>, String> {
    select(conn, "project_id", project_id)
}

pub fn find_illustration(conn: &Connection, image_id: &str) -> Result<Illustration, String> {
    select(conn, "id", image_id)?.pop().ok_or_else(|| format!("找不到圖片: {}", image_id))
}

#[tauri::command]
#[allow(non_snake_case)]
pub async fn get_illustration_history(projectId: String) -> Result<Vec<Illustration>, String> {
    let conn = create_connection().map_err(|e| format!("資料庫連接失敗: {}", e))?;
    project_illustrations(&conn, &projectId)
}

#[cfg(test)]
mod tests {
    use super::super::image_record::test_support::*;
    use super::*;

    #[test]
    fn both_tables_are_listed_newest_first_without_deleted_or_foreign_images() {
        let conn = test_db();
        for (day, table) in ImageTable::ALL.into_iter().enumerate() {
            let name = table.name();
            for (id, project) in [("mine", "p1"), ("other", "p2"), ("trash", "p1"), ("gone", "p1")] {
                insert_image(&conn, table, &format!("{name}-{id}"), project, Some("a.jpg"));
            }
            conn.execute_batch(&format!(
                "UPDATE {name} SET created_at = '2026-01-0{} 10:00:00';
                 UPDATE {name} SET deleted_at = CURRENT_TIMESTAMP WHERE id = '{name}-trash';
                 UPDATE {name} SET is_permanently_deleted = 1 WHERE id = '{name}-gone';",
                day + 1
            ))
            .unwrap();
        }
        let listed: Vec<_> = project_illustrations(&conn, "p1").unwrap().into_iter().map(|i| i.id).collect();
        assert_eq!(listed, ["illustration_generations-mine", "pollinations_generations-mine"]);
    }

    #[test]
    fn old_records_show_the_real_service_model_and_size() {
        let conn = test_db();
        insert_image(&conn, ImageTable::Illustration, "a", "p1", Some("/old/mac/path/a.jpg"));
        conn.execute("UPDATE illustration_generations SET api_provider = 'gemini-flash', api_model = 'gemini-flash'", [])
            .unwrap();
        let image = find_illustration(&conn, "a").unwrap();
        assert_eq!((image.provider.as_str(), image.model.as_str()), ("openrouter", "gemini-2.5-flash-image-preview"));
        assert_eq!((image.width, image.height), (1024, 1024));
        assert_eq!(image.image_path.as_deref(), Some("a.jpg"));
        assert!(image.full_path.unwrap().ends_with("a.jpg"));
        assert_eq!(image.enhanced_prompt, "a city at sunset");
        assert!(find_illustration(&conn, "nope").is_err());
    }

    #[test]
    fn records_with_missing_details_are_still_listed() {
        let conn = test_db();
        insert_image(&conn, ImageTable::Pollinations, "p", "p1", None);
        insert_image(&conn, ImageTable::Illustration, "i", "p1", Some("https://example.com/a.jpg"));
        conn.execute("UPDATE illustration_generations SET image_size = NULL, status = NULL", []).unwrap();
        let listed = project_illustrations(&conn, "p1").unwrap();
        assert_eq!(listed.len(), 2, "缺欄位的舊紀錄不能從圖庫消失");
        assert!(listed.iter().all(|image| image.full_path.is_none()));
    }
}
