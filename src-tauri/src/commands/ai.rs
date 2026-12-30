use std::time::Duration;

use tauri::command;

use crate::services::http;

const OLLAMA: &str = "http://127.0.0.1:11434";

/// 畫面定時會問，沒回應要很快放棄
const TIMEOUT: Duration = Duration::from_secs(5);

/// 本機預設位址上有沒有 Ollama 在跑
#[command]
pub async fn check_ollama_service() -> Result<bool, String> {
    is_ollama(OLLAMA).await
}

async fn is_ollama(address: &str) -> Result<bool, String> {
    let request = http::client(TIMEOUT)?.get(format!("{address}/api/version"));
    Ok(match http::exchange(request).await {
        Ok((status, body)) => {
            status.is_success()
                && http::parse_json::<serde_json::Value>(&body).is_ok_and(|reply| reply["version"].is_string())
        }
        Err(_) => false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::http::test_server::{reply, serve};
    use tauri::async_runtime::block_on;

    fn found(status: &str, body: &str) -> bool {
        let (address, _) = serve(vec![reply(status, "", body)]);
        block_on(is_ollama(&address)).unwrap()
    }

    #[test]
    fn only_a_real_ollama_counts() {
        assert!(found("200 OK", r#"{"version":"0.9.0"}"#));
        assert!(!found("500 Internal Server Error", r#"{"version":"0.9.0"}"#));
        assert!(!found("200 OK", "<html>別的服務</html>"));
        assert!(!found("200 OK", r#"{"name":"別的服務"}"#));
        assert!(!block_on(is_ollama("http://127.0.0.1:1")).unwrap());
    }
}
