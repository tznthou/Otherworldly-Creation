use std::time::Duration;

use anyhow::{anyhow, Result};
use async_trait::async_trait;
use reqwest::{Client, RequestBuilder};
use serde::Deserialize;

use super::chat::{ChatRequest, ChatResponse};
use super::r#trait::{length_limit, AIGenerationRequest, AIGenerationResponse, AIProvider, ModelInfo, ProviderConfig};
use super::request::send;
use super::security::validate;
use crate::services::http;

pub(super) const OFFICIAL: &str = "https://api.openai.com/v1";
const TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Deserialize)]
struct ModelList {
    data: Vec<Model>,
}

#[derive(Deserialize)]
struct Model {
    id: String,
}

/// OpenAI 與所有相容的服務
pub struct OpenAIProvider {
    api_key: String,
    endpoint: String,
    client: Client,
}

impl OpenAIProvider {
    pub fn new(config: &ProviderConfig) -> Result<Self> {
        Ok(Self {
            api_key: config.required_key("OpenAI")?,
            endpoint: config.address(OFFICIAL),
            client: http::client(TIMEOUT).map_err(|e| anyhow!(e))?,
        })
    }

    async fn call<T: serde::de::DeserializeOwned>(&self, request: RequestBuilder) -> Result<T> {
        send("OpenAI", request.bearer_auth(&self.api_key), Some(&self.api_key)).await
    }
}

/// 清單裡混著語音、圖片和向量模型，它們寫不了故事
fn can_write(model: &str) -> bool {
    let name = model.to_lowercase();
    ![
        "embed", "whisper", "tts", "dall-e", "image", "audio", "realtime", "transcribe", "moderation", "sora",
        "babbage", "davinci", "rerank",
    ]
    .iter()
    .any(|part| name.contains(part))
}

#[async_trait]
impl AIProvider for OpenAIProvider {
    async fn get_models(&self) -> Result<Vec<ModelInfo>> {
        let list: ModelList = self.call(self.client.get(format!("{}/models", self.endpoint))).await?;
        let mut models: Vec<_> =
            list.data.into_iter().filter(|model| can_write(&model.id)).map(|model| ModelInfo::new(model.id.clone(), model.id)).collect();
        models.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(models)
    }

    async fn generate_text(&self, request: AIGenerationRequest) -> Result<AIGenerationResponse> {
        validate(&request)?;
        let limit = Some(length_limit(&request.model, request.params.max_tokens));
        let mut body = ChatRequest::new(request.model.clone(), &request);
        // 官方的新模型只認 max_completion_tokens，相容服務多半只認 max_tokens
        if self.endpoint == OFFICIAL {
            body.max_completion_tokens = limit;
        } else {
            body.max_tokens = limit;
        }
        let reply: ChatResponse =
            self.call(self.client.post(format!("{}/chat/completions", self.endpoint)).json(&body)).await?;
        reply.into_generation(request.model)
    }
}

#[cfg(test)]
mod tests {
    use super::can_write;

    #[test]
    fn only_models_that_write_are_listed() {
        for model in ["gpt-4o", "o3-mini", "deepseek-chat", "llama-3.3-70b"] {
            assert!(can_write(model), "{}", model);
        }
        for model in ["text-embedding-3-small", "whisper-1", "gpt-4o-mini-tts", "gpt-image-1", "dall-e-3", "gpt-4o-realtime-preview"] {
            assert!(!can_write(model), "{}", model);
        }
    }
}
