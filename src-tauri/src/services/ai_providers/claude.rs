use std::time::Duration;

use anyhow::{anyhow, Result};
use async_trait::async_trait;
use reqwest::{Client, RequestBuilder};
use serde::{Deserialize, Serialize};

use super::r#trait::{
    length_limit, AIGenerationRequest, AIGenerationResponse, AIProvider, AIUsageInfo, ModelInfo, ProviderConfig,
};
use super::request::{is_missing_endpoint, send};
use super::security::validate;
use super::story_text::{story_text, Ending};
use crate::services::http;

pub(super) const OFFICIAL: &str = "https://api.anthropic.com/v1";
const TIMEOUT: Duration = Duration::from_secs(180);
/// Claude 的創意度上限比其他家低
const MAX_TEMPERATURE: f64 = 1.0;

#[derive(Serialize)]
struct MessageRequest {
    model: String,
    max_tokens: i32,
    messages: Vec<Message>,
    #[serde(skip_serializing_if = "Option::is_none")]
    system: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f64>,
}

#[derive(Serialize)]
struct Message {
    role: &'static str,
    content: String,
}

#[derive(Deserialize)]
struct MessageResponse {
    #[serde(default)]
    content: Vec<Block>,
    model: Option<String>,
    stop_reason: Option<String>,
    usage: Option<Usage>,
}

/// 思考過程也是一個區塊，而且排在正文前面，所以要看類型
#[derive(Deserialize)]
struct Block {
    r#type: String,
    text: Option<String>,
}

#[derive(Deserialize)]
struct Usage {
    input_tokens: i32,
    output_tokens: i32,
}

#[derive(Deserialize)]
struct ModelList {
    data: Vec<Model>,
}

#[derive(Deserialize)]
struct Model {
    id: String,
    display_name: Option<String>,
}

/// 只有 4.6 以前的模型能調創意度，之後的帶了會被退回。
/// 用舊模型當清單，新模型出來時才不會壞掉。
fn accepts_temperature(model: &str) -> bool {
    let name = model.to_lowercase();
    let fourth_generation = ["claude-opus-4", "claude-sonnet-4", "claude-haiku-4"].iter().any(|prefix| name.starts_with(prefix));
    let locked = ["claude-opus-4-7", "claude-opus-4-8"].iter().any(|prefix| name.starts_with(prefix));
    name.starts_with("claude-3") || (fourth_generation && !locked)
}

/// 第五代之後預設會先思考
pub(super) fn thinks_by_default(model: &str) -> bool {
    model.starts_with("claude-") && !accepts_temperature(model) && !model.starts_with("claude-opus-4")
}

pub struct ClaudeProvider {
    api_key: String,
    endpoint: String,
    client: Client,
}

impl ClaudeProvider {
    pub fn new(config: &ProviderConfig) -> Result<Self> {
        Ok(Self {
            api_key: config.required_key("Claude")?,
            endpoint: config.address(OFFICIAL),
            client: http::client(TIMEOUT).map_err(|e| anyhow!(e))?,
        })
    }

    async fn call<T: serde::de::DeserializeOwned>(&self, request: RequestBuilder) -> Result<T> {
        let request = request.header("x-api-key", &self.api_key).header("anthropic-version", "2023-06-01");
        send("Claude", request, Some(&self.api_key)).await
    }
}

/// 相容服務沒有提供模型清單時用的
fn known_models() -> Vec<ModelInfo> {
    vec![
        ModelInfo::new("claude-opus-5-6", "Claude Opus 5.6"),
        ModelInfo::new("claude-sonnet-5-6", "Claude Sonnet 5.6"),
        ModelInfo::new("claude-haiku-5-5", "Claude Haiku 5.5"),
    ]
}

fn body_for(request: &AIGenerationRequest) -> MessageRequest {
    MessageRequest {
        model: request.model.clone(),
        max_tokens: length_limit(&request.model, request.params.max_tokens),
        messages: vec![Message { role: "user", content: request.prompt.clone() }],
        system: request.system_prompt.clone(),
        temperature: accepts_temperature(&request.model).then(|| request.params.temperature.min(MAX_TEMPERATURE)),
    }
}

fn read_reply(reply: MessageResponse, requested_model: String) -> Result<AIGenerationResponse> {
    let text: String = reply
        .content
        .into_iter()
        .filter(|block| block.r#type == "text")
        .filter_map(|block| block.text)
        .collect();
    let ending = match reply.stop_reason.as_deref() {
        Some("refusal") => Ending::Refused(None),
        Some("max_tokens") => Ending::OutOfLength,
        _ => Ending::Finished,
    };
    Ok(AIGenerationResponse {
        text: story_text(&text, ending).map_err(anyhow::Error::msg)?,
        model: reply.model.unwrap_or(requested_model),
        usage: reply.usage.map(|usage| AIUsageInfo {
            prompt_tokens: Some(usage.input_tokens),
            completion_tokens: Some(usage.output_tokens),
            total_tokens: Some(usage.input_tokens + usage.output_tokens),
        }),
    })
}

#[async_trait]
impl AIProvider for ClaudeProvider {
    async fn get_models(&self) -> Result<Vec<ModelInfo>> {
        let url = format!("{}/models?limit=1000", self.endpoint);
        match self.call::<ModelList>(self.client.get(url)).await {
            Ok(list) => Ok(list
                .data
                .into_iter()
                .map(|model| ModelInfo::new(model.id.clone(), model.display_name.unwrap_or(model.id)))
                .collect()),
            Err(error) if is_missing_endpoint(&error) => Ok(known_models()),
            Err(error) => Err(error),
        }
    }

    async fn generate_text(&self, request: AIGenerationRequest) -> Result<AIGenerationResponse> {
        validate(&request)?;
        let url = format!("{}/messages", self.endpoint);
        let reply = self.call(self.client.post(url).json(&body_for(&request))).await?;
        read_reply(reply, request.model)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::ai_providers::AIGenerationParams;

    fn body(model: &str) -> serde_json::Value {
        serde_json::to_value(body_for(&AIGenerationRequest {
            model: model.into(),
            prompt: "續寫".into(),
            system_prompt: None,
            params: AIGenerationParams { temperature: 1.2, ..Default::default() },
        }))
        .unwrap()
    }

    /// 新模型收到創意度參數會直接退回請求；沒聽過的模型也當成新模型
    #[test]
    fn newer_models_are_sent_without_creativity_settings() {
        for model in [
            "claude-opus-5", "claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-fable-5-2",
            "claude-opus-4-7", "claude-opus-4-8", "claude-something-9",
        ] {
            assert!(body(model).get("temperature").is_none(), "{}", model);
        }
        for model in ["claude-haiku-4-5", "claude-sonnet-4-6", "claude-opus-4-6", "claude-3-opus-20240229"] {
            assert_eq!(body(model)["temperature"], 1.0, "{}", model);
        }
        assert!(body("claude-haiku-4-5").get("top_p").is_none());
    }

    #[test]
    fn the_story_is_found_behind_the_thinking() {
        let read = |body: &str| read_reply(serde_json::from_str(body).unwrap(), "m".into()).map(|reply| reply.text);
        let story = r#"{"content":[{"type":"thinking","thinking":"先想","signature":"x"},{"type":"text","text":"夜色"},{"type":"text","text":"降臨。"}]}"#;
        assert_eq!(read(story).unwrap(), "夜色降臨。");
        let only_thinking = r#"{"content":[{"type":"thinking","thinking":"先想","signature":"x"}],"stop_reason":"max_tokens"}"#;
        assert!(read(only_thinking).unwrap_err().to_string().contains("調高生成長度"));
        assert!(read(r#"{"content":[],"stop_reason":"refusal"}"#).unwrap_err().to_string().contains("不願意寫"));
    }
}
