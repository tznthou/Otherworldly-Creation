//! OpenAI 相容的對話格式，OpenAI、OpenRouter 和各種相容服務共用

use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};

use super::r#trait::{AIGenerationRequest, AIGenerationResponse, AIUsageInfo};
use super::story_text::{story_text, Ending};

#[derive(Debug, Serialize)]
pub struct ChatRequest {
    model: String,
    messages: Vec<Message>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_tokens: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_completion_tokens: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    top_p: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    presence_penalty: Option<f64>,
}

#[derive(Debug, Serialize)]
struct Message {
    role: &'static str,
    content: String,
}

impl ChatRequest {
    /// 長度上限由呼叫端填，因為各家的欄位名稱不同
    pub fn new(model: String, request: &AIGenerationRequest) -> Self {
        let adjustable = !is_openai_reasoning_model(&model);
        let mut messages = Vec::new();
        if let Some(system) = &request.system_prompt {
            messages.push(Message { role: "system", content: system.clone() });
        }
        messages.push(Message { role: "user", content: request.prompt.clone() });
        Self {
            model,
            messages,
            max_tokens: None,
            max_completion_tokens: None,
            temperature: adjustable.then_some(request.params.temperature),
            top_p: request.params.top_p.filter(|_| adjustable),
            presence_penalty: request.params.presence_penalty.filter(|_| adjustable),
        }
    }
}

/// OpenAI 的推理模型（o 系列、GPT-5 之後）不接受創意度這類參數，帶了會被退回
pub fn is_openai_reasoning_model(model: &str) -> bool {
    let name = model.rsplit('/').next().unwrap_or(model).to_lowercase();
    if let Some(rest) = name.strip_prefix("gpt-") {
        let major: String = rest.chars().take_while(char::is_ascii_digit).collect();
        return major.parse::<u32>().is_ok_and(|major| (5..100).contains(&major));
    }
    let mut chars = name.chars();
    chars.next() == Some('o') && chars.next().is_some_and(|c| c.is_ascii_digit())
}

/// 相容服務常常少給欄位，只要求真正用得到的
#[derive(Debug, Deserialize)]
pub struct ChatResponse {
    model: Option<String>,
    #[serde(default)]
    choices: Vec<Choice>,
    usage: Option<Usage>,
    error: Option<ErrorBody>,
}

#[derive(Debug, Deserialize)]
struct Choice {
    message: Reply,
    finish_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Reply {
    content: Option<String>,
    refusal: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Usage {
    prompt_tokens: Option<i32>,
    completion_tokens: Option<i32>,
    total_tokens: Option<i32>,
}

#[derive(Debug, Deserialize)]
struct ErrorBody {
    message: Option<String>,
}

impl ChatResponse {
    pub fn into_generation(self, requested_model: String) -> Result<AIGenerationResponse> {
        if let Some(error) = self.error {
            return Err(anyhow!("服務回報錯誤：{}", error.message.unwrap_or_else(|| "沒有說明原因".to_string())));
        }
        let choice = self.choices.into_iter().next().ok_or_else(|| anyhow!("模型沒有回傳任何文字，請再試一次"))?;
        let ending = match choice.finish_reason.as_deref() {
            _ if choice.message.refusal.as_deref().is_some_and(|text| !text.trim().is_empty()) => {
                Ending::Refused(choice.message.refusal)
            }
            Some("content_filter") => Ending::Refused(None),
            Some("length") => Ending::OutOfLength,
            _ => Ending::Finished,
        };
        Ok(AIGenerationResponse {
            text: story_text(choice.message.content.as_deref().unwrap_or_default(), ending).map_err(anyhow::Error::msg)?,
            model: self.model.unwrap_or(requested_model),
            usage: self.usage.map(|usage| AIUsageInfo {
                prompt_tokens: usage.prompt_tokens,
                completion_tokens: usage.completion_tokens,
                total_tokens: usage.total_tokens,
            }),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(body: &str) -> Result<String, String> {
        serde_json::from_str::<ChatResponse>(body)
            .unwrap()
            .into_generation("m".into())
            .map(|reply| reply.text)
            .map_err(|e| e.to_string())
    }

    #[test]
    fn a_minimal_compatible_reply_is_enough() {
        assert_eq!(read(r#"{"choices":[{"message":{"content":"夜色降臨。"}}]}"#).unwrap(), "夜色降臨。");
    }

    #[test]
    fn reasoning_and_refusals_never_become_the_story() {
        let reasoning = read(
            r#"{"choices":[{"message":{"content":null,"reasoning":"使用者想要","reasoning_content":"先想"},"finish_reason":"length"}]}"#,
        );
        assert!(reasoning.unwrap_err().contains("調高生成長度"));
        let refusal = read(r#"{"choices":[{"message":{"content":null,"refusal":"我不能寫"}}]}"#);
        assert!(refusal.unwrap_err().contains("我不能寫"));
        let filtered = read(r#"{"choices":[{"message":{"content":"寫到一半"},"finish_reason":"content_filter"}]}"#);
        assert!(filtered.unwrap_err().contains("不願意寫"));
    }

    #[test]
    fn an_error_inside_a_successful_reply_is_reported() {
        assert!(read(r#"{"error":{"message":"供應商離線","code":502}}"#).unwrap_err().contains("供應商離線"));
        assert!(read(r#"{"choices":[]}"#).unwrap_err().contains("沒有回傳"));
    }

    #[test]
    fn only_reasoning_models_lose_the_creativity_settings() {
        for model in ["o1-mini", "o3", "o4-mini", "gpt-5", "openai/gpt-5-nano", "gpt-6.3-astra"] {
            assert!(is_openai_reasoning_model(model), "{}", model);
        }
        for model in ["gpt-4o", "gpt-4.1", "gpt-3.5-turbo", "gpt-oss:20b", "openai/gpt-4o", "olmo-2", "llama3", "gpt-x"] {
            assert!(!is_openai_reasoning_model(model), "{}", model);
        }
    }
}
