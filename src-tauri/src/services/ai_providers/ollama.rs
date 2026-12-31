use std::time::Duration;

use anyhow::{anyhow, Result};
use async_trait::async_trait;
use reqwest::Client;
use serde::{Deserialize, Serialize};

use super::r#trait::{
    length_limit, AIGenerationRequest, AIGenerationResponse, AIProvider, AIUsageInfo, ModelInfo, ProviderConfig,
};
use super::request::send;
use super::security::validate;
use super::story_text::{story_text, Ending};
use crate::services::http;

pub(super) const OFFICIAL: &str = "http://127.0.0.1:11434";
/// 本機模型第一次要載入，又可能只靠 CPU，要給它時間
const TIMEOUT: Duration = Duration::from_secs(600);
const LIST_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Serialize)]
struct GenerateRequest {
    model: String,
    prompt: String,
    stream: bool,
    /// 寫故事不需要長時間思考，本機跑起來會多等好幾分鐘
    think: bool,
    options: Options,
}

#[derive(Serialize)]
struct Options {
    temperature: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    top_p: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    presence_penalty: Option<f64>,
    num_predict: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    num_ctx: Option<usize>,
}

#[derive(Deserialize)]
struct GenerateResponse {
    #[serde(default)]
    response: String,
    done_reason: Option<String>,
    prompt_eval_count: Option<i32>,
    eval_count: Option<i32>,
}

#[derive(Deserialize)]
struct ModelList {
    models: Vec<Model>,
}

#[derive(Deserialize)]
struct Model {
    name: String,
}

pub struct OllamaProvider {
    endpoint: String,
    client: Client,
}

impl OllamaProvider {
    pub fn new(config: &ProviderConfig) -> Result<Self> {
        Ok(Self {
            // localhost 在部分系統會先解析成 IPv6，而 Ollama 只聽 IPv4
            endpoint: config.address(OFFICIAL).replace("://localhost", "://127.0.0.1"),
            client: http::client(TIMEOUT).map_err(|e| anyhow!(e))?,
        })
    }
}

async fn call<T: serde::de::DeserializeOwned>(request: reqwest::RequestBuilder) -> Result<T> {
    send("Ollama", request, None).await.map_err(|error| {
        if error.to_string().contains("連不上伺服器") {
            anyhow!("連不上 Ollama，請確認它已經開啟，位址也正確")
        } else {
            error
        }
    })
}

/// Ollama 的記憶長度預設很短，提示詞超過時會悄悄丟掉前面，模型就看不到故事。
/// 用得到才調大，並固定在幾個級距，免得每次都重新載入模型。
fn context_size(prompt: &str, reply_limit: i32) -> Option<usize> {
    const DEFAULT: usize = 2048;
    let needed = prompt.chars().count() * 6 / 5 + reply_limit.max(0) as usize;
    if needed <= DEFAULT {
        return None;
    }
    [4096, 8192, 16384, 32768].into_iter().find(|size| needed <= *size).or(Some(32768))
}

/// 關掉思考後，只有這個系列還是會想
fn reply_limit(model: &str, story_length: i32) -> i32 {
    if model.contains("gpt-oss") {
        length_limit(model, story_length)
    } else {
        story_length
    }
}

#[async_trait]
impl AIProvider for OllamaProvider {
    async fn get_models(&self) -> Result<Vec<ModelInfo>> {
        let request = self.client.get(format!("{}/api/tags", self.endpoint)).timeout(LIST_TIMEOUT);
        let list: ModelList = call(request).await?;
        Ok(list.models.into_iter().map(|model| ModelInfo::new(model.name.clone(), model.name)).collect())
    }

    async fn generate_text(&self, request: AIGenerationRequest) -> Result<AIGenerationResponse> {
        validate(&request)?;
        let prompt = match &request.system_prompt {
            Some(system) => format!("{}\n\n{}", system, request.prompt),
            None => request.prompt.clone(),
        };
        let num_predict = reply_limit(&request.model, request.params.max_tokens);
        let body = GenerateRequest {
            model: request.model.clone(),
            stream: false,
            think: false,
            options: Options {
                temperature: request.params.temperature,
                top_p: request.params.top_p,
                presence_penalty: request.params.presence_penalty,
                num_predict,
                num_ctx: context_size(&prompt, num_predict),
            },
            prompt,
        };
        let reply: GenerateResponse =
            call(self.client.post(format!("{}/api/generate", self.endpoint)).json(&body)).await?;
        let ending = match reply.done_reason.as_deref() {
            Some("length") => Ending::OutOfLength,
            _ => Ending::Finished,
        };
        Ok(AIGenerationResponse {
            text: story_text(&reply.response, ending).map_err(anyhow::Error::msg)?,
            model: request.model,
            usage: Some(AIUsageInfo {
                prompt_tokens: reply.prompt_eval_count,
                completion_tokens: reply.eval_count,
                total_tokens: reply.prompt_eval_count.zip(reply.eval_count).map(|(prompt, reply)| prompt + reply),
            }),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_prompt_gets_a_context_that_holds_all_of_it() {
        assert_eq!(context_size("短", 600), None);
        assert_eq!(context_size(&"字".repeat(2000), 600), Some(4096));
        assert_eq!(context_size(&"字".repeat(6000), 1200), Some(16384));
        assert_eq!(context_size(&"字".repeat(90_000), 1200), Some(32768));
    }

    #[test]
    fn only_models_that_cannot_stop_thinking_get_extra_length() {
        assert_eq!(reply_limit("qwen3:8b", 600), 600);
        assert_eq!(reply_limit("gpt-oss:20b", 600), 8600);
    }
}
