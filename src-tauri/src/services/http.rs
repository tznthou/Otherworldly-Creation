//! 對外連線的共同規則：一定有逾時、回應有大小上限、不跟著轉址把金鑰帶到別的網站。

use std::time::Duration;

use reqwest::{redirect::Policy, Client, RequestBuilder, Response, StatusCode, Url};
use serde::de::DeserializeOwned;

/// 文字回應的上限。最長的模型清單與生成結果都遠小於這個大小。
pub const MAX_TEXT_BYTES: usize = 16 * 1024 * 1024;
/// 圖片回應的上限
pub const MAX_IMAGE_BYTES: usize = 64 * 1024 * 1024;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_REDIRECTS: usize = 5;

/// 建立對外連線用的 client。
///
/// reqwest 轉址到別的網站時只會拿掉 `Authorization`，`x-api-key` 這類自訂標頭會照送，
/// 所以只跟隨同一個網站內的轉址。
pub fn client(timeout: Duration) -> Result<Client, String> {
    Client::builder()
        .timeout(timeout)
        .connect_timeout(CONNECT_TIMEOUT)
        .redirect(Policy::custom(|attempt| {
            let same_site = attempt.previous().last().is_some_and(|from| from.origin() == attempt.url().origin());
            if !same_site {
                attempt.error("伺服器要求轉到別的網站，已停止")
            } else if attempt.previous().len() > MAX_REDIRECTS {
                attempt.error("轉址次數過多")
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|e| format!("建立 HTTP 客戶端失敗: {}", e))
}

/// 讀取回應內容，超過上限就中斷，不會讓一個回應吃光記憶體
pub async fn read_bytes(mut response: Response, limit: usize) -> Result<Vec<u8>, String> {
    let too_large = || format!("伺服器回應超過 {} MB，已停止讀取", limit / 1024 / 1024);
    if response.content_length().is_some_and(|length| length > limit as u64) {
        return Err(too_large());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| describe(&e))? {
        if body.len() + chunk.len() > limit {
            return Err(too_large());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

pub async fn read_text(response: Response) -> Result<String, String> {
    read_bytes(response, MAX_TEXT_BYTES)
        .await
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
}

/// 送出請求並讀完回應，回傳狀態碼與內容
pub async fn exchange(request: RequestBuilder) -> Result<(StatusCode, String), String> {
    let response = request.send().await.map_err(|e| describe(&e))?;
    let status = response.status();
    Ok((status, read_text(response).await?))
}

/// serde 的錯誤會引用回應裡的值，那可能就是被送回來的金鑰，所以只說位置
pub fn parse_json<T: DeserializeOwned>(body: &str) -> Result<T, String> {
    serde_json::from_str(body)
        .map_err(|e| format!("看不懂伺服器的回應（第 {} 行第 {} 字），請確認服務位址正確", e.line(), e.column()))
}

/// 伺服器的錯誤內容可能把金鑰原樣送回來，也可能長得嚇人，給使用者看之前先處理
pub fn error_excerpt(body: &str, secret: Option<&str>) -> String {
    const MAX_CHARS: usize = 600;
    let hidden = match secret.filter(|secret| !secret.is_empty()) {
        Some(secret) => body.replace(secret, "[金鑰已隱藏]"),
        None => body.to_string(),
    };
    if hidden.chars().count() > MAX_CHARS {
        hidden.chars().take(MAX_CHARS).chain("…".chars()).collect()
    } else {
        hidden
    }
}

/// 連線失敗的原因，用使用者看得懂的話說。不帶網址，網址裡可能有提示詞。
pub fn describe(error: &reqwest::Error) -> String {
    if error.is_timeout() {
        "等待伺服器回應逾時".to_string()
    } else if error.is_connect() {
        "連不上伺服器，請檢查網路或服務位址".to_string()
    } else if error.is_redirect() {
        "伺服器要求轉到別的網站，已停止".to_string()
    } else {
        "連線中斷或伺服器回應不完整".to_string()
    }
}

/// 檢查使用者填的服務位址。回傳 None 代表用預設位址。
///
/// 帶金鑰的連線一定要加密，除非服務就在自己的電腦或區域網路裡。
pub fn check_endpoint(endpoint: Option<&str>, sends_key: bool) -> Result<Option<String>, String> {
    let Some(text) = endpoint.map(str::trim).filter(|text| !text.is_empty()) else {
        return Ok(None);
    };
    let url = Url::parse(text).map_err(|_| "服務位址不是正確的網址".to_string())?;
    if !matches!(url.scheme(), "http" | "https") || url.host().is_none() {
        return Err("服務位址只接受 http 或 https 開頭的網址".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("服務位址裡不能放帳號密碼".to_string());
    }
    if sends_key && url.scheme() == "http" && !is_local(&url) {
        return Err("這個位址沒有加密，金鑰會被看光。請改用 https 開頭的位址".to_string());
    }
    Ok(Some(text.trim_end_matches('/').to_string()))
}

/// 位址裡決定「連到誰」的那一段，不含路徑。None 是服務的預設位址，讀不懂的照原樣回傳
pub fn site_of(endpoint: Option<&str>) -> Option<String> {
    let text = endpoint.map(str::trim).filter(|text| !text.is_empty())?;
    match Url::parse(text).map(|url| url.origin()) {
        Ok(origin) if origin.is_tuple() => Some(origin.ascii_serialization()),
        _ => Some(text.to_string()),
    }
}

fn is_local(url: &Url) -> bool {
    match url.host() {
        Some(url::Host::Domain(name)) => name == "localhost" || name.ends_with(".local"),
        Some(url::Host::Ipv4(ip)) => ip.is_loopback() || ip.is_private(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
    }
}

#[cfg(test)]
pub mod test_server {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc::{channel, Receiver};

    /// 依序回覆寫好的內容，並把收到的請求原文交回來檢查
    pub fn serve(responses: Vec<Vec<u8>>) -> (String, Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let (sender, requests) = channel();
        std::thread::spawn(move || {
            for response in responses {
                let (mut stream, _) = listener.accept().unwrap();
                let _ = sender.send(read_request(&mut stream));
                let _ = stream.write_all(&response);
            }
        });
        (address, requests)
    }

    /// 內容可能分好幾次送到，照 Content-Length 讀到完
    fn read_request(stream: &mut std::net::TcpStream) -> String {
        let mut received = Vec::new();
        let mut buffer = [0; 16 * 1024];
        loop {
            let read = stream.read(&mut buffer).unwrap_or(0);
            received.extend_from_slice(&buffer[..read]);
            let text = String::from_utf8_lossy(&received);
            let body_expected = text.to_lowercase().split_once("content-length: ").and_then(|(_, rest)| {
                rest.split("\r\n").next().and_then(|length| length.parse::<usize>().ok())
            });
            let head = received.windows(4).position(|part| part == b"\r\n\r\n");
            let complete = head.is_some_and(|end| received.len() >= end + 4 + body_expected.unwrap_or(0));
            if read == 0 || complete {
                return text.into_owned();
            }
        }
    }

    pub fn reply(status: &str, headers: &str, body: &str) -> Vec<u8> {
        format!(
            "HTTP/1.1 {}\r\nConnection: close\r\nContent-Length: {}\r\n{}\r\n{}",
            status,
            body.len(),
            headers,
            body
        )
        .into_bytes()
    }
}

#[cfg(test)]
mod tests {
    use super::test_server::{reply, serve};
    use super::*;

    fn fetch(url: &str) -> Result<Response, reqwest::Error> {
        let client = client(Duration::from_secs(5)).unwrap();
        tauri::async_runtime::block_on(async { client.get(url).header("x-api-key", "fake-key").send().await })
    }

    #[test]
    fn a_key_is_not_carried_to_another_site() {
        let (evil, stolen) = serve(vec![reply("200 OK", "", "{}")]);
        let (honest, _) = serve(vec![reply("302 Found", &format!("Location: {}/x\r\n", evil), "")]);

        let error = fetch(&honest).unwrap_err();
        assert!(describe(&error).contains("別的網站"));
        assert!(stolen.recv_timeout(Duration::from_millis(300)).is_err(), "金鑰被送到別的網站");
    }

    #[test]
    fn redirects_inside_the_same_site_still_work() {
        let (site, _) = serve(vec![
            reply("302 Found", "Location: /moved\r\n", ""),
            reply("200 OK", "", "ok"),
        ]);
        let body = tauri::async_runtime::block_on(read_text(fetch(&site).unwrap())).unwrap();
        assert_eq!(body, "ok");
    }

    #[test]
    fn a_server_that_never_answers_does_not_hang_the_app() {
        let silent = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", silent.local_addr().unwrap());
        let started = std::time::Instant::now();
        let outcome = tauri::async_runtime::block_on(async {
            exchange(client(Duration::from_millis(300)).unwrap().get(&url)).await
        });
        assert!(outcome.is_err());
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn endless_redirects_stop() {
        let (site, _) = serve(vec![reply("302 Found", "Location: /again\r\n", ""); 20]);
        assert!(fetch(&site).is_err());
    }

    #[test]
    fn oversized_responses_are_cut_off_with_or_without_a_declared_length() {
        let declared = reply("200 OK", "", &"x".repeat(2000));
        let undeclared = [&b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n"[..], &[b'x'; 2000][..]].concat();
        let (site, _) = serve(vec![declared.clone(), undeclared.clone(), declared, undeclared]);
        let read = |limit| tauri::async_runtime::block_on(read_bytes(fetch(&site).unwrap(), limit));

        assert!(read(1999).is_err());
        assert!(read(1999).is_err());
        assert_eq!(read(2000).unwrap().len(), 2000);
        assert_eq!(read(2000).unwrap().len(), 2000);
    }

    #[test]
    fn connection_errors_do_not_repeat_the_address() {
        let error = fetch("http://127.0.0.1:1/secret-prompt").unwrap_err();
        assert!(!describe(&error).contains("secret-prompt"));
    }

    #[test]
    fn error_text_never_repeats_the_key() {
        let body = format!("bad key fake-金鑰-key {}", "長".repeat(5000));
        let shown = error_excerpt(&body, Some("fake-金鑰-key"));
        assert!(!shown.contains("fake-金鑰-key") && shown.contains("[金鑰已隱藏]"));
        assert_eq!(shown.chars().count(), 601);
        assert_eq!(error_excerpt("ok", Some("")), "ok", "空金鑰不能把每個字中間都塞進遮罩");
    }

    #[test]
    fn endpoints_that_would_leak_a_key_are_refused() {
        for bad in [
            "http://api.example.com/v1",
            "http://8.8.8.8",
            "http://localhost.example.com",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "ftp://example.com",
            "https://user:pass@example.com",
            "https://user@example.com",
            "https://:pass@example.com",
            "api.example.com",
        ] {
            assert!(check_endpoint(Some(bad), true).is_err(), "{}", bad);
        }
        for good in ["https://api.example.com/v1", "http://localhost:1234", "http://192.168.1.5:80", "http://[::1]:1"] {
            assert_eq!(check_endpoint(Some(good), true).unwrap().as_deref(), Some(good));
        }
        assert!(check_endpoint(Some("http://nas.example.com:11434"), false).is_ok(), "不帶金鑰的本機模型不受限");
        assert_eq!(check_endpoint(Some("https://a.com/v1/ "), true).unwrap().as_deref(), Some("https://a.com/v1"));
        assert_eq!(check_endpoint(Some("  "), true).unwrap(), None);
        assert_eq!(check_endpoint(None, true).unwrap(), None);
    }

    #[test]
    fn a_different_host_scheme_or_port_is_a_different_service() {
        let official = site_of(None);
        assert_eq!(official, None);
        assert_eq!(site_of(Some("  ")), official);
        let site = site_of(Some("https://a.com/v1"));
        assert_eq!(site.as_deref(), Some("https://a.com"));
        assert_eq!(site_of(Some(" HTTPS://A.com:443/v2 ")), site);
        for other in ["https://b.com/v1", "http://a.com/v1", "https://a.com:8443", "https://a.com.b.com", "a.com", "data:a"] {
            assert!(site_of(Some(other)).is_some(), "{} 不能當成官方位址", other);
            assert_ne!(site_of(Some(other)), site, "{}", other);
        }
        assert_ne!(site_of(Some("data:a")), site_of(Some("data:b")));
    }
}
