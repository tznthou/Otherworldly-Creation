// AI 提供者模組
pub mod r#trait;
pub mod security;
mod chat;
mod claude;
mod gemini;
mod ollama;
mod openai;
mod openrouter;
pub(crate) mod request;
mod story_text;
#[cfg(test)]
mod hostile_server_tests;
#[cfg(test)]
mod ordinary_reply_tests;

pub use r#trait::{
    create_provider, destination, AIGenerationParams, AIGenerationRequest, ModelInfo, ProviderConfig, SUPPORTED_PROVIDERS,
};
