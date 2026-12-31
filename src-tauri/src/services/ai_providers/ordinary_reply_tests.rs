//! 五家服務正常回覆時，模型清單、用量與停下來的原因都要讀對

use tauri::async_runtime::block_on;

use super::r#trait::{AIGenerationResponse, AIProvider};
use super::{create_provider, AIGenerationParams, AIGenerationRequest, ProviderConfig};
use crate::services::http::test_server::{reply, serve};

type Reply<'a> = (&'a str, &'a str);
const OK: &str = "200 OK";

fn provider(provider_type: &str, replies: &[Reply]) -> Box<dyn AIProvider> {
    let (url, _requests) = serve(replies.iter().map(|(status, body)| reply(status, "", body)).collect());
    let config = ProviderConfig {
        provider_type: provider_type.into(),
        api_key: Some("fake-key".into()),
        endpoint: Some(url),
        is_enabled: true,
    };
    create_provider(&config).unwrap()
}

fn models(provider_type: &str, replies: &[Reply]) -> Result<Vec<(String, String)>, String> {
    block_on(provider(provider_type, replies).get_models())
        .map(|models| models.into_iter().map(|model| (model.id, model.name)).collect())
        .map_err(|e| e.to_string())
}

fn write(provider_type: &str, body: &str) -> Result<AIGenerationResponse, String> {
    let request = AIGenerationRequest {
        model: "m".into(),
        prompt: "續寫".into(),
        system_prompt: None,
        params: AIGenerationParams::default(),
    };
    block_on(provider(provider_type, &[(OK, body)]).generate_text(request)).map_err(|e| e.to_string())
}

#[test]
fn every_service_lists_its_models() {
    let cases: [(&str, &[Reply], (&str, &str)); 5] = [
        ("openai", &[(OK, r#"{"data":[{"id":"gpt-x"}]}"#)], ("gpt-x", "gpt-x")),
        ("claude", &[(OK, r#"{"data":[{"id":"claude-x","display_name":"Claude X"}]}"#)], ("claude-x", "Claude X")),
        (
            "gemini",
            &[(OK, r#"{"models":[{"name":"models/gemini-x","displayName":"Gemini X","supportedGenerationMethods":["generateContent"]}]}"#)],
            ("gemini-x", "Gemini X"),
        ),
        ("ollama", &[(OK, r#"{"models":[{"name":"qwen3:8b"}]}"#)], ("qwen3:8b", "qwen3:8b")),
        ("openrouter", &[(OK, "{}"), (OK, r#"{"data":[{"id":"openai/gpt-x","name":"GPT X"}]}"#)], ("openai/gpt-x", "GPT X")),
    ];
    for (provider_type, replies, (id, name)) in cases {
        assert_eq!(models(provider_type, replies).unwrap(), [(id.to_string(), name.to_string())], "{}", provider_type);
    }
}

/// 相容服務沒有模型清單時用內建的幾個。金鑰不對就要說，不能拿內建的充數
#[test]
fn a_missing_list_is_not_confused_with_a_refused_key() {
    for (provider_type, prefix) in [("claude", "claude-"), ("gemini", "gemini-")] {
        let known = models(provider_type, &[("404 Not Found", "{}")]).unwrap();
        assert!(!known.is_empty() && known.iter().all(|(id, _)| id.starts_with(prefix)), "{:?}", known);
        assert!(models(provider_type, &[("401 Unauthorized", "{}")]).is_err(), "{}", provider_type);
    }
    let list = (OK, r#"{"data":[{"id":"openai/gpt-x"}]}"#);
    assert_eq!(models("openrouter", &[("404 Not Found", "{}"), list]).unwrap().len(), 1);
    assert!(models("openrouter", &[("401 Unauthorized", "{}"), list]).is_err(), "清單不用金鑰也讀得到，金鑰不對要另外說");
}

#[test]
fn the_total_is_what_was_sent_plus_what_came_back() {
    for (provider_type, body) in [
        ("claude", r#"{"model":"m","content":[{"type":"text","text":"夜色降臨。"}],"usage":{"input_tokens":30,"output_tokens":12}}"#),
        ("ollama", r#"{"response":"夜色降臨。","done":true,"prompt_eval_count":30,"eval_count":12}"#),
    ] {
        let usage = write(provider_type, body).unwrap().usage.unwrap();
        let counted = (usage.prompt_tokens, usage.completion_tokens, usage.total_tokens);
        assert_eq!(counted, (Some(30), Some(12), Some(42)), "{}", provider_type);
    }
}

#[test]
fn stopping_without_a_story_says_what_to_do() {
    let cut_off = write("ollama", r#"{"response":"","done":true,"done_reason":"length"}"#);
    assert!(cut_off.unwrap_err().contains("調高生成長度"));
    let too_similar = write("gemini", r#"{"candidates":[{"finishReason":"RECITATION"}]}"#);
    assert!(too_similar.unwrap_err().contains("既有作品太相似"));
}
