use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use crate::services::http;
use anyhow::{Result, anyhow};

#[derive(Debug, Serialize, Deserialize)]
pub struct OllamaModel {
    pub name: String,
    pub size: u64,
    pub digest: String,
    pub modified_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct OllamaResponse {
    pub models: Vec<OllamaModel>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct OllamaVersionResponse {
    pub version: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ServiceStatus {
    pub available: bool,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ModelsResult {
    pub success: bool,
    pub models: Vec<ModelInfo>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ModelInfo {
    pub name: String,
    pub size: u64,
    pub modified_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ModelAvailability {
    pub available: bool,
    pub error: Option<String>,
}

pub struct OllamaService {
    client: Client,
    base_url: String,
    timeout: Duration,
}

impl OllamaService {
    pub fn new() -> Self {
        let client = http::client(Duration::from_secs(400)).expect("建立 HTTP 客戶端失敗");
        
        Self {
            client,
            base_url: "http://127.0.0.1:11434".to_string(),
            timeout: Duration::from_secs(300),  // API 呼叫 timeout 設為 5 分鐘
        }
    }

    /// 檢查 Ollama 服務是否可用
    pub async fn check_service_availability(&self) -> ServiceStatus {
        log::info!("[OllamaService] 開始檢查服務可用性...");
        
        match self.make_get_request::<OllamaVersionResponse>("/api/version").await {
            Ok(version_response) => {
                log::info!("[OllamaService] 服務檢查成功，版本: {}", version_response.version);
                ServiceStatus {
                    available: true,
                    version: Some(version_response.version),
                    error: None,
                }
            }
            Err(e) => {
                let error_msg = e.to_string();
                log::warn!("[OllamaService] 服務檢查失敗: {}", error_msg);
                
                let error_description = if error_msg.contains("連不上伺服器") {
                    "Ollama 服務未啟動，請執行 ollama serve".to_string()
                } else if error_msg.contains("逾時") {
                    "Ollama 服務響應超時".to_string()
                } else {
                    error_msg
                };

                ServiceStatus {
                    available: false,
                    version: None,
                    error: Some(error_description),
                }
            }
        }
    }

    /// 獲取可用模型列表
    pub async fn list_models(&self) -> ModelsResult {
        log::info!("[OllamaService] 獲取模型列表...");
        
        match self.make_get_request::<OllamaResponse>("/api/tags").await {
            Ok(response) => {
                let models: Vec<ModelInfo> = response.models.into_iter().map(|model| {
                    ModelInfo {
                        name: model.name,
                        size: model.size,
                        modified_at: model.modified_at,
                    }
                }).collect();

                log::info!("[OllamaService] 獲取到 {} 個模型", models.len());
                ModelsResult {
                    success: true,
                    models,
                    error: None,
                }
            }
            Err(e) => {
                let error_msg = e.to_string();
                log::error!("[OllamaService] 獲取模型失敗: {}", error_msg);
                
                let error_description = if error_msg.contains("連不上伺服器") {
                    "Ollama 服務未啟動".to_string()
                } else {
                    format!("獲取模型列表失敗: {}", error_msg)
                };

                ModelsResult {
                    success: false,
                    models: vec![],
                    error: Some(error_description),
                }
            }
        }
    }

    /// 檢查特定模型是否可用
    pub async fn check_model_availability(&self, model_name: &str) -> ModelAvailability {
        let models_result = self.list_models().await;
        
        if !models_result.success {
            return ModelAvailability {
                available: false,
                error: models_result.error,
            };
        }
        
        let model_exists = models_result.models.iter().any(|model| model.name == model_name);
        
        ModelAvailability {
            available: model_exists,
            error: if model_exists {
                None
            } else {
                Some(format!("模型 {} 不存在", model_name))
            },
        }
    }

    /// 發送 GET 請求
    async fn make_get_request<T>(&self, endpoint: &str) -> Result<T>
    where
        T: for<'de> Deserialize<'de>,
    {
        let url = format!("{}{}", self.base_url, endpoint);
        let request = self.client
            .get(&url)
            .timeout(self.timeout);
        let (status, response_body) = http::exchange(request).await.map_err(|e| anyhow!(e))?;

        if status.is_success() {
            http::parse_json(&response_body).map_err(|e| anyhow!(e))
        } else {
            Err(anyhow!("Ollama 錯誤 {}: {}", status, http::error_excerpt(&response_body, None)))
        }
    }
}

// 全域配置
use std::sync::Arc;
use tokio::sync::Mutex;
use std::sync::LazyLock;

static OLLAMA_SERVICE: LazyLock<Arc<Mutex<OllamaService>>> = LazyLock::new(|| {
    Arc::new(Mutex::new(OllamaService::new()))
});

pub fn get_ollama_service() -> Arc<Mutex<OllamaService>> {
    OLLAMA_SERVICE.clone()
}
