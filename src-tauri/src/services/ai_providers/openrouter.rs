use std::time::Duration;

use anyhow::{anyhow, Result};
use async_trait::async_trait;
use reqwest::{Client, RequestBuilder};
use serde::Deserialize;

use super::chat::{ChatRequest, ChatResponse};
use super::r#trait::{length_limit, AIGenerationRequest, AIGenerationResponse, AIProvider, ModelInfo, ProviderConfig};
use super::request::{is_missing_endpoint, send};
use super::security::validate;
use crate::services::http;

pub(super) const OFFICIAL: &str = "https://openrouter.ai/api/v1";
const TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Deserialize)]
struct ModelList {
    data: Vec<Model>,
}

#[derive(Deserialize)]
struct Model {
    id: String,
    name: Option<String>,
    description: Option<String>,
}

pub struct OpenRouterProvider {
    api_key: String,
    endpoint: String,
    client: Client,
}

impl OpenRouterProvider {
    pub fn new(config: &ProviderConfig) -> Result<Self> {
        Ok(Self {
            api_key: config.required_key("OpenRouter")?,
            endpoint: config.address(OFFICIAL),
            client: http::client(TIMEOUT).map_err(|e| anyhow!(e))?,
        })
    }

    async fn call<T: serde::de::DeserializeOwned>(&self, request: RequestBuilder) -> Result<T> {
        send("OpenRouter", request.bearer_auth(&self.api_key), Some(&self.api_key)).await
    }
}

/// OpenRouter 的模型名稱要帶供應商，例如 `openai/gpt-4o`。舊設定可能沒有。
fn full_model_id(model: &str) -> String {
    let vendor = match model {
        _ if model.contains('/') => return model.to_string(),
        _ if model.starts_with("gpt-") || super::chat::is_openai_reasoning_model(model) => "openai",
        _ if model.starts_with("claude-") => "anthropic",
        _ if model.starts_with("gemini-") => "google",
        _ if model.starts_with("llama") => "meta-llama",
        _ if model.starts_with("mixtral") => "mistralai",
        _ => return model.to_string(),
    };
    format!("{}/{}", vendor, model)
}

#[async_trait]
impl AIProvider for OpenRouterProvider {
    async fn get_models(&self) -> Result<Vec<ModelInfo>> {
        // 模型清單不用金鑰就能讀，填錯金鑰也看不出來，所以另外查一次金鑰
        if let Err(error) = self.call::<serde_json::Value>(self.client.get(format!("{}/key", self.endpoint))).await {
            if !is_missing_endpoint(&error) {
                return Err(error);
            }
        }
        let list: ModelList = self.call(self.client.get(format!("{}/models", self.endpoint))).await?;
        Ok(list
            .data
            .into_iter()
            .map(|model| ModelInfo {
                name: model.name.unwrap_or_else(|| model.id.clone()),
                id: model.id,
                description: model.description,
            })
            .collect())
    }

    async fn generate_text(&self, request: AIGenerationRequest) -> Result<AIGenerationResponse> {
        validate(&request)?;
        let model = full_model_id(&request.model);
        let mut body = ChatRequest::new(model.clone(), &request);
        body.max_tokens = Some(length_limit(&model, request.params.max_tokens));
        let reply: ChatResponse = self
            .call(
                self.client
                    .post(format!("{}/chat/completions", self.endpoint))
                    .header("HTTP-Referer", "https://genesis-chronicle.app")
                    .header("X-Title", "Genesis Chronicle")
                    .json(&body),
            )
            .await?;
        reply.into_generation(model)
    }
}

#[cfg(test)]
mod tests {
    use super::full_model_id;

    #[test]
    fn short_model_names_get_their_vendor() {
        assert_eq!(full_model_id("gpt-4o"), "openai/gpt-4o");
        assert_eq!(full_model_id("o3-mini"), "openai/o3-mini");
        assert_eq!(full_model_id("claude-sonnet-5-6"), "anthropic/claude-sonnet-5-6");
        assert_eq!(full_model_id("gemini-2.5-pro"), "google/gemini-2.5-pro");
        assert_eq!(full_model_id("llama-3.3-70b"), "meta-llama/llama-3.3-70b");
        assert_eq!(full_model_id("mixtral-8x7b"), "mistralai/mixtral-8x7b");
        assert_eq!(full_model_id("x-ai/grok-4"), "x-ai/grok-4");
        assert_eq!(full_model_id("mystery"), "mystery");
    }
}
