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

pub(super) const OFFICIAL: &str = "https://generativelanguage.googleapis.com/v1beta";
const TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GenerateRequest {
    contents: Vec<Content>,
    generation_config: GenerationConfig,
    safety_settings: Vec<SafetySetting>,
}

#[derive(Serialize)]
struct SafetySetting {
    category: &'static str,
    threshold: &'static str,
}

fn safety_settings() -> Vec<SafetySetting> {
    [
        "HARM_CATEGORY_HARASSMENT",
        "HARM_CATEGORY_HATE_SPEECH",
        "HARM_CATEGORY_SEXUALLY_EXPLICIT",
        "HARM_CATEGORY_DANGEROUS_CONTENT",
    ]
    .into_iter()
    .map(|category| SafetySetting { category, threshold: "BLOCK_MEDIUM_AND_ABOVE" })
    .collect()
}

#[derive(Serialize)]
struct Content {
    role: &'static str,
    parts: Vec<TextPart>,
}

#[derive(Serialize)]
struct TextPart {
    text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GenerationConfig {
    temperature: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    top_p: Option<f64>,
    max_output_tokens: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GenerateResponse {
    #[serde(default)]
    candidates: Vec<Candidate>,
    prompt_feedback: Option<PromptFeedback>,
    usage_metadata: Option<UsageMetadata>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PromptFeedback {
    block_reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Candidate {
    content: Option<ReplyContent>,
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct ReplyContent {
    #[serde(default)]
    parts: Vec<ReplyPart>,
}

#[derive(Deserialize)]
struct ReplyPart {
    text: Option<String>,
    #[serde(default)]
    thought: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UsageMetadata {
    prompt_token_count: Option<i32>,
    candidates_token_count: Option<i32>,
    total_token_count: Option<i32>,
}

#[derive(Deserialize)]
struct ModelList {
    #[serde(default)]
    models: Vec<Model>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Model {
    name: String,
    display_name: Option<String>,
    description: Option<String>,
    #[serde(default)]
    supported_generation_methods: Vec<String>,
}

pub struct GeminiProvider {
    api_key: String,
    endpoint: String,
    client: Client,
}

impl GeminiProvider {
    pub fn new(config: &ProviderConfig) -> Result<Self> {
        Ok(Self {
            api_key: config.required_key("Gemini")?,
            endpoint: config.address(OFFICIAL),
            client: http::client(TIMEOUT).map_err(|e| anyhow!(e))?,
        })
    }

    async fn call<T: serde::de::DeserializeOwned>(&self, request: RequestBuilder) -> Result<T> {
        send("Gemini", request.header("x-goog-api-key", &self.api_key), Some(&self.api_key)).await
    }
}

/// 相容服務沒有提供模型清單時用的
fn known_models() -> Vec<ModelInfo> {
    vec![
        ModelInfo::new("gemini-2.5-pro", "Gemini 2.5 Pro"),
        ModelInfo::new("gemini-2.5-flash", "Gemini 2.5 Flash"),
        ModelInfo::new("gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite"),
    ]
}

/// 語音、圖片這類模型也支援同一個方法，但寫不了故事
fn can_write(model: &Model) -> bool {
    model.supported_generation_methods.iter().any(|method| method == "generateContent")
        && !["-tts", "image", "audio", "embedding", "robotics", "computer-use"].iter().any(|part| model.name.contains(part))
}

fn read_reply(reply: GenerateResponse, model: String) -> Result<AIGenerationResponse> {
    if let Some(reason) = reply.prompt_feedback.and_then(|feedback| feedback.block_reason) {
        return Err(anyhow!("Gemini 擋下了這段提示詞（{}），請調整內容或換一個服務", reason));
    }
    let candidate = reply.candidates.into_iter().next().ok_or_else(|| anyhow!("模型沒有回傳任何文字，請再試一次"))?;
    let ending = match candidate.finish_reason.as_deref() {
        Some("MAX_TOKENS") => Ending::OutOfLength,
        Some("RECITATION") => Ending::Refused(Some("內容和既有作品太相似".into())),
        Some("SAFETY" | "PROHIBITED_CONTENT" | "BLOCKLIST" | "SPII") => {
            Ending::Refused(Some("被 Gemini 的安全過濾擋下，請調整內容或換一個服務".into()))
        }
        _ => Ending::Finished,
    };
    let text: String = candidate
        .content
        .map(|content| content.parts)
        .unwrap_or_default()
        .into_iter()
        .filter(|part| !part.thought)
        .filter_map(|part| part.text)
        .collect();
    Ok(AIGenerationResponse {
        text: story_text(&text, ending).map_err(anyhow::Error::msg)?,
        model,
        usage: reply.usage_metadata.map(|usage| AIUsageInfo {
            prompt_tokens: usage.prompt_token_count,
            completion_tokens: usage.candidates_token_count,
            total_tokens: usage.total_token_count,
        }),
    })
}

#[async_trait]
impl AIProvider for GeminiProvider {
    async fn get_models(&self) -> Result<Vec<ModelInfo>> {
        let url = format!("{}/models?pageSize=1000", self.endpoint);
        match self.call::<ModelList>(self.client.get(url)).await {
            Ok(list) => Ok(list
                .models
                .into_iter()
                .filter(can_write)
                .map(|model| {
                    let id = model.name.trim_start_matches("models/").to_string();
                    ModelInfo { name: model.display_name.unwrap_or_else(|| id.clone()), id, description: model.description }
                })
                .collect()),
            Err(error) if is_missing_endpoint(&error) => Ok(known_models()),
            Err(error) => Err(error),
        }
    }

    async fn generate_text(&self, request: AIGenerationRequest) -> Result<AIGenerationResponse> {
        validate(&request)?;
        // 不是每個 Gemini 模型都收系統提示，併進內文最保險
        let text = match &request.system_prompt {
            Some(system) => format!("{}\n\n{}", system, request.prompt),
            None => request.prompt.clone(),
        };
        let model = request.model.trim_start_matches("models/").to_string();
        // 模型名稱會放進網址，只收名稱本來就會用到的字元，不能讓它改掉請求的去處
        if model.contains("..") || !model.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) {
            return Err(anyhow!("模型名稱不正確：{}", request.model));
        }
        let body = GenerateRequest {
            contents: vec![Content { role: "user", parts: vec![TextPart { text }] }],
            generation_config: GenerationConfig {
                temperature: request.params.temperature,
                top_p: request.params.top_p,
                max_output_tokens: length_limit(&model, request.params.max_tokens),
            },
            safety_settings: safety_settings(),
        };
        let url = format!("{}/models/{}:generateContent", self.endpoint, model);
        read_reply(self.call(self.client.post(url).json(&body)).await?, request.model)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(body: &str) -> Result<String, String> {
        read_reply(serde_json::from_str(body).unwrap(), "m".into()).map(|reply| reply.text).map_err(|e| e.to_string())
    }

    #[test]
    fn every_part_of_the_story_is_kept_and_thoughts_are_not() {
        let body = r#"{"candidates":[{"content":{"parts":[{"text":"先想","thought":true},{"text":"夜色"},{"text":"降臨。"}]}}]}"#;
        assert_eq!(read(body).unwrap(), "夜色降臨。");
    }

    #[test]
    fn blocked_or_empty_replies_say_why() {
        assert!(read(r#"{"promptFeedback":{"blockReason":"SAFETY"}}"#).unwrap_err().contains("擋下"));
        assert!(read(r#"{"candidates":[{"finishReason":"SAFETY"}]}"#).unwrap_err().contains("安全過濾"));
        assert!(read(r#"{"candidates":[{"content":{"role":"model"},"finishReason":"MAX_TOKENS"}]}"#)
            .unwrap_err()
            .contains("調高生成長度"));
        assert!(read(r#"{"candidates":[]}"#).unwrap_err().contains("沒有回傳"));
    }

    #[test]
    fn only_models_that_write_are_listed() {
        let model = |name: &str, method: &str| Model {
            name: name.into(),
            display_name: None,
            description: None,
            supported_generation_methods: vec![method.into()],
        };
        assert!(can_write(&model("models/gemini-2.5-pro", "generateContent")));
        assert!(!can_write(&model("models/gemini-embedding-001", "embedContent")));
        assert!(!can_write(&model("models/gemini-2.5-flash-preview-tts", "generateContent")));
        assert!(!can_write(&model("models/gemini-2.5-flash-image", "generateContent")));
    }
}
