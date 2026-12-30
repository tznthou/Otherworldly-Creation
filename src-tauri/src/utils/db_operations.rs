//! 資料庫操作統一管理模組
//! 
//! 🎯 目標：統一處理 AI 插畫相關的資料庫操作
//! 📊 包含：插畫記錄保存、確認、收藏、清理等操作
//! 🔧 優勢：減少重複代碼、統一錯誤處理、提升可維護性

use std::error::Error;
use crate::database::connection::create_connection;
use log::{info, error};
use chrono::Local;

/// AI 插畫記錄資料結構
#[derive(Debug, Clone)]
pub struct IllustrationRecord {
    pub id: String,
    pub project_id: Option<String>,
    pub character_id: Option<String>,
    pub original_prompt: String,
    pub enhanced_prompt: String,
    pub model: String,
    pub width: u32,
    pub height: u32,
    pub local_file_path: String,
    pub file_size_bytes: i64,
    pub generation_time_ms: i32,
}

/// 資料庫操作結果
#[derive(Debug, Clone)]
pub struct DatabaseResult {
    pub success: bool,
    pub affected_rows: usize,
    pub message: String,
}

impl DatabaseResult {
    pub fn success(affected_rows: usize, message: String) -> Self {
        Self {
            success: true,
            affected_rows,
            message,
        }
    }

    pub fn error(message: String, details: Option<String>) -> Self {
        Self {
            success: false,
            affected_rows: 0,
            message: match details {
                Some(details) => format!("{}: {}", message, details),
                None => message,
            },
        }
    }
}

/// AI 插畫資料庫操作處理器
pub struct IllustrationDbHandler;

impl IllustrationDbHandler {
    /// 保存插畫生成記錄到統一表格
    pub fn save_illustration_generation(record: &IllustrationRecord) -> DatabaseResult {
        let result = Self::internal_save_illustration_generation(record);
        
        match result {
            Ok(()) => {
                info!("✅ 已保存插畫生成記錄: {}", record.id);
                DatabaseResult::success(1, format!("插畫記錄已保存: {}", record.id))
            }
            Err(e) => {
                error!("❌ 保存插畫記錄失敗: {}", e);
                DatabaseResult::error(
                    "保存插畫記錄失敗".to_string(),
                    Some(e.to_string())
                )
            }
        }
    }

    /// 內部方法：寫入 illustration_generations 表
    fn internal_save_illustration_generation(record: &IllustrationRecord) -> Result<(), Box<dyn Error>> {
        let conn = create_connection()?;
        
        let local_time = Local::now();
        let formatted_time = local_time.format("%Y-%m-%d %H:%M:%S").to_string();
        
        log::info!("[DB] 保存到 illustration_generations 表: {} 時間: {}", record.id, formatted_time);
        
        conn.execute(
            "INSERT INTO illustration_generations (
                id, project_id, character_id, 
                scene_description, translated_prompt,
                api_provider, api_model, image_url,
                image_size, file_size, generation_time_ms,
                status, created_at, is_confirmed, in_collection
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1, 0
            )",
            rusqlite::params![
                record.id,
                record.project_id.as_deref(),
                record.character_id.as_deref(),
                record.original_prompt,          // scene_description
                record.enhanced_prompt,          // translated_prompt
                record.model,                    // api_provider (gemini/gemini-flash)
                record.model,                    // api_model
                record.local_file_path,          // 使用本地路徑作為 image_url
                format!("{}x{}", record.width, record.height),  // image_size
                record.file_size_bytes,
                record.generation_time_ms,
                "completed",                     // status
                formatted_time
            ],
        )?;
        
        Ok(())
    }

    /// 確認插畫（將 is_confirmed 設為 true）
    pub fn confirm_illustrations(image_ids: &[String]) -> DatabaseResult {
        if image_ids.is_empty() {
            return DatabaseResult::error(
                "沒有提供圖片ID".to_string(),
                Some("image_ids 參數為空".to_string())
            );
        }

        let result = Self::internal_confirm_illustrations(image_ids);
        
        match result {
            Ok(updated_count) => {
                info!("✅ 已確認 {} 張插畫", updated_count);
                DatabaseResult::success(
                    updated_count,
                    format!("已確認 {} 張插畫", updated_count)
                )
            }
            Err(e) => {
                error!("❌ 確認插畫失敗: {}", e);
                DatabaseResult::error(
                    "確認插畫失敗".to_string(),
                    Some(e.to_string())
                )
            }
        }
    }

    /// 內部確認方法
    fn internal_confirm_illustrations(image_ids: &[String]) -> Result<usize, Box<dyn Error>> {
        let conn = create_connection()?;
        
        // 構建 IN 子句的佔位符
        let placeholders: Vec<&str> = image_ids.iter().map(|_| "?").collect();
        let in_clause = placeholders.join(",");
        
        let mut stmt = conn.prepare(&format!(
            "UPDATE pollinations_generations SET is_confirmed = 1 WHERE id IN ({})",
            in_clause
        ))?;
        
        let updated_count = stmt.execute(rusqlite::params_from_iter(image_ids.iter()))?;
        
        Ok(updated_count)
    }

}