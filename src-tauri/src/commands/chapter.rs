use crate::database::{get_db, models::*};
use anyhow::Result;
use chrono::Utc;
use rusqlite::{params, Connection};
use uuid::Uuid;

#[tauri::command]
pub async fn get_chapters_by_project_id(project_id: String) -> Result<Vec<Chapter>, String> {
    let db = get_db().map_err(|e| e.to_string())?;
    let conn = db.lock().unwrap();
    
    let mut stmt = conn
        .prepare("SELECT id, project_id, title, content, order_index, chapter_number, metadata, created_at, updated_at 
                  FROM chapters WHERE project_id = ?1 ORDER BY order_index ASC")
        .map_err(|e| e.to_string())?;
    
    let chapter_iter = stmt
        .query_map([project_id], |row| {
            Ok(Chapter {
                id: row.get(0)?,
                project_id: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                order_index: row.get(4)?,
                chapter_number: row.get(5)?,
                metadata: row.get(6)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?;
    
    let mut chapters = Vec::new();
    for chapter in chapter_iter {
        chapters.push(chapter.map_err(|e| e.to_string())?);
    }
    
    Ok(chapters)
}

#[tauri::command]
pub async fn get_chapter_by_id(id: String) -> Result<Chapter, String> {
    let db = get_db().map_err(|e| e.to_string())?;
    let conn = db.lock().unwrap();
    
    let mut stmt = conn
        .prepare("SELECT id, project_id, title, content, order_index, chapter_number, metadata, created_at, updated_at 
                  FROM chapters WHERE id = ?1")
        .map_err(|e| e.to_string())?;
    
    let chapter = stmt
        .query_row([id], |row| {
            Ok(Chapter {
                id: row.get(0)?,
                project_id: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                order_index: row.get(4)?,
                chapter_number: row.get(5)?,
                metadata: row.get(6)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
            })
        })
        .map_err(|e| super::missing_or_unreadable(e, "這一章不存在，可能已經刪除"))?;
    
    Ok(chapter)
}

#[tauri::command]
pub async fn create_chapter(chapter: CreateChapterRequest) -> Result<String, String> {
    let db = get_db().map_err(|e| e.to_string())?;
    let conn = db.lock().unwrap();
    
    let chapter_id = Uuid::new_v4().to_string();
    let now = Utc::now();
    
    // 如果沒有指定 order_index，則設為最大值 + 1
    let order_index = if let Some(order) = chapter.order_index {
        order
    } else {
        next_order(&conn, &chapter.project_id)?
    };
    
    // 計算章節編號
    let chapter_number = if let Some(num) = chapter.chapter_number {
        num
    } else {
        order_index
    };
    
    // 設置預設的章節內容
    let default_content = r#"[{"type":"paragraph","children":[{"text":""}]}]"#.to_string();
    let content = chapter.content.as_ref().unwrap_or(&default_content);
    
    conn.execute(
        "INSERT INTO chapters (id, project_id, title, content, order_index, chapter_number, created_at, updated_at) 
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            chapter_id,
            chapter.project_id,
            chapter.title,
            content,
            order_index,
            chapter_number,
            now,
            now
        ],
    )
    .map_err(|e| format!("建立章節失敗: {}", e))?;
    
    log::info!("建立章節成功: {} (ID: {})", chapter.title, chapter_id);
    Ok(chapter_id)
}

fn next_order(conn: &Connection, project_id: &str) -> Result<i32, String> {
    conn.query_row(
        "SELECT COALESCE(MAX(order_index), 0) + 1 FROM chapters WHERE project_id = ?1",
        [project_id],
        |row| row.get(0),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_chapter(chapter: UpdateChapterRequest) -> Result<(), String> {
    let db = get_db().map_err(|e| e.to_string())?;
    let conn = db.lock().unwrap();
    write_chapter(&conn, &chapter)
}

fn write_chapter(conn: &Connection, chapter: &UpdateChapterRequest) -> Result<(), String> {
    let now = Utc::now();
    let written = conn
        .execute(
            "UPDATE chapters SET
                title = COALESCE(?2, title),
                content = COALESCE(?3, content),
                order_index = COALESCE(?4, order_index),
                chapter_number = COALESCE(?5, chapter_number),
                metadata = COALESCE(?6, metadata),
                updated_at = ?7
             WHERE id = ?1",
            params![
                chapter.id,
                chapter.title,
                chapter.content,
                chapter.order_index,
                chapter.chapter_number,
                chapter.metadata,
                now
            ],
        )
        .map_err(|e| format!("更新章節失敗: {}", e))?;
    if written == 0 {
        return Err("章節不存在".to_string());
    }

    conn.execute(
        "UPDATE projects SET updated_at = ?1 WHERE id = (SELECT project_id FROM chapters WHERE id = ?2)",
        params![now, chapter.id],
    )
    .map_err(|e| format!("更新專案時間戳失敗: {}", e))?;

    log::debug!("更新章節成功: {}", chapter.id);
    Ok(())
}

#[tauri::command]
pub async fn delete_chapter(id: String) -> Result<(), String> {
    let db = get_db().map_err(|e| e.to_string())?;
    let conn = db.lock().unwrap();
    
    let rows_affected = conn
        .execute("DELETE FROM chapters WHERE id = ?1", [&id])
        .map_err(|e| format!("刪除章節失敗: {}", e))?;
    
    if rows_affected == 0 {
        return Err("章節不存在".to_string());
    }
    
    log::info!("刪除章節成功: ID {}", id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn book() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::database::migrations::run_migrations(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p', '書', '2020', '2020');
             INSERT INTO chapters (id, project_id, title, content, order_index, chapter_number, metadata, created_at, updated_at)
             VALUES ('c', 'p', '舊名', '舊稿', 3, 4, '筆記', '2020', '2020');",
        )
        .unwrap();
        conn
    }

    fn update(json: &str) -> UpdateChapterRequest {
        serde_json::from_str(json).unwrap()
    }

    fn row(conn: &Connection) -> (String, String, i32, i32, String) {
        conn.query_row(
            "SELECT title, content, order_index, chapter_number, metadata FROM chapters WHERE id = 'c'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .unwrap()
    }

    #[test]
    fn saving_the_manuscript_touches_nothing_else() {
        let conn = book();
        write_chapter(&conn, &update(r#"{"id":"c","content":"新稿"}"#)).unwrap();
        assert_eq!(row(&conn), ("舊名".into(), "新稿".into(), 3, 4, "筆記".into()));
        let touched: String = conn
            .query_row("SELECT updated_at FROM projects WHERE id = 'p'", [], |r| r.get(0))
            .unwrap();
        assert_ne!(touched, "2020", "專案的更新時間要跟著動");
    }

    #[test]
    fn changing_details_never_touches_the_manuscript() {
        let conn = book();
        let details = r#"{"id":"c","title":"新名","order_index":1,"chapter_number":2,"metadata":"新筆記"}"#;
        write_chapter(&conn, &update(details)).unwrap();
        assert_eq!(row(&conn), ("新名".into(), "舊稿".into(), 1, 2, "新筆記".into()));
    }

    #[test]
    fn a_missing_chapter_is_an_error() {
        assert!(write_chapter(&book(), &update(r#"{"id":"none","content":"x"}"#)).is_err());
    }

    #[test]
    fn a_new_chapter_goes_last_and_never_guesses_when_the_book_is_unreadable() {
        let conn = book();
        assert_eq!(next_order(&conn, "p"), Ok(4));
        assert_eq!(next_order(&conn, "empty"), Ok(1));
        conn.execute_batch("DROP TABLE chapters").unwrap();
        assert!(next_order(&conn, "p").is_err(), "讀不到現有順序時不能當成空的書");
    }
}
