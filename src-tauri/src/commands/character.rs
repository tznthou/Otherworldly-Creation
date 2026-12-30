use std::collections::HashMap;

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, Row};
use uuid::Uuid;

use crate::database::{get_db, models::*};

fn with_db<T>(work: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    let db = get_db().map_err(|e| e.to_string())?;
    let conn = db.lock().map_err(|_| "資料庫鎖定狀態異常，請重新啟動應用程式".to_string())?;
    work(&conn)
}

fn character_from(row: &Row) -> rusqlite::Result<Character> {
    Ok(Character {
        id: row.get(0)?,
        project_id: row.get(1)?,
        name: row.get(2)?,
        description: row.get(3)?,
        attributes: row.get(4)?,
        avatar_url: row.get(5)?,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

fn relationship_from(row: &Row) -> rusqlite::Result<CharacterRelationship> {
    Ok(CharacterRelationship {
        id: row.get(0)?,
        from_character_id: row.get(1)?,
        to_character_id: row.get(2)?,
        relationship_type: row.get(3)?,
        description: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

fn load(conn: &Connection, project_id: &str) -> rusqlite::Result<Vec<CharacterProfile>> {
    let mut relationships: HashMap<String, Vec<CharacterRelationship>> = HashMap::new();
    let mut statement = conn.prepare(
        "SELECT r.id, r.from_character_id, r.to_character_id, r.relationship_type, r.description, r.created_at, r.updated_at
         FROM character_relationships r JOIN characters c ON c.id = r.from_character_id
         WHERE c.project_id = ?1 ORDER BY r.created_at, r.rowid",
    )?;
    for relationship in statement.query_map([project_id], relationship_from)? {
        let relationship = relationship?;
        relationships.entry(relationship.from_character_id.clone()).or_default().push(relationship);
    }

    let mut statement = conn.prepare(
        "SELECT id, project_id, name, description, attributes, avatar_url, created_at, updated_at
         FROM characters WHERE project_id = ?1 ORDER BY created_at",
    )?;
    let characters = statement.query_map([project_id], character_from)?;
    characters
        .map(|character| {
            let character = character?;
            let relationships = relationships.remove(&character.id).unwrap_or_default();
            Ok(CharacterProfile { character, relationships })
        })
        .collect()
}

fn add_relationship(conn: &Connection, from: &str, new: &NewRelationship, now: DateTime<Utc>) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO character_relationships (id, from_character_id, to_character_id, relationship_type, description, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![id, from, new.to_character_id, new.relationship_type, new.description, now],
    )
    .map_err(|e| format!("建立角色關係失敗: {e}"))?;
    Ok(id)
}

fn create(conn: &Connection, character: &CreateCharacterRequest) -> Result<String, String> {
    let transaction = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let (id, now) = (Uuid::new_v4().to_string(), Utc::now());
    transaction
        .execute(
            "INSERT INTO characters (id, project_id, name, description, attributes, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![id, character.project_id, character.name, character.description, character.attributes, now],
        )
        .map_err(|e| format!("建立角色失敗: {e}"))?;
    for relationship in character.relationships.iter().flatten() {
        add_relationship(&transaction, &id, relationship, now)?;
    }
    transaction.commit().map_err(|e| format!("建立角色失敗: {e}"))?;
    Ok(id)
}

fn update(conn: &Connection, character: &UpdateCharacterRequest) -> Result<(), String> {
    let transaction = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let now = Utc::now();
    let changed = transaction
        .execute(
            "UPDATE characters SET name = ?1, description = ?2, attributes = ?3, updated_at = ?4 WHERE id = ?5",
            params![character.name, character.description, character.attributes, now, character.id],
        )
        .map_err(|e| format!("更新角色失敗: {e}"))?;
    if changed == 0 {
        return Err("角色不存在".to_string());
    }
    if let Some(relationships) = &character.relationships {
        transaction
            .execute("DELETE FROM character_relationships WHERE from_character_id = ?1", [&character.id])
            .map_err(|e| format!("更新角色關係失敗: {e}"))?;
        for relationship in relationships {
            add_relationship(&transaction, &character.id, relationship, now)?;
        }
    }
    transaction.commit().map_err(|e| format!("更新角色失敗: {e}"))
}

#[tauri::command]
pub async fn get_characters_by_project_id(project_id: String) -> Result<Vec<CharacterProfile>, String> {
    with_db(|conn| load(conn, &project_id).map_err(|e| e.to_string()))
}

#[tauri::command]
pub async fn create_character(character: CreateCharacterRequest) -> Result<String, String> {
    with_db(|conn| create(conn, &character))
}

#[tauri::command]
pub async fn update_character(character: UpdateCharacterRequest) -> Result<(), String> {
    with_db(|conn| update(conn, &character))
}

#[tauri::command]
pub async fn delete_character(id: String) -> Result<(), String> {
    with_db(|conn| {
        // 外鍵會連同他的關係一起刪掉
        match conn.execute("DELETE FROM characters WHERE id = ?1", [&id]) {
            Ok(0) => Err("角色不存在".to_string()),
            Ok(_) => Ok(()),
            Err(e) => Err(format!("刪除角色失敗: {e}")),
        }
    })
}

#[tauri::command]
pub async fn create_character_relationship(
    from_character_id: String,
    to_character_id: String,
    relationship_type: String,
    description: Option<String>,
) -> Result<String, String> {
    let relationship = NewRelationship { to_character_id, relationship_type, description };
    with_db(|conn| add_relationship(conn, &from_character_id, &relationship, Utc::now()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::migrations::run_migrations;

    fn relation(to: &str, kind: &str) -> NewRelationship {
        NewRelationship { to_character_id: to.into(), relationship_type: kind.into(), description: None }
    }

    fn person(name: &str, relationships: Option<Vec<NewRelationship>>) -> CreateCharacterRequest {
        CreateCharacterRequest {
            project_id: "p1".into(),
            name: name.into(),
            description: None,
            attributes: Some(r#"{"age":17}"#.into()),
            relationships,
        }
    }

    fn edited(id: &str, name: &str, relationships: Option<Vec<NewRelationship>>) -> UpdateCharacterRequest {
        UpdateCharacterRequest {
            id: id.into(),
            name: name.into(),
            description: None,
            attributes: None,
            relationships,
        }
    }

    fn book() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", true).unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name) VALUES ('p1', '霧港'), ('p2', '別本')", []).unwrap();
        conn
    }

    /// 名字 → 他對別人的關係
    fn relations(conn: &Connection) -> Vec<(String, Vec<String>)> {
        load(conn, "p1")
            .unwrap()
            .into_iter()
            .map(|profile| {
                let kinds = profile.relationships.into_iter().map(|r| r.relationship_type).collect();
                (profile.character.name, kinds)
            })
            .collect()
    }

    fn expect(conn: &Connection, expected: &[(&str, &[&str])]) {
        let expected: Vec<(String, Vec<String>)> = expected
            .iter()
            .map(|(name, kinds)| (name.to_string(), kinds.iter().map(|kind| kind.to_string()).collect()))
            .collect();
        assert_eq!(relations(conn), expected);
    }

    #[test]
    fn editing_someone_keeps_what_others_feel_about_them() {
        let conn = book();
        let zhou = create(&conn, &person("老周", None)).unwrap();
        let mei = create(&conn, &person("小美", Some(vec![relation(&zhou, "徒弟"), relation(&zhou, "債主")]))).unwrap();
        add_relationship(&conn, &zhou, &relation(&mei, "師父"), Utc::now()).unwrap();
        expect(&conn, &[("老周", &["師父"]), ("小美", &["徒弟", "債主"])]);

        update(&conn, &edited(&mei, "林小美", Some(vec![relation(&zhou, "仇人")]))).unwrap();
        expect(&conn, &[("老周", &["師父"]), ("林小美", &["仇人"])]);

        update(&conn, &edited(&mei, "小美", None)).unwrap();
        expect(&conn, &[("老周", &["師父"]), ("小美", &["仇人"])]);

        update(&conn, &edited(&mei, "小美", Some(vec![]))).unwrap();
        expect(&conn, &[("老周", &["師父"]), ("小美", &[])]);
    }

    #[test]
    fn a_failed_save_changes_nothing() {
        let conn = book();
        let zhou = create(&conn, &person("老周", None)).unwrap();
        let mei = create(&conn, &person("小美", Some(vec![relation(&zhou, "徒弟")]))).unwrap();

        let broken = Some(vec![relation(&zhou, "仇人"), relation("沒有這個人", "朋友")]);
        assert!(update(&conn, &edited(&mei, "改名", broken.clone())).is_err());
        assert!(create(&conn, &person("新人", broken)).is_err());
        assert_eq!(update(&conn, &edited("沒有這個人", "改名", None)).unwrap_err(), "角色不存在");
        expect(&conn, &[("老周", &[]), ("小美", &["徒弟"])]);
    }

    #[test]
    fn other_books_stay_out_and_fields_reach_the_screen() {
        let conn = book();
        create(&conn, &CreateCharacterRequest { project_id: "p2".into(), ..person("別本的人", None) }).unwrap();
        create(&conn, &person("小美", None)).unwrap();

        let sent = serde_json::to_value(load(&conn, "p1").unwrap()).unwrap();
        assert_eq!(sent.as_array().unwrap().len(), 1);
        assert_eq!(sent[0]["name"], "小美");
        assert_eq!(sent[0]["attributes"], r#"{"age":17}"#);
        assert_eq!(sent[0]["relationships"], serde_json::json!([]));
    }
}
