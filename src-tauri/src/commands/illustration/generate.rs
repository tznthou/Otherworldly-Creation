//! 產圖。畫好的圖立刻存進圖庫當草稿，使用者按下「採用」才算書的一部分。

use std::io::Write;
use std::path::Path;
use std::time::Instant;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::history::{find_illustration, Illustration};
use crate::commands::ai_providers::config_for_type;
use crate::commands::pollinations_auth::active_token;
use crate::database::connection::create_connection;
use crate::services::ai_providers::request::seconds_to_wait;
use crate::services::image_ai::{ImageClient, ImageModel, ImageService};
use crate::services::key_store::{system_store, SecretStore};
use crate::utils::app_paths;
use crate::utils::picture::Picture;

const MAX_PROMPT_CHARS: usize = 8_000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawRequest {
    pub provider: String,
    pub model: Option<String>,
    /// 使用者寫的描述，顯示在圖庫
    pub description: String,
    /// 加上角色與畫風之後，實際送出去的內容
    pub prompt: String,
    pub project_id: String,
    pub character_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub enum DrawOutcome {
    Drawn { illustration: Box<Illustration> },
    /// 服務要求休息一下，還沒有畫，也沒有扣費
    Wait { seconds: u64, reason: String },
}

/// 依使用者選的服務準備連線。金鑰只送到它當初設定的位址
fn image_client(conn: &Connection, store: &dyn SecretStore, provider: &str) -> Result<ImageClient, String> {
    let from_settings = |service, provider_type| {
        let config = config_for_type(conn, store, provider_type)?;
        ImageClient::new(service, config.api_key, config.endpoint).map_err(|e| e.to_string())
    };
    match provider {
        "pollinations" => match active_token(conn, store)? {
            Some(key) => ImageClient::new(ImageService::Pollinations, Some(key), None),
            None => ImageClient::new(ImageService::PollinationsGuest, None, None),
        }
        .map_err(|e| e.to_string()),
        "gemini" => from_settings(ImageService::Google, "gemini"),
        "openrouter" => from_settings(ImageService::OpenRouter, "openrouter"),
        other => Err(format!("不支援的產圖服務: {:?}", other)),
    }
}

/// 送出去之前先確認存得下來。畫好才發現不能存，錢已經花了
fn check_request(conn: &Connection, request: &DrawRequest) -> Result<(), String> {
    if request.prompt.trim().is_empty() || request.description.trim().is_empty() {
        return Err("請先寫下想畫的內容".to_string());
    }
    if request.prompt.chars().count() > MAX_PROMPT_CHARS {
        return Err(format!("描述加上角色資料超過 {} 個字，請縮短一點", MAX_PROMPT_CHARS));
    }
    let exists = |table: &str, id: &str| -> Result<bool, String> {
        conn.query_row(&format!("SELECT EXISTS(SELECT 1 FROM {} WHERE id = ?1)", table), [id], |row| row.get(0))
            .map_err(|e| format!("讀不到資料庫: {}", e))
    };
    if !exists("projects", &request.project_id)? {
        return Err("找不到這本書，請重新打開專案".to_string());
    }
    if let Some(character) = &request.character_id {
        if !exists("characters", character)? {
            return Err("找不到選取的角色，可能已經被刪除".to_string());
        }
    }
    Ok(())
}

/// 存檔並記進圖庫。記錄失敗時檔案留著，圖是花時間或花錢換來的，不能跟著消失
fn save_draft(
    conn: &Connection,
    images_dir: &Path,
    request: &DrawRequest,
    seed: u32,
    bytes: &[u8],
    elapsed_ms: i64,
) -> Result<String, String> {
    let model = request.model.as_deref().filter(|model| !model.is_empty()).unwrap_or("由服務決定");
    let picture = Picture::read(bytes).map_err(|e| format!("服務回傳的不是可以用的圖片：{}", e))?;
    let id = Uuid::new_v4().to_string();
    let file_name = format!("{}.{}", id, picture.extension());
    let path = images_dir.join(&file_name);
    let written = std::fs::File::create_new(&path).and_then(|mut file| {
        file.write_all(bytes)?;
        file.sync_all()
    });
    if let Err(e) = written {
        let _ = std::fs::remove_file(&path);
        return Err(format!("圖畫好了，但存不進這台電腦：{}", e));
    }
    conn.execute(
        "INSERT INTO illustration_generations (
            id, project_id, character_id, scene_description, translated_prompt, api_provider, api_model,
            seed_value, image_url, image_size, image_format, file_size, generation_time_ms,
            status, is_confirmed, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'draft', 0, ?14)",
        params![
            id,
            request.project_id,
            request.character_id,
            request.description.trim(),
            request.prompt,
            request.provider,
            model,
            seed,
            file_name,
            format!("{}x{}", picture.width(), picture.height()),
            picture.extension(),
            bytes.len() as i64,
            elapsed_ms,
            chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
        ],
    )
    .map_err(|e| format!("圖畫好了，但記不進圖庫（{}）。檔案留在 {}", e, path.display()))?;
    Ok(id)
}

async fn draw(client: &ImageClient, request: &DrawRequest, seed: u32) -> Result<Result<Vec<u8>, DrawOutcome>, String> {
    match client.draw(&request.prompt, request.model.as_deref(), seed).await {
        Ok(bytes) => Ok(Ok(bytes)),
        Err(e) => match seconds_to_wait(&e) {
            Some(seconds) => Ok(Err(DrawOutcome::Wait { seconds, reason: e.to_string() })),
            None => Err(e.to_string()),
        },
    }
}

/// 這個服務現在有哪些模型可以畫圖。空清單代表由服務決定
#[tauri::command]
pub async fn list_image_models(provider: String) -> Result<Vec<ImageModel>, String> {
    let client = {
        let conn = create_connection().map_err(|e| e.to_string())?;
        image_client(&conn, system_store(), &provider)?
    };
    client.models().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn generate_illustration(request: DrawRequest) -> Result<DrawOutcome, String> {
    let images_dir = app_paths::images_dir().map_err(|e| e.to_string())?;
    let client = {
        let conn = create_connection().map_err(|e| e.to_string())?;
        check_request(&conn, &request)?;
        image_client(&conn, system_store(), &request.provider)?
    };
    let seed = Uuid::new_v4().as_u128() as u32 >> 1;
    let started = Instant::now();
    let bytes = match draw(&client, &request, seed).await? {
        Ok(bytes) => bytes,
        Err(wait) => return Ok(wait),
    };
    let elapsed_ms = started.elapsed().as_millis() as i64;
    let conn = create_connection().map_err(|e| e.to_string())?;
    let id = save_draft(&conn, &images_dir, &request, seed, &bytes, elapsed_ms)?;
    find_illustration(&conn, &id).map(|illustration| DrawOutcome::Drawn { illustration: Box::new(illustration) })
}

fn adopt(conn: &Connection, image_ids: &[String]) -> Result<Vec<String>, String> {
    let mut adopted = Vec::new();
    for id in image_ids {
        let changed = conn
            .execute(
                "UPDATE illustration_generations
                 SET status = 'completed', is_confirmed = 1, updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?1 AND status = 'draft' AND deleted_at IS NULL",
                [id],
            )
            .map_err(|e| format!("採用圖片失敗: {}", e))?;
        if changed > 0 {
            adopted.push(id.clone());
        }
    }
    Ok(adopted)
}

/// 採用草稿，之後匯出電子書時會放進去。回傳真的改到的圖片
#[tauri::command]
#[allow(non_snake_case)]
pub async fn adopt_illustrations(imageIds: Vec<String>) -> Result<Vec<String>, String> {
    let conn = create_connection().map_err(|e| format!("資料庫連接失敗: {}", e))?;
    adopt(&conn, &imageIds)
}

#[cfg(test)]
mod tests {
    use super::super::image_record::{project_image_filenames, test_support::*};
    use super::*;
    use crate::services::http::test_server::{reply, serve};
    use crate::services::key_store::memory::MemoryStore;
    use crate::utils::picture::test_pictures::sample;
    use tauri::async_runtime::block_on;

    fn request() -> DrawRequest {
        DrawRequest {
            provider: "openrouter".into(),
            model: Some("x/one".into()),
            description: "海邊的城".into(),
            prompt: "海邊的城, anime".into(),
            project_id: "p1".into(),
            character_id: None,
        }
    }

    fn save(conn: &Connection, dir: &Path, bytes: &[u8]) -> Result<String, String> {
        save_draft(conn, dir, &request(), 7, bytes, 1200)
    }

    #[test]
    fn a_drawing_is_kept_as_a_draft_until_adopted() {
        let (conn, dir) = (test_db(), tempfile::tempdir().unwrap());
        let bytes = sample("png", 30, 20);
        let id = save(&conn, dir.path(), &bytes).unwrap();

        let kept = find_illustration(&conn, &id).unwrap();
        assert_eq!(kept.status, "draft");
        assert_eq!((kept.width, kept.height, kept.seed), (30, 20, Some(7)));
        assert_eq!((kept.provider.as_str(), kept.model.as_str()), ("openrouter", "x/one"));
        assert_eq!((kept.original_prompt.as_str(), kept.enhanced_prompt.as_str()), ("海邊的城", "海邊的城, anime"));
        assert_eq!(kept.file_size_bytes, Some(bytes.len() as i64));
        assert_eq!(kept.image_path, Some(format!("{id}.png")), "副檔名要符合內容");
        assert_eq!(std::fs::read(dir.path().join(format!("{id}.png"))).unwrap(), bytes);
        assert!(project_image_filenames(&conn, "p1").unwrap().is_empty(), "草稿不能自己跑進書裡");

        assert_eq!(adopt(&conn, &[id.clone(), "nope".into()]).unwrap(), [id.clone()]);
        assert_eq!(find_illustration(&conn, &id).unwrap().status, "completed");
        assert_eq!(project_image_filenames(&conn, "p1").unwrap().len(), 1);
        assert!(adopt(&conn, &[id]).unwrap().is_empty());
    }

    #[test]
    fn a_model_nobody_chose_is_recorded_as_such() {
        let (conn, dir) = (test_db(), tempfile::tempdir().unwrap());
        for model in [None, Some(String::new())] {
            let request = DrawRequest { model, ..request() };
            let id = save_draft(&conn, dir.path(), &request, 7, &sample("jpg", 8, 8), 1).unwrap();
            assert_eq!(find_illustration(&conn, &id).unwrap().model, "由服務決定");
        }
    }

    #[test]
    fn a_draft_in_the_trash_is_not_adopted() {
        let (conn, dir) = (test_db(), tempfile::tempdir().unwrap());
        let id = save(&conn, dir.path(), &sample("jpg", 8, 8)).unwrap();
        conn.execute("UPDATE illustration_generations SET deleted_at = CURRENT_TIMESTAMP", []).unwrap();
        assert!(adopt(&conn, &[id]).unwrap().is_empty());
    }

    #[test]
    fn a_picture_survives_when_the_record_cannot_be_written() {
        let (conn, dir) = (test_db(), tempfile::tempdir().unwrap());
        conn.execute_batch("PRAGMA query_only = ON").unwrap();
        let bytes = sample("jpg", 8, 8);
        let error = save(&conn, dir.path(), &bytes).unwrap_err();
        let left = std::fs::read_dir(dir.path()).unwrap().next().unwrap().unwrap().path();
        assert_eq!(std::fs::read(&left).unwrap(), bytes);
        assert!(error.contains(&left.display().to_string()), "要告訴使用者檔案在哪: {}", error);
    }

    #[test]
    fn junk_and_unwritable_folders_leave_nothing_behind() {
        let (conn, dir) = (test_db(), tempfile::tempdir().unwrap());
        assert!(save(&conn, dir.path(), b"<html>quota</html>").is_err());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        assert!(save(&conn, &dir.path().join("missing"), &sample("jpg", 8, 8)).unwrap_err().contains("存不進"));
        let rows: i64 =
            conn.query_row("SELECT COUNT(*) FROM illustration_generations", [], |row| row.get(0)).unwrap();
        assert_eq!(rows, 0);
    }

    #[test]
    fn requests_that_could_not_be_saved_are_stopped_before_paying() {
        let conn = test_db();
        assert!(check_request(&conn, &request()).is_ok());
        for bad in [
            DrawRequest { prompt: "  ".into(), ..request() },
            DrawRequest { description: "\n".into(), ..request() },
            DrawRequest { prompt: "長".repeat(MAX_PROMPT_CHARS + 1), ..request() },
            DrawRequest { project_id: "gone".into(), ..request() },
            DrawRequest { character_id: Some("gone".into()), ..request() },
        ] {
            assert!(check_request(&conn, &bad).is_err(), "{:?}", bad.project_id);
        }
        assert!(check_request(&conn, &DrawRequest { prompt: "長".repeat(MAX_PROMPT_CHARS), ..request() }).is_ok());
    }

    #[test]
    fn being_told_to_wait_is_not_a_failure() {
        let (url, _) = serve(vec![
            reply("402 Payment Required", "Retry-After: 39\r\n", "slow down"),
            reply("500 Internal Server Error", "", "broken"),
            reply("200 OK", "", "picture"),
        ]);
        let client = ImageClient::new(ImageService::PollinationsGuest, None, Some(url)).unwrap();
        match block_on(draw(&client, &request(), 1)).unwrap().unwrap_err() {
            DrawOutcome::Wait { seconds, reason } => assert!(seconds == 39 && reason.contains("slow down")),
            other => panic!("{:?}", other),
        }
        assert!(block_on(draw(&client, &request(), 1)).unwrap_err().contains("broken"));
        assert_eq!(block_on(draw(&client, &request(), 1)).unwrap().unwrap(), b"picture");
    }

    #[test]
    fn a_service_without_a_key_is_refused_except_pollinations() {
        let (conn, store) = (test_db(), MemoryStore::default());
        assert!(image_client(&conn, &store, "pollinations").is_ok());
        for provider in ["gemini", "openrouter"] {
            assert!(image_client(&conn, &store, provider).err().unwrap().contains("金鑰"));
        }
        assert!(image_client(&conn, &store, "dalle").err().unwrap().contains("不支援"));
    }
}
