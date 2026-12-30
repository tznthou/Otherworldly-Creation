use rusqlite::OptionalExtension;
use serde_json::Value;
use super::image_record::ImageTable;
use crate::utils::path_utils::{image_path_in, move_file_safe};
use crate::database::connection::create_connection;
use crate::utils::storage_handler::StorageHandler;
use crate::utils::api_handler::{PollinationsApiHandler, ApiGenerationRequest};
use crate::utils::db_operations::{IllustrationDbHandler, IllustrationRecord};

/// 免費插畫生成到臨時目錄 - 供預覽使用
/// 
/// 🔧 重構: 使用統一的 API 處理器，大幅簡化邏輯
#[tauri::command]
#[allow(non_snake_case)]
pub async fn generate_free_illustration_to_temp(
    prompt: String,
    _width: Option<u32>, // 參數保留以維持 API 相容性
    _height: Option<u32>, // 參數保留以維持 API 相容性
    model: Option<String>,
    _seed: Option<u32>, // 參數保留以維持 API 相容性
    enhance: Option<bool>,
    style: Option<String>,
    projectId: Option<String>,
    characterId: Option<String>,
) -> Result<Value, String> {
    log::info!("[TempImageManager] 🎨 免費插畫生成到臨時目錄: {}", prompt);
    
    // 建構 API 請求
    let api_request = ApiGenerationRequest {
        prompt,
        model,
        width: _width,
        height: _height,
        seed: _seed,
        enhance,
        style,
        project_id: projectId,
        character_id: characterId,
    };
    
    // 使用統一的 API 處理器生成圖片
    let api_result = PollinationsApiHandler::generate_with_fallback(api_request.clone()).await;
    
    if !api_result.success {
        let error_msg = api_result.error_message.unwrap_or_else(|| "未知錯誤".to_string());
        log::error!("[TempImageManager] ❌ 生成失敗: {}", error_msg);
        return Err(error_msg);
    }

    // 儲存圖像到臨時目錄
    let temp_path = save_temp_generated_image(&api_result.image_data, &api_result.id)
        .map_err(|e| format!("臨時圖像儲存失敗: {}", e))?;
    
    // 計算檔案大小
    let file_size = api_result.image_data.len() as i64;
    
    log::info!("[TempImageManager] ✅ 免費插畫生成成功，耗時: {}ms", api_result.generation_time_ms);
    
    Ok(serde_json::json!({
        "success": true,
        "id": api_result.id,
        "prompt": api_result.prompt,
        "temp_path": temp_path,
        "image_url": api_result.image_url,
        "parameters": {
            "model": api_result.parameters.model,
            "width": api_result.parameters.width,
            "height": api_result.parameters.height,
            "seed": api_result.parameters.seed,
            "enhance": api_result.parameters.enhance,
            "style": api_result.parameters.style
        },
        "file_size_bytes": file_size,
        "generation_time_ms": api_result.generation_time_ms,
        "provider": "pollinations",
        "is_free": true,
        "is_temp": true,
        "project_id": api_request.project_id,
        "character_id": api_request.character_id,
        "original_prompt": api_request.prompt,
        "fallback_used": api_result.fallback_used
    }))
}

/// 確認保存臨時圖像到正式目錄
#[tauri::command]
pub async fn confirm_temp_image_save(
    temp_image_data: Value
) -> Result<Value, String> {
    log::info!("[TempImageManager] 確認保存臨時圖像");
    
    // 解析臨時圖像數據
    let temp_id = temp_image_data.get("id")
        .and_then(|v| v.as_str())
        .ok_or("缺少圖像 ID")?;
    
    let temp_path = temp_image_data.get("temp_path")
        .and_then(|v| v.as_str())
        .ok_or("缺少臨時路徑")?;
    
    let project_id = temp_image_data.get("project_id")
        .and_then(|v| v.as_str());
    
    let character_id = temp_image_data.get("character_id")
        .and_then(|v| v.as_str());
    
    let original_prompt = temp_image_data.get("original_prompt")
        .and_then(|v| v.as_str())
        .ok_or("缺少原始提示詞")?;
    
    let prompt = temp_image_data.get("prompt")
        .and_then(|v| v.as_str())
        .ok_or("缺少增強提示詞")?;
    
    let parameters = temp_image_data.get("parameters")
        .ok_or("缺少生成參數")?;
    
    let model = parameters.get("model")
        .and_then(|v| v.as_str())
        .ok_or("缺少模型參數")?;
    
    let width = parameters.get("width")
        .and_then(|v| v.as_i64())
        .ok_or("缺少寬度參數")? as i32;
    
    let height = parameters.get("height")
        .and_then(|v| v.as_i64())
        .ok_or("缺少高度參數")? as i32;
    
    let seed = parameters.get("seed")
        .and_then(|v| v.as_i64())
        .map(|s| s as i32);
    
    let enhance = parameters.get("enhance")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    
    let style = parameters.get("style")
        .and_then(|v| v.as_str());
    
    let file_size = temp_image_data.get("file_size_bytes")
        .and_then(|v| v.as_i64())
        .ok_or("缺少檔案大小")?;
    
    let generation_time = temp_image_data.get("generation_time_ms")
        .and_then(|v| v.as_i64())
        .ok_or("缺少生成時間")? as i32;
    
    // 移動臨時圖像到正式目錄
    let final_path = move_temp_to_final_image(temp_path, temp_id)
        .map_err(|e| format!("移動圖像失敗: {}", e))?;
    
    // 保存生成歷史到數據庫
    if let Err(e) = super::free_generation::save_pollinations_history(
        temp_id,
        project_id,
        character_id,
        original_prompt,
        prompt,
        model,
        width,
        height,
        seed,
        enhance,
        style,
        temp_image_data.get("image_url").and_then(|v| v.as_str()),
        &final_path,
        file_size,
        generation_time,
    ) {
        log::warn!("[TempImageManager] 保存生成歷史失敗: {}", e);
        // 不阻斷主流程
    }
    
    Ok(serde_json::json!({
        "success": true,
        "id": temp_id,
        "image_path": final_path,
        "message": "圖像已成功保存"
    }))
}

/// 刪除臨時圖像
#[tauri::command]
pub async fn delete_temp_image(
    temp_path: String
) -> Result<Value, String> {
    StorageHandler::delete_temp_file(&temp_path).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "success": true, "message": "臨時圖像已刪除" }))
}

/// 清理過期的臨時圖像（超過24小時）
/// 
/// 🔧 重構: 使用統一的 StorageHandler，簡化清理邏輯
#[tauri::command]
pub async fn cleanup_expired_temp_images() -> Result<Value, String> {
    log::info!("[TempImageManager] 🧹 開始清理過期的臨時圖像");
    
    match StorageHandler::cleanup_expired_temp_files(24) {
        Ok(cleaned_count) => {
            log::info!("[TempImageManager] ✅ 清理完成，共清理 {} 個過期臨時圖像", cleaned_count);
            
            Ok(serde_json::json!({
                "success": true,
                "cleaned_count": cleaned_count,
                "message": format!("已清理 {} 個過期臨時圖像", cleaned_count)
            }))
        },
        Err(e) => {
            let error_msg = format!("清理過期臨時圖像失敗: {}", e);
            log::error!("[TempImageManager] ❌ {}", error_msg);
            Err(error_msg)
        }
    }
}

// ========================= 臨時圖像輔助函數 =========================

/// 獲取臨時圖像目錄
/// 
/// ⚠️ DEPRECATED: 請使用 crate::utils::path_utils::get_temp_images_dir()
/// 這個函數保留是為了向後相容，但內部已重導向到新的統一路徑系統
pub fn get_temp_images_dir() -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    // 重導向到新的統一路徑系統
    crate::utils::path_utils::get_temp_images_dir()
        .map_err(|e| e.into())
}

/// 儲存生成的圖像到臨時目錄
/// 
/// 🔧 重構: 使用統一的 StorageHandler，提供更好的錯誤處理和一致性
pub fn save_temp_generated_image(image_data: &[u8], image_id: &str) -> Result<String, Box<dyn std::error::Error>> {
    match StorageHandler::save_to_temp(image_data, image_id)? {
        result if result.success => {
            log::info!("[save_temp_generated_image] ✅ {}", result.message);
            Ok(result.file_path)
        },
        result => {
            log::error!("[save_temp_generated_image] ❌ {}", result.message);
            Err(result.message.into())
        }
    }
}

/// 將臨時圖像移動到正式目錄
/// 
/// 🔧 重構: 使用統一的 StorageHandler，提供更一致的處理邏輯
pub fn move_temp_to_final_image(temp_path: &str, image_id: &str) -> Result<String, Box<dyn std::error::Error>> {
    match StorageHandler::move_temp_to_final(temp_path, image_id)? {
        result if result.success => {
            log::info!("[move_temp_to_final] ✅ {}", result.message);
            Ok(result.relative_path)
        },
        result => {
            log::error!("[move_temp_to_final] ❌ {}", result.message);
            Err(result.message.into())
        }
    }
}

/// 優化的圖片生成：直接儲存到最終位置，使用標記系統
#[tauri::command]
#[allow(non_snake_case)]
pub async fn generate_illustration_optimized(
    prompt: String,
    _width: Option<u32>, // 參數保留以維持 API 相容性，但 Pollinations 現在對尺寸參數過敏
    _height: Option<u32>, // 參數保留以維持 API 相容性，但 Pollinations 現在對尺寸參數過敏
    model: Option<String>,
    _seed: Option<u32>, // 參數保留以維持 API 相容性，但實際使用 safe_seed
    enhance: Option<bool>,
    style: Option<String>,
    projectId: Option<String>,
    characterId: Option<String>,
) -> Result<Value, String> {
    log::info!("[OptimizedGenerator] 直接生成圖片到最終位置: {}", prompt);
    
    if prompt.trim().is_empty() {
        return Err("提示詞不能為空".to_string());
    }

    // 使用新的 ApiHandler 進行 API 調用
    let api_request = ApiGenerationRequest {
        prompt: prompt.clone(),
        model,
        width: _width,
        height: _height,
        seed: _seed,
        enhance,
        style: style.clone(),
        project_id: projectId.clone(),
        character_id: characterId.clone(),
    };
    
    let api_result = PollinationsApiHandler::generate_with_fallback(api_request.clone()).await;
    
    if !api_result.success {
        return Err(api_result.error_message.unwrap_or_else(|| "API調用失敗".to_string()));
    }

    // 使用 StorageHandler 儲存到最終目錄
    let storage_result = StorageHandler::save_to_final(&api_result.image_data, &api_result.id)
        .map_err(|e| format!("圖片儲存失敗: {}", e))?;
    
    if !storage_result.success {
        return Err(storage_result.message);
    }

    // 使用新的 DbHandler 儲存到資料庫，標記為未確認
    let db_record = IllustrationRecord {
        id: api_result.id.clone(),
        project_id: projectId.clone(),
        character_id: characterId.clone(),
        original_prompt: prompt.clone(),
        enhanced_prompt: api_result.prompt.clone(),
        model: api_result.parameters.model.clone(),
        width: api_result.parameters.width,
        height: api_result.parameters.height,
        seed: api_result.parameters.seed,
        enhance: api_result.parameters.enhance,
        style_applied: style.clone(),
        image_url: api_result.image_url.clone(),
        local_file_path: storage_result.file_path.clone(),
        file_size_bytes: storage_result.file_size as i64,
        generation_time_ms: api_result.generation_time_ms,
    };
    
    let db_result = IllustrationDbHandler::save_unconfirmed_record(&db_record);
    if !db_result.success {
        log::warn!("[OptimizedGenerator] ⚠️ {}", db_result.message);
        if let Some(details) = &db_result.error_details {
            log::warn!("[OptimizedGenerator] 詳細錯誤: {}", details);
        }
        // 不阻斷主流程
    }

    log::info!("[OptimizedGenerator] ✅ 圖片生成完成: {} bytes, {}ms", 
        storage_result.file_size, api_result.generation_time_ms);

    Ok(serde_json::json!({
        "success": true,
        "id": api_result.id,
        "image_path": storage_result.file_path,
        "image_url": api_result.image_url,
        "is_confirmed": false,
        "file_size_bytes": storage_result.file_size,
        "generation_time_ms": api_result.generation_time_ms,
        "parameters": {
            "model": api_result.parameters.model,
            "width": api_result.parameters.width,
            "height": api_result.parameters.height,
            "enhance": api_result.parameters.enhance,
            "fallback_used": api_result.fallback_used
        },
        "message": "圖片已生成（待確認）"
    }))
}

/// 確認圖片：將is_confirmed標記為true
#[tauri::command]
pub async fn confirm_illustrations(image_ids: Vec<String>) -> Result<Value, String> {
    log::info!("[OptimizedGenerator] 🎯 確認圖片: {:?}", image_ids);
    
    let db_result = IllustrationDbHandler::confirm_illustrations(&image_ids);
    
    if !db_result.success {
        return Err(db_result.message);
    }

    Ok(serde_json::json!({
        "success": true,
        "confirmed_count": db_result.affected_rows,
        "message": db_result.message
    }))
}

/// 加入收藏：將圖片加入收藏並標記為永久保存
/// 如果圖片還是臨時狀態，會先自動確認保存到資料庫
#[tauri::command]
#[allow(non_snake_case)]
pub async fn add_to_collection(imageIds: Vec<String>) -> Result<Value, String> {
    log::info!("[Collection] 🎨 加入收藏: {:?}", imageIds);
    
    // TODO: 處理臨時圖片到收藏的複雜邏輯，目前簡化為基本收藏功能
    let db_result = IllustrationDbHandler::add_to_collection(&imageIds);
    
    if !db_result.success {
        log::warn!("[Collection] ⚠️ 收藏失敗: {}", db_result.message);
        return Err(db_result.message);
    }

    Ok(serde_json::json!({
        "success": true,
        "collected_count": db_result.affected_rows,
        "message": db_result.message
    }))
}

#[derive(Debug, PartialEq)]
enum Collected {
    /// 剛生成、還沒進資料庫的圖
    New,
    /// 畫廊裡已經有，這次標記為收藏
    Marked,
    /// 本來就在收藏裡
    AlreadyCollected,
}

fn collect_image(
    conn: &rusqlite::Connection,
    images_dir: &std::path::Path,
    temp_dir: &std::path::Path,
    data: &Value,
) -> Result<Collected, String> {
    let text = |key: &str| data.get(key).and_then(|v| v.as_str());
    let image_id = text("id").filter(|id| !id.is_empty()).ok_or("圖片資料缺少有效 ID")?;

    let mut known = false;
    for table in ImageTable::ALL {
        let state: Option<(bool, bool)> = conn
            .query_row(
                &format!(
                    "SELECT COALESCE(in_collection, 0), deleted_at IS NOT NULL FROM {} WHERE id = ?1",
                    table.name()
                ),
                [image_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|e| format!("查詢圖片記錄失敗: {}", e))?;
        match state {
            Some((_, true)) => return Err("圖片已刪除，請先從垃圾桶還原".to_string()),
            Some((true, _)) => return Ok(Collected::AlreadyCollected),
            Some((false, _)) => {
                conn.execute(
                    &format!(
                        "UPDATE {} SET in_collection = 1, collected_at = CURRENT_TIMESTAMP, is_confirmed = 1
                         WHERE id = ?1",
                        table.name()
                    ),
                    [image_id],
                )
                .map_err(|e| format!("更新收藏狀態失敗: {}", e))?;
                known = true;
            }
            None => {}
        }
    }
    if known {
        return Ok(Collected::Marked);
    }

    let filename = format!("{}.jpg", image_id);
    let final_file = image_path_in(images_dir, &filename).map_err(|e| e.to_string())?;
    let temp_file = image_path_in(temp_dir, &filename).map_err(|e| e.to_string())?;
    // Gemini 等供應商直接存進正式目錄，Pollinations 先放暫存目錄
    let from_temp = !final_file.is_file();
    if from_temp {
        if !temp_file.is_file() {
            return Err("圖片檔案已經不存在，請重新生成".to_string());
        }
        move_file_safe(&temp_file, &final_file).map_err(|e| e.to_string())?;
    }

    let file_size = std::fs::metadata(&final_file).map(|m| m.len() as i64).unwrap_or(0);
    let prompt = text("original_prompt").unwrap_or("Generated image");
    let inserted = conn.execute(
        "INSERT INTO pollinations_generations (
            id, project_id, character_id, original_prompt, enhanced_prompt, model, width, height,
            local_file_path, file_size_bytes, generation_time_ms, is_confirmed, in_collection,
            collected_at, created_timestamp, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?4, ?5, 1024, 1024, ?6, ?7, 0, 1, 1, CURRENT_TIMESTAMP, ?8, ?9)",
        rusqlite::params![
            image_id,
            text("project_id"),
            text("character_id"),
            prompt,
            text("model").unwrap_or("unknown"),
            filename,
            file_size,
            chrono::Utc::now().timestamp(),
            chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
        ],
    );
    if let Err(e) = inserted {
        if from_temp {
            move_file_safe(&final_file, &temp_file)
                .map_err(|undo| format!("收藏失敗，檔案留在 {}: {}", final_file.display(), undo))?;
        }
        return Err(format!("儲存圖片記錄失敗: {}", e));
    }
    Ok(Collected::New)
}

/// 收藏圖片，還沒進資料庫的會一併建立記錄
#[tauri::command]
#[allow(non_snake_case)]
pub async fn add_to_collection_with_data(imageData: Vec<Value>) -> Result<Value, String> {
    if imageData.is_empty() {
        return Err("沒有提供圖片資料".to_string());
    }
    let conn = create_connection().map_err(|e| format!("資料庫連接失敗: {}", e))?;
    let images_dir = crate::utils::app_paths::images_dir().map_err(|e| e.to_string())?;
    let temp_dir = get_temp_images_dir().map_err(|e| e.to_string())?;

    let (mut new, mut marked, mut skipped) = (0, 0, 0);
    let mut errors = Vec::new();
    for data in &imageData {
        match collect_image(&conn, &images_dir, &temp_dir, data) {
            Ok(Collected::New) => new += 1,
            Ok(Collected::Marked) => marked += 1,
            Ok(Collected::AlreadyCollected) => skipped += 1,
            Err(e) => {
                log::error!("[Collection] 收藏 {:?} 失敗: {}", data.get("id"), e);
                errors.push(e);
            }
        }
    }

    let collected = new + marked;
    let mut parts = Vec::new();
    if collected > 0 {
        parts.push(format!("已收藏 {} 張圖片", collected));
    }
    if skipped > 0 {
        parts.push(format!("{} 張原本就在收藏裡", skipped));
    }
    if let Some(first) = errors.first() {
        parts.push(format!("{} 張失敗: {}", errors.len(), first));
    }
    Ok(serde_json::json!({
        "success": collected > 0 || skipped > 0,
        "collected_count": collected,
        "newly_confirmed_count": new,
        "skipped_duplicates": skipped,
        "error_count": errors.len(),
        "errors": errors,
        "message": parts.join("，"),
    }))
}

#[cfg(test)]
mod tests {
    use super::super::image_record::{project_image_filenames, test_support::*};
    use super::*;

    fn dirs() -> (tempfile::TempDir, std::path::PathBuf, std::path::PathBuf) {
        let root = tempfile::tempdir().unwrap();
        let (images, temp) = (root.path().join("images"), root.path().join("temp"));
        std::fs::create_dir_all(&images).unwrap();
        std::fs::create_dir_all(&temp).unwrap();
        (root, images, temp)
    }

    fn data(id: &str, project: &str) -> Value {
        serde_json::json!({ "id": id, "project_id": project, "original_prompt": "城", "model": "flux" })
    }

    #[test]
    fn collects_from_temp_and_from_final_directory() {
        let conn = test_db();
        let (_root, images, temp) = dirs();
        std::fs::write(temp.join("a.jpg"), b"a").unwrap();
        std::fs::write(images.join("b.jpg"), b"b").unwrap();

        for id in ["a", "b"] {
            assert_eq!(collect_image(&conn, &images, &temp, &data(id, "p1")), Ok(Collected::New));
            assert_eq!(
                collect_image(&conn, &images, &temp, &data(id, "p1")),
                Ok(Collected::AlreadyCollected)
            );
            assert_eq!(std::fs::read(images.join(format!("{id}.jpg"))).unwrap(), id.as_bytes());
        }
        assert!(!temp.join("a.jpg").exists());
        assert_eq!(project_image_filenames(&conn, "p1").unwrap().len(), 2, "收藏的圖要能匯出");
    }

    #[test]
    fn marks_existing_images_in_either_table() {
        let conn = test_db();
        let (_root, images, temp) = dirs();
        for table in ImageTable::ALL {
            insert_image(&conn, table, table.name(), "p1", Some("x.jpg"));
            let image = data(table.name(), "p1");
            assert_eq!(collect_image(&conn, &images, &temp, &image), Ok(Collected::Marked));
            assert_eq!(collect_image(&conn, &images, &temp, &image), Ok(Collected::AlreadyCollected));
        }
    }

    #[test]
    fn failure_keeps_the_generated_file() {
        let conn = test_db();
        let (_root, images, temp) = dirs();
        std::fs::write(temp.join("a.jpg"), b"a").unwrap();
        conn.execute_batch("PRAGMA query_only = ON").unwrap();

        assert!(collect_image(&conn, &images, &temp, &data("a", "p1")).is_err());

        assert_eq!(std::fs::read(temp.join("a.jpg")).unwrap(), b"a");
        assert!(!images.join("a.jpg").exists());
    }

    #[test]
    fn refuses_missing_files_bad_ids_and_trashed_images() {
        let conn = test_db();
        let (_root, images, temp) = dirs();
        for id in ["", "gone", "../a", "/etc/passwd"] {
            assert!(collect_image(&conn, &images, &temp, &data(id, "p1")).is_err(), "{:?}", id);
        }
        insert_image(&conn, ImageTable::Pollinations, "t", "p1", Some("t.jpg"));
        conn.execute("UPDATE pollinations_generations SET deleted_at = CURRENT_TIMESTAMP", []).unwrap();
        assert!(collect_image(&conn, &images, &temp, &data("t", "p1")).is_err());
    }
}
