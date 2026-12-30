// 插畫改名
//
// 只改顯示名稱，不動硬碟上的檔名：檔名是圖片的識別碼，
// 改動它會讓資料庫、匯出和版本記錄的引用一起斷掉。

use tauri::command;
use rusqlite::Connection;
use serde::{Serialize, Deserialize};
use serde_json::{json, Value};
use super::image_record::find_image_record;
use crate::database::connection::create_connection;

#[derive(Debug, Serialize, Deserialize)]
pub struct RenameRequest {
    pub id: String,
    pub new_name: String,
}

const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL",
    "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
    "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

fn validate_rename_name(new_name: &str) -> Result<(), String> {
    if new_name.trim().is_empty() {
        return Err("新名稱不能為空".to_string());
    }

    if new_name.len() > 200 {
        return Err("名稱過長，請限制在200字符內".to_string());
    }

    if new_name.contains(['/', '\\']) || new_name.contains("..") {
        return Err("名稱不能包含路徑分隔符或 ..".to_string());
    }

    if new_name.contains(['"', '\'', '<', '>', ':', '|', '?', '*']) {
        return Err("名稱不能包含 \" ' < > : | ? * 等特殊字元".to_string());
    }

    if new_name.chars().any(|c| c.is_control()) {
        return Err("名稱不能包含控制字元".to_string());
    }

    if new_name.ends_with('.') || new_name.ends_with(' ') {
        return Err("名稱不能以句點或空白結尾".to_string());
    }

    let stem = new_name.split_once('.').map_or(new_name, |(stem, _)| stem);
    if WINDOWS_RESERVED_NAMES.iter().any(|r| stem.eq_ignore_ascii_case(r)) {
        return Err(format!("「{}」是系統保留名稱，請換一個", stem));
    }

    Ok(())
}

fn rename(conn: &Connection, id: &str, new_name: &str) -> Result<String, String> {
    validate_rename_name(new_name)?;
    let record = find_image_record(conn, id)?;
    if record.in_trash {
        return Err("圖片在垃圾桶裡，請先還原再改名".to_string());
    }
    conn.execute(
        &format!(
            "UPDATE {} SET display_name = ?1, updated_at = CURRENT_TIMESTAMP WHERE id = ?2",
            record.table.name()
        ),
        [new_name, id],
    )
    .map_err(|e| format!("更新名稱失敗: {}", e))?;
    Ok(record.display_name)
}

/// 重命名單個插畫
#[command]
pub async fn rename_illustration(id: String, new_name: String) -> Result<Value, String> {
    let conn = create_connection().map_err(|e| format!("資料庫連接失敗: {}", e))?;
    let old_name = rename(&conn, &id, &new_name)?;
    Ok(json!({
        "success": true,
        "data": { "id": id, "old_name": old_name, "new_name": new_name, "success": true, "error": null }
    }))
}

fn rename_all(conn: &Connection, operations: Vec<RenameRequest>) -> Value {
    let results: Vec<Value> = operations
        .into_iter()
        .map(|op| {
            let outcome = rename(conn, &op.id, &op.new_name);
            json!({
                "id": op.id,
                "old_name": outcome.as_ref().map(String::as_str).unwrap_or(""),
                "new_name": op.new_name,
                "success": outcome.is_ok(),
                "error": outcome.err(),
            })
        })
        .collect();
    let success_count = results.iter().filter(|r| r["success"] == true).count();
    json!({
        "success_count": success_count,
        "failure_count": results.len() - success_count,
        "results": results,
    })
}

/// 批次重命名插畫
#[command]
pub async fn batch_rename_illustrations(operations: Vec<RenameRequest>) -> Result<Value, String> {
    if operations.is_empty() {
        return Err("批次操作列表不能為空".to_string());
    }
    if operations.len() > 100 {
        return Err("單次批次操作不能超過100個項目".to_string());
    }
    let conn = create_connection().map_err(|e| format!("資料庫連接失敗: {}", e))?;
    Ok(json!({ "success": true, "data": rename_all(&conn, operations) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal() {
        for name in ["../../../tmp/evil", "..\\..\\evil", "/tmp/evil", "a/b"] {
            assert!(validate_rename_name(name).is_err(), "應拒絕: {}", name);
        }
    }

    #[test]
    fn rejects_html_breaking_characters() {
        for name in [r#"a" onerror="alert(1)"#, "a'b", "a<b>c"] {
            assert!(validate_rename_name(name).is_err(), "應拒絕: {}", name);
        }
    }

    #[test]
    fn rejects_windows_invalid_filenames() {
        for name in ["a*b", "a?b", "a|b", "a\u{1}b", "trailing.", "trailing "] {
            assert!(validate_rename_name(name).is_err(), "Windows 無效檔名應拒絕: {}", name);
        }
    }

    #[test]
    fn rejects_windows_reserved_names() {
        for name in ["CON", "con", "NUL", "COM1", "LPT9", "aux.png"] {
            assert!(validate_rename_name(name).is_err(), "系統保留名應拒絕: {}", name);
        }
    }

    #[test]
    fn accepts_normal_names() {
        for name in ["第一章插圖", "chapter_01", "圖 3 - 主角", "img-2026", "scene #1"] {
            assert!(validate_rename_name(name).is_ok(), "正常名稱不應被拒絕: {}", name);
        }
    }

    #[test]
    fn keeps_existing_empty_and_length_rules() {
        assert!(validate_rename_name("").is_err());
        assert!(validate_rename_name("   ").is_err());
        assert!(validate_rename_name(&"a".repeat(201)).is_err());
        assert!(validate_rename_name(&"a".repeat(200)).is_ok());
    }

    #[test]
    fn renaming_keeps_the_prompt_and_works_for_both_tables() {
        use super::super::image_record::{test_support::*, ImageTable};
        let conn = test_db();
        for table in ImageTable::ALL {
            let id = table.name();
            insert_image(&conn, table, id, "p1", Some("a.jpg"));

            assert_eq!(rename(&conn, id, "封面").unwrap(), "夕陽下的城");

            let record = find_image_record(&conn, id).unwrap();
            assert_eq!(record.display_name, "封面");
            assert_eq!(record.file.as_deref(), Some("a.jpg"));
            let prompt: String = conn
                .query_row(
                    &format!("SELECT {} FROM {} WHERE id = ?1", table.prompt_column(), id),
                    [id],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(prompt, "夕陽下的城", "改名把提示詞蓋掉了");
        }
    }

    #[test]
    fn batch_rename_reports_each_result() {
        use super::super::image_record::{test_support::*, ImageTable};
        let conn = test_db();
        insert_image(&conn, ImageTable::Illustration, "a", "p1", None);
        let op = |id: &str, name: &str| RenameRequest { id: id.into(), new_name: name.into() };

        let result = rename_all(&conn, vec![op("a", "封面"), op("nope", "x"), op("a", "../x")]);

        assert_eq!(result["success_count"], 1);
        assert_eq!(result["failure_count"], 2);
        assert_eq!(find_image_record(&conn, "a").unwrap().display_name, "封面");
    }
}
