//! 各家服務共用的送出請求與錯誤說明

use std::fmt;

use anyhow::Result;
use reqwest::{RequestBuilder, StatusCode};
use serde::de::DeserializeOwned;

use crate::services::http;

/// 服務有回應，但回的是錯誤
#[derive(Debug)]
pub struct ServiceError {
    service: &'static str,
    status: StatusCode,
    detail: String,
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

pub async fn send<T: DeserializeOwned>(
    service: &'static str,
    request: RequestBuilder,
    secret: Option<&str>,
) -> Result<T> {
    let (status, body) = http::exchange(request).await.map_err(anyhow::Error::msg)?;
    if status.is_success() {
        return http::parse_json(&body).map_err(anyhow::Error::msg);
    }
    Err(ServiceError { service, status, detail: http::error_excerpt(&body, secret) }.into())
}
