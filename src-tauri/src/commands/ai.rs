use crate::services::ollama::get_ollama_service;
use serde::{Deserialize, Serialize};
use tauri::command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ServiceStatus {
    pub service: ServiceInfo,
    pub models: ModelsInfo,
    pub last_checked: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ServiceInfo {
    pub available: bool,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ModelsInfo {
    pub count: usize,
    pub list: Vec<String>,
}

/// 檢查 Ollama 服務是否可用
#[command]
pub async fn check_ollama_service() -> Result<bool, String> {
    log::info!("=== Tauri Command: 檢查 Ollama 服務 ===");
    
    let ollama_service = get_ollama_service();
    let service = ollama_service.lock().await;
    let result = service.check_service_availability().await;
    
    log::info!("Tauri: Ollama 服務檢查結果: {:?}", result);
    
    Ok(result.available)
}

/// 獲取詳細的服務狀態
#[command]
pub async fn get_service_status() -> Result<ServiceStatus, String> {
    log::info!("=== 開始獲取服務狀態 ===");
    
    let ollama_service = get_ollama_service();
    let service = ollama_service.lock().await;
    let service_check = service.check_service_availability().await;
    let models_result = service.list_models().await;
    
    let service_info = ServiceInfo {
        available: service_check.available,
        version: service_check.version,
        error: service_check.error,
    };
    
    let models_info = ModelsInfo {
        count: if models_result.success { models_result.models.len() } else { 0 },
        list: if models_result.success {
            models_result.models.iter().map(|m| m.name.clone()).collect()
        } else {
            vec![]
        },
    };
    
    let status = ServiceStatus {
        service: service_info,
        models: models_info,
        last_checked: chrono::Utc::now().to_rfc3339(),
    };
    
    log::info!("服務狀態: {:?}", status);
    Ok(status)
}

/// 獲取模型列表
#[command]
pub async fn list_models() -> Result<Vec<String>, String> {
    log::info!("=== 開始獲取模型列表 ===");
    
    let ollama_service = get_ollama_service();
    let service = ollama_service.lock().await;
    let result = service.list_models().await;
    log::info!("模型列表結果: {:?}", result);
    
    if result.success {
        let model_names: Vec<String> = result.models.iter().map(|model| model.name.clone()).collect();
        log::info!("可用模型: {:?}", model_names);
        log::info!("模型數量: {}", model_names.len());
        Ok(model_names)
    } else {
        log::error!("獲取模型列表失敗: {:?}", result.error);
        Ok(vec![])
    }
}

/// 獲取詳細的模型資訊
#[command]
pub async fn get_models_info() -> Result<crate::services::ollama::ModelsResult, String> {
    log::info!("=== 開始獲取詳細模型資訊 ===");
    
    let ollama_service = get_ollama_service();
    let service = ollama_service.lock().await;
    let result = service.list_models().await;
    log::info!("詳細模型資訊: {:?}", result);
    Ok(result)
}

/// 檢查特定模型是否可用
#[command]
pub async fn check_model_availability(model_name: String) -> Result<crate::services::ollama::ModelAvailability, String> {
    let ollama_service = get_ollama_service();
    let service = ollama_service.lock().await;
    let result = service.check_model_availability(&model_name).await;
    Ok(result)
}
