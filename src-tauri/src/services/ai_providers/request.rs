//! 各家服務共用的送出請求與錯誤說明

use std::fmt;

use anyhow::Result;
use reqwest::{header::RETRY_AFTER, RequestBuilder, StatusCode};
use serde::de::DeserializeOwned;

use crate::services::http;

/// 服務有回應，但回的是錯誤
#[derive(Debug)]
pub struct ServiceError {
    service: &'static str,
    status: StatusCode,
    detail: String,
    retry_after: Option<u64>,
}

impl fmt::Display for ServiceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let hint = match self.status.as_u16() {
            401 | 403 => "金鑰不正確，或沒有使用權限",
            402 => "帳戶額度不足",
            404 => "找不到這個模型或服務位址",
            429 => "用量達到上限或請求太頻繁，請稍後再試",
            500..=599 => "服務暫時有問題，請稍後再試",
            _ => "服務不接受這個請求",
        };
        write!(f, "{} 錯誤 {}：{}", self.service, self.status.as_u16(), hint)?;
        if self.detail.trim().is_empty() {
            Ok(())
        } else {
            write!(f, "\n{}", self.detail)
        }
    }
}

impl std::error::Error for ServiceError {}

/// 這個錯誤是不是「服務沒有這個功能」，例如相容服務沒有提供模型清單
pub fn is_missing_endpoint(error: &anyhow::Error) -> bool {
    error
        .downcast_ref::<ServiceError>()
        .is_some_and(|error| matches!(error.status, StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED))
}

/// 服務要求等幾秒再來。只看「太頻繁」與「免費額度暫時用完」，其他錯誤等了也沒用。
pub fn seconds_to_wait(error: &anyhow::Error) -> Option<u64> {
    error
        .downcast_ref::<ServiceError>()
        .filter(|error| matches!(error.status, StatusCode::TOO_MANY_REQUESTS | StatusCode::PAYMENT_REQUIRED))
        .and_then(|error| error.retry_after)
}

/// 送出請求並讀完內容，服務回錯誤時說明原因
pub async fn send_for_bytes(
    service: &'static str,
    request: RequestBuilder,
    secret: Option<&str>,
    limit: usize,
) -> Result<Vec<u8>> {
    let response = request.send().await.map_err(|e| anyhow::Error::msg(http::describe(&e)))?;
    let status = response.status();
    let retry_after =
        response.headers().get(RETRY_AFTER).and_then(|value| value.to_str().ok()).and_then(|value| value.parse().ok());
    let body = http::read_bytes(response, limit).await.map_err(anyhow::Error::msg)?;
    if status.is_success() {
        return Ok(body);
    }
    let detail = http::error_excerpt(&String::from_utf8_lossy(&body), secret);
    Err(ServiceError { service, status, detail, retry_after }.into())
}

pub async fn send<T: DeserializeOwned>(
    service: &'static str,
    request: RequestBuilder,
    secret: Option<&str>,
) -> Result<T> {
    let body = send_for_bytes(service, request, secret, http::MAX_TEXT_BYTES).await?;
    http::parse_json(&String::from_utf8_lossy(&body)).map_err(anyhow::Error::msg)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn error(status: u16) -> anyhow::Error {
        let status = StatusCode::from_u16(status).unwrap();
        ServiceError { service: "某服務", status, detail: "原因".into(), retry_after: None }.into()
    }

    #[test]
    fn each_kind_of_refusal_tells_the_writer_what_to_do() {
        for (status, hint) in [
            (401, "金鑰不正確"),
            (403, "金鑰不正確"),
            (402, "額度不足"),
            (404, "找不到這個模型"),
            (429, "請求太頻繁"),
            (500, "服務暫時有問題"),
            (503, "服務暫時有問題"),
            (400, "不接受這個請求"),
        ] {
            let text = error(status).to_string();
            assert!(text.starts_with(&format!("某服務 錯誤 {status}")) && text.contains(hint), "{}", text);
            assert!(text.ends_with("\n原因"), "{}", text);
        }
    }

    #[test]
    fn only_a_missing_address_counts_as_a_missing_feature() {
        assert!(is_missing_endpoint(&error(404)) && is_missing_endpoint(&error(405)));
        for status in [400, 401, 429, 500] {
            assert!(!is_missing_endpoint(&error(status)), "{}", status);
        }
        assert!(!is_missing_endpoint(&anyhow::anyhow!("連不上")));
    }
}
