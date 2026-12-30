use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub r#type: Option<String>, // 使用 r#type 因為 type 是 Rust 關鍵字
    pub settings: Option<String>, // JSON 字串
    pub novel_length: Option<String>, // 小說篇幅: short, medium, long
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Chapter {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub content: Option<String>,
    pub order_index: i32,
    pub chapter_number: Option<i32>, // 章節編號
    pub metadata: Option<String>, // JSON 格式的元數據（包含筆記等）
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Character {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub description: Option<String>,
    pub attributes: Option<String>, // JSON 字串
    pub avatar_url: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CharacterRelationship {
    pub id: String,
    pub from_character_id: String,
    pub to_character_id: String,
    pub relationship_type: String,
    pub description: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Setting {
    pub key: String,
    pub value: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

// 新增專案的請求結構
#[derive(Debug, Deserialize)]
pub struct CreateProjectRequest {
    pub name: String,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub r#type: Option<String>,
    pub settings: Option<String>,
    pub novel_length: Option<String>, // 小說篇幅: short, medium, long
}

// 更新專案的請求結構
#[derive(Debug, Deserialize)]
pub struct UpdateProjectRequest {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub r#type: Option<String>,
    pub settings: Option<String>,
    pub novel_length: Option<String>, // 小說篇幅: short, medium, long
}

// 新增章節的請求結構
#[derive(Debug, Deserialize)]
pub struct CreateChapterRequest {
    pub project_id: String,
    pub title: String,
    pub content: Option<String>,
    pub order_index: Option<i32>,
    pub chapter_number: Option<i32>, // 章節編號
}

// 更新章節的請求結構
/// 只更新有給的欄位
#[derive(Debug, Deserialize)]
pub struct UpdateChapterRequest {
    pub id: String,
    pub title: Option<String>,
    pub content: Option<String>,
    pub order_index: Option<i32>,
    pub chapter_number: Option<i32>, // 章節編號
    pub metadata: Option<String>, // JSON 格式的元數據（包含筆記等）
}

#[derive(Debug, Clone, Deserialize)]
pub struct NewRelationship {
    pub to_character_id: String,
    pub relationship_type: String,
    pub description: Option<String>,
}

/// 角色連同他對別人的關係
#[derive(Debug, Clone, Serialize)]
pub struct CharacterProfile {
    #[serde(flatten)]
    pub character: Character,
    pub relationships: Vec<CharacterRelationship>,
}

// 新增角色的請求結構
#[derive(Debug, Deserialize)]
pub struct CreateCharacterRequest {
    pub project_id: String,
    pub name: String,
    pub description: Option<String>,
    pub attributes: Option<String>,
    pub relationships: Option<Vec<NewRelationship>>,
}

// 更新角色的請求結構
#[derive(Debug, Deserialize)]
pub struct UpdateCharacterRequest {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub attributes: Option<String>,
    /// 沒給就不動；有給就換成這一份。只管這個角色對別人的關係，別人對他的不碰
    pub relationships: Option<Vec<NewRelationship>>,
}

// AI 生成歷史記錄模型
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AIGenerationHistory {
    pub id: String,
    pub project_id: String,
    pub chapter_id: String,
    pub provider_id: Option<String>, // AI 提供者 ID
    pub model: String,
    pub prompt: String,
    pub generated_text: String,
    pub parameters: Option<String>, // JSON string
    pub language_purity: Option<f64>,
    pub token_count: Option<i32>,
    pub generation_time_ms: Option<i32>,
    pub selected: bool,
    pub position: Option<i32>,
    pub created_at: DateTime<Utc>,
}

// 新增 AI 生成歷史記錄的請求結構
#[derive(Debug, Deserialize)]
pub struct CreateAIHistoryRequest {
    pub project_id: String,
    pub chapter_id: String,
    pub provider_id: Option<String>, // AI 提供者 ID
    pub model: String,
    pub prompt: String,
    pub generated_text: String,
    pub parameters: Option<String>,
    pub language_purity: Option<f64>,
    pub token_count: Option<i32>,
    pub generation_time_ms: Option<i32>,
    pub position: Option<i32>,
}

// 查詢 AI 生成歷史記錄的請求結構
#[derive(Debug, Deserialize)]
pub struct QueryAIHistoryRequest {
    pub project_id: Option<String>,
    pub chapter_id: Option<String>,
    pub selected_only: Option<bool>,
    pub limit: Option<i32>,
    pub offset: Option<i32>,
}

// AI 提供者模型
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AIProvider {
    pub id: String,
    pub name: String,
    pub provider_type: String, // ollama, openai, gemini, claude, openrouter
    /// 金鑰本身不離開後端，畫面只需要知道有沒有設定
    pub has_api_key: bool,
    /// 舊版留在資料庫裡、還沒能搬進鑰匙圈
    pub key_needs_move: bool,
    pub endpoint: Option<String>,
    pub model: String,
    pub is_enabled: bool,
    pub settings_json: Option<String>, // JSON 格式的額外設定
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

// 新增 AI 提供者的請求結構
#[derive(Deserialize)]
pub struct CreateAIProviderRequest {
    pub name: String,
    pub provider_type: String,
    pub api_key: Option<String>,
    pub endpoint: Option<String>,
    pub model: String,
    pub is_enabled: Option<bool>,
    pub settings_json: Option<String>,
}

// 更新 AI 提供者的請求結構
#[derive(Deserialize)]
pub struct UpdateAIProviderRequest {
    pub id: String,
    pub name: Option<String>,
    /// None 表示不變，空字串表示清除
    pub api_key: Option<String>,
    pub endpoint: Option<String>,
    pub model: Option<String>,
    pub is_enabled: Option<bool>,
    pub settings_json: Option<String>,
}