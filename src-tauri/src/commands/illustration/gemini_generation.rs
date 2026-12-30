use serde_json::Value;
use crate::services::illustration::gemini_image_api::{
    GeminiImageApiService, GeminiImageRequest, GeminiImageConfig
};
use crate::commands::ai_providers::key_for_type;
use crate::database::connection::create_connection;
use crate::services::key_store::system_store;
use crate::utils::storage_handler::StorageHandler;
use crate::utils::db_operations::{IllustrationDbHandler, IllustrationRecord};

/// 免費版用 Gemini 的金鑰，付費版走 OpenRouter
fn image_config(provider: &str) -> Result<GeminiImageConfig, String> {
    let (provider_type, label) = match provider {
        "gemini" => ("gemini", "Gemini"),
        "gemini-flash" => ("openrouter", "OpenRouter"),
        _ => return Err(format!("不支援的 provider: {}", provider)),
    };
    let conn = create_connection().map_err(|e| e.to_string())?;
    let api_key = key_for_type(&conn, system_store(), provider_type)?
        .ok_or_else(|| format!("還沒有設定 {} 的金鑰，請先到 AI 設定新增", label))?;
    Ok(match provider {
        "gemini" => GeminiImageConfig::Free { api_key },
        _ => GeminiImageConfig::Paid { api_key },
    })
}

/// Gemini 插畫生成命令
#[tauri::command]
#[allow(non_snake_case)]
pub async fn generate_gemini_illustration(
    prompt: String,
    provider: String, // "gemini" 或 "gemini-flash"
    width: Option<u32>,
    height: Option<u32>,
    projectId: Option<String>,
    characterId: Option<String>,
    style: Option<String>,
) -> Result<Value, String> {
    if prompt.trim().is_empty() {
        return Err("提示詞不能為空".to_string());
    }
    let config = image_config(&provider)?;

    // 建立 Gemini API 服務
    let service = GeminiImageApiService::new(config)
        .map_err(|e| format!("Gemini API 服務初始化失敗: {}", e))?;

    // 應用風格增強
    let enhanced_prompt = if let Some(ref style_name) = style {
        match style_name.as_str() {
            "anime" => format!("{}, anime style, manga art", prompt),
            "realistic" => format!("{}, photorealistic, high quality", prompt),
            "fantasy" => format!("{}, fantasy art, magical", prompt),
            "watercolor" => format!("{}, watercolor painting style", prompt),
            "digital_art" => format!("{}, digital art, concept art", prompt),
            _ => prompt.clone(),
        }
    } else {
        prompt.clone()
    };

    // 構建 Gemini 請求
    let request = GeminiImageRequest {
        prompt: enhanced_prompt.clone(),
        width: width.or(Some(1024)),
        height: height.or(Some(1024)),
        seed: None,
        negative_prompt: None,
        quality: Some("standard".to_string()),
        style: style.clone(),
        safety_level: Some("block_most".to_string()),
    };

    // 生成圖像
    match service.generate_image(request).await {
        Ok(response) => {
            log::info!("[GeminiGeneration] Gemini 插畫生成成功，耗時: {}ms", response.generation_time_ms);
            
            // 🔧 修復：Gemini圖片直接儲存到最終目錄，避免檔案路徑不一致問題
            let storage_result = StorageHandler::save_to_final(&response.image_data, &response.id)
                .map_err(|e| format!("圖像儲存失敗: {}", e))?;

            if !storage_result.success {
                return Err(storage_result.message);
            }

            log::info!("[GeminiGeneration] ✅ 圖片已直接保存到最終目錄: {}", storage_result.relative_path);

            // 🔧 修復：建立資料庫記錄，使用正確的相對路徑（與實際檔案位置一致）
            let record = IllustrationRecord {
                id: response.id.clone(),
                project_id: projectId.clone(),
                character_id: characterId.clone(),
                original_prompt: prompt,
                enhanced_prompt: enhanced_prompt,
                model: provider.clone(),
                width: width.unwrap_or(1024),
                height: height.unwrap_or(1024),
                local_file_path: storage_result.relative_path.clone(), // 🔧 使用StorageHandler返回的正確相對路徑
                file_size_bytes: storage_result.file_size as i64,
                generation_time_ms: response.generation_time_ms as i32,
            };

            // 儲存到資料庫（使用統一的資料庫處理器）
            let db_result = IllustrationDbHandler::save_illustration_generation(&record);
            if !db_result.success {
                log::error!("[GeminiGeneration] ❌ 資料庫保存失敗: {}", db_result.message);
                log::warn!("[GeminiGeneration] 圖片已保存到檔案系統: {}，但資料庫記錄失敗", storage_result.file_path);
            } else {
                log::info!("[GeminiGeneration] ✅ 資料庫記錄保存成功: {} -> {}", record.id, record.local_file_path);
            }

            Ok(serde_json::json!({
                "success": true,
                "id": response.id,
                "prompt": response.prompt,
                "image_path": storage_result.file_path, // 🔧 統一字段名：與 Pollinations 保持一致
                "image_url": null,
                "parameters": {
                    "model": provider,
                    "width": width.unwrap_or(1024),
                    "height": height.unwrap_or(1024),
                    "style": style
                },
                "file_size_bytes": storage_result.file_size,
                "generation_time_ms": response.generation_time_ms,
                "provider": provider,
                "is_free": provider == "gemini",
                "is_temp": true,
                "project_id": projectId,
                "character_id": characterId,
                "original_prompt": record.original_prompt
            }))
        },
        Err(e) => {
            log::error!("[GeminiGeneration] Gemini 插畫生成失敗: {}", e);
            Err(format!("Gemini 插畫生成失敗: {}", e))
        }
    }
}

