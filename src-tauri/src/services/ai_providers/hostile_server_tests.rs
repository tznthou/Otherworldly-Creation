//! 五家服務面對壞掉或惡意的伺服器時，都要說得出原因，而且不洩漏金鑰

use tauri::async_runtime::block_on;

use super::{create_provider, AIGenerationParams, AIGenerationRequest, ProviderConfig, SUPPORTED_PROVIDERS};
use crate::services::http::test_server::{reply, serve};

const KEY: &str = "fake-key-hostile-1234";

fn config(provider_type: &str, url: &str) -> ProviderConfig {
    ProviderConfig {
        provider_type: provider_type.into(),
        api_key: Some(KEY.into()),
        endpoint: Some(url.into()),
        is_enabled: true,
    }
}

fn request(model: &str, prompt: &str) -> AIGenerationRequest {
    AIGenerationRequest {
        model: model.into(),
        prompt: prompt.into(),
        system_prompt: None,
        params: AIGenerationParams::default(),
    }
}

fn story_from(provider_type: &str) -> String {
    match provider_type {
        "ollama" => r#"{"response":"夜色降臨。","done":true}"#,
        "gemini" => r#"{"candidates":[{"content":{"parts":[{"text":"夜色降臨。"}]}}]}"#,
        "claude" => r#"{"model":"m","content":[{"type":"text","text":"夜色降臨。"}],"stop_reason":"end_turn"}"#,
        _ => r#"{"choices":[{"message":{"content":"夜色降臨。"}}]}"#,
    }
    .to_string()
}

#[test]
fn broken_replies_become_errors_without_the_key() {
    let nested = "[".repeat(100_000);
    let replies = [
        reply("200 OK", "", ""),
        reply("200 OK", "", "<html>Login</html>"),
        reply("200 OK", "", "null"),
        reply("200 OK", "", "{}"),
        reply("200 OK", "", &nested),
        reply("200 OK", "", &format!(r#"{{"choices":"{KEY}","content":"{KEY}","candidates":"{KEY}","response":["{KEY}"]}}"#)),
        reply("500 Internal Server Error", "", &format!("trace: {KEY}")),
        reply("302 Found", "Location: http://127.0.0.2:9/steal\r\n", ""),
        b"HTTP/1.1 200 OK\r\nContent-Length: 999\r\n\r\n{\"cut".to_vec(),
        b"not http at all".to_vec(),
    ];
    for provider_type in SUPPORTED_PROVIDERS {
        for (index, body) in replies.iter().enumerate() {
            let (url, _requests) = serve(vec![body.clone()]);
            let provider = create_provider(&config(provider_type, &url)).unwrap();
            let error = block_on(provider.generate_text(request("m", "續寫"))).map(|reply| reply.text).unwrap_err().to_string();
            assert!(!error.trim().is_empty(), "{} #{}", provider_type, index);
            // Ollama 不會收到金鑰，伺服器自己說出口的不算洩漏
            assert!(provider_type == "ollama" || !error.contains(KEY), "{} #{}: {}", provider_type, index, error);
        }
    }
}

#[test]
fn a_model_name_cannot_change_where_the_request_goes() {
    for model in ["../../v1/files", "x?key=1", "x#y", "a b", "x%2f..", "模型", ""] {
        let provider = create_provider(&config("gemini", "http://127.0.0.1:1")).unwrap();
        let error = block_on(provider.generate_text(request(model, "續寫"))).map(|reply| reply.text).unwrap_err().to_string();
        assert!(error.contains("模型"), "{}: {}", model, error);
    }
}

#[test]
fn the_longest_prompt_arrives_whole() {
    let prompt = "字".repeat(100_000);
    for provider_type in SUPPORTED_PROVIDERS {
        let (url, requests) = serve(vec![reply("200 OK", "", &story_from(provider_type))]);
        let provider = create_provider(&config(provider_type, &url)).unwrap();
        let answer = block_on(provider.generate_text(request("m", &prompt))).unwrap();
        assert_eq!(answer.text, "夜色降臨。", "{}", provider_type);
        assert_eq!(requests.recv().unwrap().matches('字').count(), 100_000, "{}", provider_type);
    }
}

#[test]
fn many_requests_at_once_all_get_their_answer() {
    const TOGETHER: usize = 60;
    for provider_type in SUPPORTED_PROVIDERS {
        let (url, _requests) = serve(vec![reply("200 OK", "", &story_from(provider_type)); TOGETHER]);
        let waiting: Vec<_> = (0..TOGETHER)
            .map(|_| {
                let config = config(provider_type, &url);
                tauri::async_runtime::spawn(async move {
                    create_provider(&config).unwrap().generate_text(request("m", "續寫")).await.map(|reply| reply.text)
                })
            })
            .collect();
        for answer in waiting {
            assert_eq!(block_on(answer).unwrap().unwrap(), "夜色降臨。", "{}", provider_type);
        }
    }
}
