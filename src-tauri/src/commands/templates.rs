use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::database::get_db;

const KEY: &str = "novel_templates";

/// 自己匯入或複製的模板，還有哪些模板被停用
#[tauri::command]
pub async fn get_saved_templates() -> Result<Option<Value>, String> {
    let db = get_db().map_err(|e| e.to_string())?;
    let conn = db.lock().unwrap();
    read(&conn)
}

#[tauri::command]
pub async fn save_templates(templates: Value) -> Result<(), String> {
    let db = get_db().map_err(|e| e.to_string())?;
    let conn = db.lock().unwrap();
    write(&conn, &templates).map_err(|e| format!("模板存不進去: {}", e))
}

/// 讀不懂要說出來。當成「沒存過」的話，下一次存就把它們蓋掉了
fn read(conn: &Connection) -> Result<Option<Value>, String> {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", [KEY], |row| row.get::<_, String>(0))
        .optional()
        .map_err(|e| format!("讀不到之前存的模板: {}", e))?
        .map(|text| serde_json::from_str(&text).map_err(|e| format!("之前存的模板讀不懂: {}", e)))
        .transpose()
}

fn write(conn: &Connection, templates: &Value) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
        params![KEY, templates.to_string()],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn saving_again_replaces_the_last_copy_and_nothing_else() {
        let conn = Connection::open_in_memory().unwrap();
        crate::database::migrations::run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO settings (key, value) VALUES ('other', 'kept')", []).unwrap();
        assert_eq!(read(&conn).unwrap(), None);

        write(&conn, &json!({ "custom": [{ "name": "鯨歌世界" }] })).unwrap();
        write(&conn, &json!({ "custom": [{ "name": "「星」之書" }], "disabled": ["isekai-default"] })).unwrap();

        let saved = read(&conn).unwrap();
        assert_eq!(saved, Some(json!({ "custom": [{ "name": "「星」之書" }], "disabled": ["isekai-default"] })));
        let rows: Vec<String> = conn
            .prepare("SELECT key FROM settings ORDER BY key").unwrap()
            .query_map([], |row| row.get(0)).unwrap()
            .map(Result::unwrap).collect();
        assert_eq!(rows, [KEY, "other"]);
    }

    #[test]
    fn templates_that_cannot_be_read_are_not_called_empty() {
        let conn = Connection::open_in_memory().unwrap();
        assert!(read(&conn).unwrap_err().contains("讀不到"));
        crate::database::migrations::run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO settings (key, value) VALUES (?1, '{\"custom\":[')", [KEY]).unwrap();
        assert!(read(&conn).unwrap_err().contains("讀不懂"));
    }
}
