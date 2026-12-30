pub mod gemini_image_api;
pub mod pollinations_api;

#[derive(Debug, thiserror::Error)]
pub enum IllustrationError {
    #[error("資料庫錯誤: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("AI API 錯誤: {0}")]
    AIApi(String),

    #[error("檔案操作錯誤: {0}")]
    FileOperation(#[from] std::io::Error),

    #[error("JSON 解析錯誤: {0}")]
    JsonParse(#[from] serde_json::Error),

    #[error("配置錯誤: {0}")]
    Config(String),

    #[error("服務錯誤: {message}")]
    ServiceError { message: String },
}

pub type Result<T> = std::result::Result<T, IllustrationError>;
