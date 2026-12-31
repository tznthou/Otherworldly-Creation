use anyhow::{anyhow, Result};
use async_trait::async_trait;

use super::{claude, gemini, ollama, openai, openrouter};
use crate::services::http::site_of;

/// AI 生成參數
#[derive(Debug, Clone)]
pub struct AIGenerationParams {
    pub temperature: f64,
    /// 正文的長度上限。會先思考的模型，由各家服務另外加上思考的額度
    pub max_tokens: i32,
    pub top_p: Option<f64>,
    pub presence_penalty: Option<f64>,
}

impl Default for AIGenerationParams {
    fn default() -> Self {
        Self { temperature: 0.7, max_tokens: 2000, top_p: Some(0.9), presence_penalty: Some(0.0) }
    }
}

/// AI 生成請求
#[derive(Debug, Clone)]
pub struct AIGenerationRequest {
    pub model: String,
    pub prompt: String,
    pub system_prompt: Option<String>,
    pub params: AIGenerationParams,
}

/// AI 生成響應
#[derive(Debug, Clone)]
pub struct AIGenerationResponse {
    pub text: String,
    pub model: String,
    pub usage: Option<AIUsageInfo>,
}

/// AI 使用統計
#[derive(Debug, Clone)]
pub struct AIUsageInfo {
    pub prompt_tokens: Option<i32>,
    pub completion_tokens: Option<i32>,
    pub total_tokens: Option<i32>,
}

/// 模型資訊
#[derive(Debug, Clone)]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
}

impl ModelInfo {
    pub fn new(id: impl Into<String>, name: impl Into<String>) -> Self {
        Self { id: id.into(), name: name.into(), description: None }
    }
}

/// AI 提供者配置。帶著金鑰，所以不能印出來也不能序列化。
#[derive(Clone)]
pub struct ProviderConfig {
    pub provider_type: String,
    pub api_key: Option<String>,
    pub endpoint: Option<String>,
    pub is_enabled: bool,
}

impl ProviderConfig {
    pub(super) fn required_key(&self, service: &str) -> Result<String> {
        self.api_key
            .clone()
            .filter(|key| !key.trim().is_empty())
            .ok_or_else(|| anyhow!("{} 還沒有設定金鑰，請先到 AI 設定填寫", service))
    }

    pub(super) fn address(&self, default: &str) -> String {
        self.endpoint.clone().unwrap_or_else(|| default.to_string())
    }
}

/// AI 提供者統一介面
#[async_trait]
pub trait AIProvider: Send + Sync {
    /// 取得可用模型。金鑰錯誤或連不上時要回報錯誤，不能拿舊清單充數
    async fn get_models(&self) -> Result<Vec<ModelInfo>>;

    /// 生成文本
    async fn generate_text(&self, request: AIGenerationRequest) -> Result<AIGenerationResponse>;
}

pub const SUPPORTED_PROVIDERS: [&str; 5] = ["ollama", "openai", "gemini", "claude", "openrouter"];

fn official_address(provider_type: &str) -> &str {
    match provider_type {
        "ollama" => ollama::OFFICIAL,
        "openai" => openai::OFFICIAL,
        "gemini" => gemini::OFFICIAL,
        "claude" => claude::OFFICIAL,
        "openrouter" => openrouter::OFFICIAL,
        // 不支援的服務連不出去，名稱本身就夠分辨
        other => other,
    }
}

/// 金鑰會送去哪裡，不含路徑。沒有填位址的，就是那個服務的官方位址
pub fn destination(provider_type: &str, endpoint: Option<&str>) -> String {
    let typed = endpoint.map(str::trim).filter(|text| !text.is_empty());
    site_of(typed.unwrap_or_else(|| official_address(provider_type)))
}

pub fn create_provider(config: &ProviderConfig) -> Result<Box<dyn AIProvider>> {
    Ok(match config.provider_type.as_str() {
        "ollama" => Box::new(ollama::OllamaProvider::new(config)?),
        "openai" => Box::new(openai::OpenAIProvider::new(config)?),
        "gemini" => Box::new(gemini::GeminiProvider::new(config)?),
        "claude" => Box::new(claude::ClaudeProvider::new(config)?),
        "openrouter" => Box::new(openrouter::OpenRouterProvider::new(config)?),
        other => return Err(anyhow!("不支援的 AI 提供者類型: {}", other)),
    })
}

/// 會先思考的模型，思考過程也算在長度上限裡。不多留額度，常常一個字都還沒寫就被截斷。
const THINKING_ALLOWANCE: i32 = 8000;

pub(super) fn length_limit(model: &str, story_length: i32) -> i32 {
    if thinks_first(model) {
        story_length + THINKING_ALLOWANCE
    } else {
        story_length
    }
}

fn thinks_first(model: &str) -> bool {
    let name = model.rsplit('/').next().unwrap_or(model).to_lowercase();
    let known_thinker = ["gpt-oss", "think", "reason", "deepseek-r", "qwq", "qwen3", "magistral", "grok-4"]
        .iter()
        .any(|part| name.contains(part));
    let newer_gemini = name.starts_with("gemini-") && !name.starts_with("gemini-1") && !name.starts_with("gemini-2.0");
    known_thinker || newer_gemini || super::chat::is_openai_reasoning_model(&name) || claude::thinks_by_default(&name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn thinking_models_get_room_to_think() {
        for model in [
            "gpt-5", "o3", "openai/gpt-oss-20b", "gemini-2.5-pro", "google/gemini-3-pro", "claude-opus-5-6",
            "anthropic/claude-haiku-5-5", "deepseek/deepseek-r1", "qwen3:8b", "x-ai/grok-4",
        ] {
            assert_eq!(length_limit(model, 600), 8600, "{}", model);
        }
        for model in ["gpt-4o", "gemini-1.5-pro", "claude-haiku-4-5", "claude-3-opus", "llama3.2", "gemma3"] {
            assert_eq!(length_limit(model, 600), 600, "{}", model);
        }
    }

    /// 金鑰的帳號名稱靠這個分辨是給誰的，寫錯就會把一家的金鑰給另一家
    #[test]
    fn each_service_has_its_own_destination() {
        for (provider_type, official) in [
            ("ollama", "http://127.0.0.1:11434"),
            ("openai", "https://api.openai.com"),
            ("gemini", "https://generativelanguage.googleapis.com"),
            ("claude", "https://api.anthropic.com"),
            ("openrouter", "https://openrouter.ai"),
        ] {
            assert_eq!(destination(provider_type, None), official);
            assert_eq!(destination(provider_type, Some("https://mine.example/v1")), "https://mine.example");
        }
    }

    #[test]
    fn every_listed_service_can_be_created() {
        for provider_type in SUPPORTED_PROVIDERS {
            let config = ProviderConfig {
                provider_type: provider_type.to_string(),
                api_key: Some("fake".into()),
                endpoint: None,
                is_enabled: true,
            };
            assert!(create_provider(&config).is_ok(), "{}", provider_type);
            let without_key = create_provider(&ProviderConfig { api_key: Some(" ".into()), ..config });
            assert_eq!(without_key.is_ok(), provider_type == "ollama");
        }
    }
}
