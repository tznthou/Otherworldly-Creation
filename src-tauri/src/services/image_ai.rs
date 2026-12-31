//! 產圖服務。每一家都用同一組動作：列出模型、畫一張圖。
//!
//! 失敗就回報原因，不自動換模型重試：重試可能再收一次錢，而且使用者不會知道圖是誰畫的。

use std::time::Duration;

use anyhow::{anyhow, bail, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{Client, RequestBuilder};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;

use super::ai_providers::request::{send, send_for_bytes};
use super::http;

const DRAW_TIMEOUT: Duration = Duration::from_secs(300);
/// 圖片編成文字後會變大三分之一，外面還包著說明
const MAX_ENCODED_BYTES: usize = http::MAX_IMAGE_BYTES / 2 * 3;
const SIDE: u32 = 1024;
const _: () = assert!(MAX_ENCODED_BYTES > http::MAX_IMAGE_BYTES / 3 * 4 && MAX_ENCODED_BYTES < http::MAX_IMAGE_BYTES * 2);

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ImageService {
    /// 沒有金鑰也能用，由服務決定模型，有張數間隔限制
    PollinationsGuest,
    Pollinations,
    Google,
    OpenRouter,
}

impl ImageService {
    fn name(self) -> &'static str {
        match self {
            Self::PollinationsGuest | Self::Pollinations => "Pollinations",
            Self::Google => "Google",
            Self::OpenRouter => "OpenRouter",
        }
    }

    fn default_address(self) -> &'static str {
        match self {
            Self::PollinationsGuest => "https://image.pollinations.ai",
            Self::Pollinations => "https://gen.pollinations.ai",
            Self::Google => "https://generativelanguage.googleapis.com/v1beta",
            Self::OpenRouter => "https://openrouter.ai/api/v1",
        }
    }
}

#[derive(Debug, Serialize, PartialEq)]
pub struct ImageModel {
    pub id: String,
    pub name: String,
}

pub struct ImageClient {
    service: ImageService,
    address: String,
    key: Option<String>,
    client: Client,
}

/// Google 的回應可能先有一段說明文字，圖片不一定在第一段
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleReply {
    #[serde(default)]
    candidates: Vec<GoogleCandidate>,
    prompt_feedback: Option<GoogleFeedback>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleFeedback {
    block_reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleCandidate {
    content: Option<GoogleContent>,
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct GoogleContent {
    #[serde(default)]
    parts: Vec<GooglePart>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GooglePart {
    text: Option<String>,
    inline_data: Option<GoogleImage>,
    #[serde(default)]
    thought: bool,
}

#[derive(Deserialize)]
struct GoogleImage {
    data: String,
}

#[derive(Deserialize)]
struct ImageReply {
    #[serde(default)]
    data: Vec<EncodedImage>,
}

#[derive(Deserialize)]
struct EncodedImage {
    b64_json: Option<String>,
}

#[derive(Deserialize)]
struct PollinationsModel {
    name: String,
    title: Option<String>,
    #[serde(default)]
    paid_only: bool,
    #[serde(default)]
    output_modalities: Vec<String>,
}

#[derive(Deserialize)]
struct GoogleModels {
    #[serde(default)]
    models: Vec<GoogleModel>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleModel {
    name: String,
    display_name: Option<String>,
    #[serde(default)]
    supported_generation_methods: Vec<String>,
}

#[derive(Deserialize)]
struct OpenRouterModels {
    #[serde(default)]
    data: Vec<OpenRouterModel>,
}

#[derive(Deserialize)]
struct OpenRouterModel {
    id: String,
    name: Option<String>,
}

/// 向量圖模型回傳的是 SVG，圖庫與電子書都放不進去，列出來只會讓人白花錢
fn draws_pixels(id: &str) -> bool {
    !id.to_lowercase().contains("vector")
}

impl ImageClient {
    pub fn new(service: ImageService, key: Option<String>, address: Option<String>) -> Result<Self> {
        let key = key.map(|key| key.trim().to_string()).filter(|key| !key.is_empty());
        if service != ImageService::PollinationsGuest && key.is_none() {
            bail!("{} 還沒有設定金鑰", service.name());
        }
        Ok(Self {
            service,
            address: address.unwrap_or_else(|| service.default_address().to_string()),
            key,
            client: http::client(DRAW_TIMEOUT).map_err(|e| anyhow!(e))?,
        })
    }

    fn signed(&self, request: RequestBuilder) -> RequestBuilder {
        match (&self.key, self.service) {
            (Some(key), ImageService::Google) => request.header("x-goog-api-key", key),
            (Some(key), ImageService::Pollinations | ImageService::OpenRouter) => request.bearer_auth(key),
            _ => request,
        }
    }

    async fn ask<T: DeserializeOwned>(&self, request: RequestBuilder) -> Result<T> {
        send(self.service.name(), self.signed(request), self.key.as_deref()).await
    }

    /// 金鑰能不能用。不產圖，所以不花錢
    pub async fn check_key(&self) -> Result<bool> {
        #[derive(Deserialize)]
        struct KeyInfo {
            valid: bool,
        }
        let info: KeyInfo = self.ask(self.client.get(format!("{}/account/key", self.address))).await?;
        Ok(info.valid)
    }

    pub async fn models(&self) -> Result<Vec<ImageModel>> {
        let mut models: Vec<ImageModel> = match self.service {
            ImageService::PollinationsGuest => Vec::new(),
            ImageService::Pollinations => {
                let url = format!("{}/image/models", self.address);
                let listed: Vec<PollinationsModel> = self.ask(self.client.get(url)).await?;
                listed
                    .into_iter()
                    .filter(|model| model.output_modalities.iter().any(|kind| kind == "image"))
                    .map(|model| {
                        let title = model.title.unwrap_or_else(|| model.name.clone());
                        let name = if model.paid_only { format!("{}（要儲值才能用）", title) } else { title };
                        ImageModel { id: model.name, name }
                    })
                    .collect()
            }
            ImageService::Google => {
                let url = format!("{}/models?pageSize=1000", self.address);
                let listed: GoogleModels = self.ask(self.client.get(url)).await?;
                listed
                    .models
                    .into_iter()
                    .filter(|model| model.supported_generation_methods.iter().any(|way| way == "generateContent"))
                    .map(|model| {
                        let id = model.name.trim_start_matches("models/").to_string();
                        ImageModel { name: model.display_name.unwrap_or_else(|| id.clone()), id }
                    })
                    // 清單沒有標明哪些會畫圖，只能從名稱看
                    .filter(|model| model.id.contains("-image") || model.id.contains("banana"))
                    .collect()
            }
            ImageService::OpenRouter => {
                let url = format!("{}/images/models", self.address);
                let listed: OpenRouterModels = self.ask(self.client.get(url)).await?;
                listed
                    .data
                    .into_iter()
                    .map(|model| ImageModel { name: model.name.unwrap_or_else(|| model.id.clone()), id: model.id })
                    .collect()
            }
        };
        models.retain(|model| draws_pixels(&model.id));
        Ok(models)
    }

    /// 畫一張圖，回傳服務給的原始內容。是不是真的圖片由呼叫端檢查
    pub async fn draw(&self, prompt: &str, model: Option<&str>, seed: u32) -> Result<Vec<u8>> {
        let model = model.map(str::trim).filter(|model| !model.is_empty());
        if self.service == ImageService::PollinationsGuest {
            let request = self
                .client
                .get(format!("{}/prompt/{}", self.address, urlencoding::encode(prompt)))
                .query(&[("width", SIDE), ("height", SIDE), ("seed", seed)])
                .query(&[("nologo", "true")]);
            return send_for_bytes(self.service.name(), request, None, http::MAX_IMAGE_BYTES).await;
        }

        let model = model.ok_or_else(|| anyhow!("請先選一個模型"))?;
        let request = match self.service {
            ImageService::Google => {
                if model.contains(['/', '?', '#']) || model.contains("..") {
                    bail!("模型名稱不正確");
                }
                self.client.post(format!("{}/models/{}:generateContent", self.address, model)).json(&json!({
                    "contents": [{ "role": "user", "parts": [{ "text": prompt }] }],
                    "generationConfig": { "responseModalities": ["TEXT", "IMAGE"] },
                }))
            }
            ImageService::OpenRouter => self
                .client
                .post(format!("{}/images", self.address))
                .json(&json!({ "model": model, "prompt": prompt, "response_format": "b64_json" })),
            _ => self.client.post(format!("{}/v1/images/generations", self.address)).json(&json!({
                "model": model,
                "prompt": prompt,
                "size": format!("{}x{}", SIDE, SIDE),
                "seed": seed,
                "response_format": "b64_json",
            })),
        };
        let body =
            send_for_bytes(self.service.name(), self.signed(request), self.key.as_deref(), MAX_ENCODED_BYTES).await?;
        let body = String::from_utf8_lossy(&body);
        let encoded = match self.service {
            ImageService::Google => google_image(http::parse_json(&body).map_err(|e| anyhow!(e))?, self.key.as_deref())?,
            _ => {
                let reply: ImageReply = http::parse_json(&body).map_err(|e| anyhow!(e))?;
                reply
                    .data
                    .into_iter()
                    .find_map(|image| image.b64_json)
                    .ok_or_else(|| anyhow!("{} 沒有回傳圖片", self.service.name()))?
            }
        };
        STANDARD.decode(encoded.trim()).map_err(|_| anyhow!("{} 回傳的圖片內容不完整", self.service.name()))
    }
}

fn google_image(reply: GoogleReply, key: Option<&str>) -> Result<String> {
    if let Some(reason) = reply.prompt_feedback.and_then(|feedback| feedback.block_reason) {
        bail!("Google 不願意畫這個內容（{}），請換個描述", reason);
    }
    let mut said = String::new();
    let mut ending = None;
    for candidate in reply.candidates {
        ending = ending.or(candidate.finish_reason);
        for part in candidate.content.map(|content| content.parts).unwrap_or_default() {
            if part.thought {
                continue;
            }
            if let Some(image) = part.inline_data {
                return Ok(image.data);
            }
            said.push_str(&part.text.unwrap_or_default());
        }
    }
    match (said.trim(), ending) {
        ("", Some(reason)) => bail!("Google 沒有畫出圖片（{}）", reason),
        ("", None) => bail!("Google 沒有回傳圖片"),
        (said, _) => bail!("Google 沒有畫圖，只回了文字：{}", http::error_excerpt(said, key)),
    }
}

#[cfg(test)]
mod tests {
    use super::super::ai_providers::request::seconds_to_wait;
    use super::super::http::test_server::{reply, serve};
    use super::*;
    use std::sync::mpsc::Receiver;
    use tauri::async_runtime::block_on;

    const KEY: &str = "fake-image-key";
    const KEYED: [ImageService; 3] = [ImageService::Pollinations, ImageService::Google, ImageService::OpenRouter];

    fn client(service: ImageService, responses: Vec<Vec<u8>>) -> (ImageClient, Receiver<String>) {
        let (url, requests) = serve(responses);
        let key = (service != ImageService::PollinationsGuest).then(|| KEY.to_string());
        (ImageClient::new(service, key, Some(url)).unwrap(), requests)
    }

    fn ok(body: &str) -> Vec<u8> {
        reply("200 OK", "", body)
    }

    /// 各家服務包裝圖片的方式
    fn wrapped(service: ImageService, image: &[u8]) -> String {
        let encoded = STANDARD.encode(image);
        match service {
            ImageService::Google => json!({ "candidates": [{ "content": { "parts": [
                { "text": "想一下", "thought": true },
                { "text": "這是你要的圖" },
                { "inlineData": { "mimeType": "image/png", "data": encoded } },
            ] } }] })
            .to_string(),
            _ => json!({ "created": 1, "data": [{ "b64_json": encoded, "media_type": "image/png" }] }).to_string(),
        }
    }

    #[test]
    fn each_service_gets_the_prompt_the_model_and_its_own_kind_of_key() {
        for (service, path, header) in [
            (ImageService::Pollinations, "POST /v1/images/generations ", "authorization: bearer "),
            (ImageService::Google, "POST /models/paint-1:generateContent ", "x-goog-api-key: "),
            (ImageService::OpenRouter, "POST /images ", "authorization: bearer "),
        ] {
            let (client, requests) = client(service, vec![ok(&wrapped(service, b"picture"))]);
            assert_eq!(block_on(client.draw("海邊的城", Some("paint-1"), 7)).unwrap(), b"picture");
            let sent = requests.recv().unwrap();
            assert!(sent.starts_with(path), "{}", sent);
            assert!(sent.contains("海邊的城") && sent.contains("paint-1"), "{}", sent);
            assert!(sent.to_lowercase().contains(&format!("{}{}", header, KEY)), "{}", sent);
            assert!(!sent.lines().next().unwrap().contains(KEY), "金鑰不能放在網址裡");
        }
    }

    #[test]
    fn without_a_key_the_prompt_goes_in_the_address_and_nothing_is_faked() {
        let (client, requests) = client(ImageService::PollinationsGuest, vec![ok("picture")]);
        assert_eq!(block_on(client.draw("城 & 海?#/", None, 42)).unwrap(), b"picture");
        let sent = requests.recv().unwrap();
        let line = sent.lines().next().unwrap();
        assert!(line.starts_with("GET /prompt/%E5%9F%8E%20%26%20%E6%B5%B7%3F%23%2F?"), "{}", line);
        assert!(line.contains("seed=42") && line.contains("width=1024") && line.contains("nologo=true"), "{}", line);
        let headers = sent.to_lowercase();
        assert!(!headers.contains("referer") && !headers.contains("authorization"), "{}", sent);
    }

    #[test]
    fn a_service_that_wants_a_pause_says_how_long() {
        let limited = r#"{"error":{"code":"FREE_LIMIT","message":"Retry after 39s"}}"#;
        let (client, _) = client(
            ImageService::PollinationsGuest,
            vec![
                reply("402 Payment Required", "Retry-After: 39\r\n", limited),
                reply("429 Too Many Requests", "Retry-After: 5\r\n", ""),
                reply("402 Payment Required", "", limited),
                reply("500 Internal Server Error", "Retry-After: 9\r\n", ""),
                reply("429 Too Many Requests", "Retry-After: Wed, 21 Oct 2026 07:28:00 GMT\r\n", ""),
            ],
        );
        let waits: Vec<_> =
            (0..5).map(|_| seconds_to_wait(&block_on(client.draw("城", None, 1)).unwrap_err())).collect();
        assert_eq!(waits, [Some(39), Some(5), None, None, None]);
    }

    #[test]
    fn failures_carry_the_reason_but_never_the_key_and_are_not_retried() {
        for service in KEYED {
            let body = format!("model not found for {}", KEY);
            let (client, requests) = client(service, vec![reply("404 Not Found", "", &body), ok("{}")]);
            let error = block_on(client.draw("城", Some("gone"), 1)).unwrap_err().to_string();
            assert!(error.contains("找不到這個模型") && error.contains("model not found"), "{}", error);
            assert!(!error.contains(KEY), "{}", error);
            assert!(["Pollinations", "Google", "OpenRouter"].iter().any(|name| error.starts_with(name)), "{}", error);
            assert_eq!(requests.try_iter().count(), 1, "失敗後不能自己再送一次");
        }
    }

    #[test]
    fn a_reply_without_a_picture_is_a_failure() {
        for service in KEYED {
            for body in ["{}", r#"{"data":[],"candidates":[]}"#, "<html>", r#"{"data":[{"url":"https://x"}]}"#] {
                let (client, _) = client(service, vec![ok(body)]);
                assert!(block_on(client.draw("城", Some("m"), 1)).is_err(), "{:?} {}", service, body);
            }
            let broken = wrapped(service, b"picture").replace(&STANDARD.encode(b"picture"), "@@@");
            let (client, _) = client(service, vec![ok(&broken)]);
            assert!(block_on(client.draw("城", Some("m"), 1)).is_err());
        }
    }

    #[test]
    fn google_explains_why_there_is_no_picture() {
        for (body, expected) in [
            (r#"{"promptFeedback":{"blockReason":"SAFETY"}}"#, "SAFETY"),
            (r#"{"candidates":[{"finishReason":"IMAGE_SAFETY"}]}"#, "IMAGE_SAFETY"),
            (r#"{"candidates":[{"content":{"parts":[{"text":"我只會寫字 KEY"}]}}]}"#, "我只會寫字"),
        ] {
            let (client, _) = client(ImageService::Google, vec![ok(&body.replace("KEY", KEY))]);
            let error = block_on(client.draw("城", Some("m"), 1)).unwrap_err().to_string();
            assert!(error.contains(expected) && !error.contains(KEY), "{}", error);
        }
    }

    #[test]
    fn a_model_must_be_chosen_and_cannot_point_somewhere_else() {
        for service in KEYED {
            let (client, requests) = client(service, vec![ok("{}")]);
            for missing in [None, Some(""), Some("  ")] {
                assert!(block_on(client.draw("城", missing, 1)).unwrap_err().to_string().contains("模型"));
            }
            assert!(requests.try_recv().is_err());
        }
        let (client, requests) = client(ImageService::Google, vec![ok("{}")]);
        for odd in ["../files", "a/b", "m?key=1", "m#x"] {
            assert!(block_on(client.draw("城", Some(odd), 1)).is_err());
        }
        assert!(requests.try_recv().is_err());
    }

    #[test]
    fn lists_only_models_that_draw_pictures() {
        let cases = [
            (
                ImageService::Pollinations,
                "GET /image/models ",
                r#"[{"name":"a/paint","title":"Paint","output_modalities":["image"]},
                    {"name":"a/pro","title":"Pro","paid_only":true,"output_modalities":["image"]},
                    {"name":"a/pro-vector","title":"V","output_modalities":["image"]},
                    {"name":"a/film","title":"Film","output_modalities":["video"]}]"#,
                vec![("a/paint", "Paint"), ("a/pro", "Pro（要儲值才能用）")],
            ),
            (
                ImageService::Google,
                "GET /models?pageSize=1000 ",
                r#"{"models":[
                    {"name":"models/gemini-9-image","displayName":"Nine","supportedGenerationMethods":["generateContent"]},
                    {"name":"models/gemini-nano-banana-9","supportedGenerationMethods":["generateContent"]},
                    {"name":"models/gemini-9-pro","supportedGenerationMethods":["generateContent"]},
                    {"name":"models/old-image","supportedGenerationMethods":["predict"]}]}"#,
                vec![("gemini-9-image", "Nine"), ("gemini-nano-banana-9", "gemini-nano-banana-9")],
            ),
            (
                ImageService::OpenRouter,
                "GET /images/models ",
                r#"{"data":[{"id":"x/one","name":"One"},{"id":"x/two"},{"id":"x/two-vector"}]}"#,
                vec![("x/one", "One"), ("x/two", "x/two")],
            ),
        ];
        for (service, path, body, expected) in cases {
            let (client, requests) = client(service, vec![ok(body)]);
            let models = block_on(client.models()).unwrap();
            let found: Vec<_> = models.iter().map(|m| (m.id.as_str(), m.name.as_str())).collect();
            assert_eq!(found, expected);
            assert!(requests.recv().unwrap().starts_with(path));
        }
        let guest = ImageClient::new(ImageService::PollinationsGuest, None, Some("http://127.0.0.1:1".into())).unwrap();
        assert!(block_on(guest.models()).unwrap().is_empty());
        let (client, _) = client(ImageService::OpenRouter, vec![reply("401 Unauthorized", "", "no")]);
        assert!(block_on(client.models()).unwrap_err().to_string().contains("金鑰不正確"));
    }

    #[test]
    fn checking_a_key_asks_about_the_key_instead_of_drawing() {
        let (client, requests) = client(
            ImageService::Pollinations,
            vec![ok(r#"{"valid":true,"type":"secret"}"#), ok(r#"{"valid":false}"#), reply("401 Unauthorized", "", "")],
        );
        assert!(block_on(client.check_key()).unwrap());
        assert!(!block_on(client.check_key()).unwrap());
        assert!(block_on(client.check_key()).is_err());
        assert!(requests.recv().unwrap().starts_with("GET /account/key "));
    }

    #[test]
    fn services_that_need_a_key_refuse_to_start_without_one() {
        for service in KEYED {
            for missing in [None, Some(String::new()), Some("  ".to_string())] {
                assert!(ImageClient::new(service, missing, None).is_err());
            }
        }
        assert!(ImageClient::new(ImageService::PollinationsGuest, None, None).is_ok());
        for service in KEYED.into_iter().chain([ImageService::PollinationsGuest]) {
            assert!(service.default_address().starts_with("https://"));
        }
    }
}
