use crate::database::{connection::create_connection, models::*};
use crate::services::ai_providers::r#trait::ModelInfo;
use crate::services::ai_providers::{AIProviderFactory, ProviderConfig};
use crate::services::http::{check_endpoint, same_origin};
use crate::services::key_store::{
    provider_account, provider_key, system_store, SecretStore, IN_KEYCHAIN,
};
use anyhow::anyhow;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

// 響應結構體
#[derive(Debug, Serialize)]
pub struct AIProviderResponse {
    pub success: bool,
    pub data: Option<AIProvider>,
    pub providers: Option<Vec<AIProvider>>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AIProviderTestResult {
    pub success: bool,
    pub provider_type: String,
    pub models: Option<Vec<serde_json::Value>>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AIGenerationResult {
    pub success: bool,
    pub generated_text: Option<String>,
    pub model: Option<String>,
    pub usage: Option<serde_json::Value>,
    pub provider_id: Option<String>,
    pub error: Option<String>,
}

// 請求結構體
#[derive(Debug, Deserialize)]
pub struct AIGenerationRequestData {
    pub provider_id: String,
    pub model: String,
    pub prompt: String,
    pub system_prompt: Option<String>,
    pub project_id: String,
    pub chapter_id: String,
    pub position: Option<usize>,  // 新增：游標位置，用於上下文構建
    pub temperature: Option<f64>,
    pub max_tokens: Option<i32>,
    pub top_p: Option<f64>,
    pub presence_penalty: Option<f64>,
    pub frequency_penalty: Option<f64>,
    pub stop: Option<Vec<String>>,
}

#[derive(Deserialize)]
pub struct ModelSearchRequest {
    pub provider_id: Option<String>,
    pub provider_type: String,
    pub api_key: Option<String>,
    pub endpoint: Option<String>,
}

const PROVIDER_COLUMNS: &str = "id, name, provider_type, api_key_encrypted, endpoint, model,
     is_enabled, settings_json, created_at, updated_at";

fn provider_from_row(row: &Row) -> rusqlite::Result<(AIProvider, Option<String>)> {
    let stored: Option<String> = row.get("api_key_encrypted")?;
    let stored = stored.filter(|value| !value.is_empty());
    let provider = AIProvider {
        id: row.get("id")?,
        name: row.get("name")?,
        provider_type: row.get("provider_type")?,
        has_api_key: stored.is_some(),
        key_needs_move: stored.as_deref().is_some_and(|value| value != IN_KEYCHAIN),
        endpoint: row.get("endpoint")?,
        model: row.get("model")?,
        is_enabled: row.get("is_enabled")?,
        settings_json: row.get("settings_json")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    };
    Ok((provider, stored))
}

fn find_provider(conn: &Connection, id: &str) -> Result<(AIProvider, Option<String>), String> {
    conn.query_row(
        &format!("SELECT {} FROM ai_providers WHERE id = ?1", PROVIDER_COLUMNS),
        [id],
        provider_from_row,
    )
    .optional()
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "找不到這個 AI 服務，可能已經被刪除".to_string())
}

fn list_providers(conn: &Connection) -> Result<Vec<AIProvider>, String> {
    conn.prepare(&format!("SELECT {} FROM ai_providers ORDER BY created_at", PROVIDER_COLUMNS))
        .and_then(|mut stmt| {
            stmt.query_map([], |row| provider_from_row(row).map(|(provider, _)| provider))?.collect()
        })
        .map_err(|e| e.to_string())
}

/// 本機的 Ollama 不需要金鑰，其他服務每次連線都會帶上金鑰
fn sends_key(provider_type: &str) -> bool {
    provider_type != "ollama"
}

fn load_config(
    conn: &Connection,
    store: &dyn SecretStore,
    id: &str,
) -> Result<ProviderConfig, String> {
    let (provider, stored) = find_provider(conn, id)?;
    Ok(ProviderConfig {
        api_key: provider_key(store, id, stored.as_deref())?,
        endpoint: check_endpoint(provider.endpoint.as_deref(), sends_key(&provider.provider_type))?,
        provider_type: provider.provider_type,
        model: provider.model,
        is_enabled: provider.is_enabled,
    })
}

/// 依服務類型找出使用者設定好的金鑰，給插畫生成使用
pub fn key_for_type(
    conn: &Connection,
    store: &dyn SecretStore,
    provider_type: &str,
) -> Result<Option<String>, String> {
    let found: Option<(String, String)> = conn
        .query_row(
            "SELECT id, api_key_encrypted FROM ai_providers
             WHERE provider_type = ?1 AND is_enabled = 1
               AND api_key_encrypted IS NOT NULL AND api_key_encrypted <> ''
             ORDER BY updated_at DESC LIMIT 1",
            [provider_type],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    match found {
        Some((id, stored)) => provider_key(store, &id, Some(&stored)),
        None => Ok(None),
    }
}

fn insert_provider(
    conn: &mut Connection,
    store: &dyn SecretStore,
    request: CreateAIProviderRequest,
) -> Result<AIProvider, String> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    let key = request.api_key.as_deref().map(str::trim).filter(|key| !key.is_empty());
    let endpoint = check_endpoint(request.endpoint.as_deref(), sends_key(&request.provider_type))?;

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO ai_providers (
            id, name, provider_type, api_key_encrypted, endpoint, model,
            is_enabled, settings_json, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            id,
            request.name,
            request.provider_type,
            key.map(|_| IN_KEYCHAIN),
            endpoint,
            request.model,
            request.is_enabled.unwrap_or(true),
            request.settings_json,
            now
        ],
    )
    .map_err(|e| e.to_string())?;
    if let Some(key) = key {
        store.set(&provider_account(&id), key)?;
    }
    tx.commit().map_err(|e| e.to_string())?;

    find_provider(conn, &id).map(|(provider, _)| provider)
}

fn change_provider(
    conn: &mut Connection,
    store: &dyn SecretStore,
    request: UpdateAIProviderRequest,
) -> Result<(), String> {
    let (current, stored) = find_provider(conn, &request.id)?;
    let new_key = request.api_key.as_deref().map(str::trim);

    let endpoint = match &request.endpoint {
        Some(endpoint) => {
            let endpoint = check_endpoint(Some(endpoint), sends_key(&current.provider_type))?;
            // 換了位址就等於把金鑰交給另一個服務，要使用者自己再輸入一次才算數
            if current.has_api_key
                && new_key.is_none()
                && !same_origin(current.endpoint.as_deref().filter(|e| !e.is_empty()), endpoint.as_deref())
            {
                return Err("服務位址換了，請重新輸入金鑰，避免舊金鑰被送到別的地方".to_string());
            }
            endpoint
        }
        None => current.endpoint,
    };
    let marker = match new_key {
        None => stored,
        Some("") => None,
        Some(_) => Some(IN_KEYCHAIN.to_string()),
    };

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE ai_providers SET name = ?1, api_key_encrypted = ?2, endpoint = ?3, model = ?4,
             is_enabled = ?5, settings_json = ?6, updated_at = ?7
         WHERE id = ?8",
        params![
            request.name.unwrap_or(current.name),
            marker,
            endpoint,
            request.model.unwrap_or(current.model),
            request.is_enabled.unwrap_or(current.is_enabled),
            request.settings_json.or(current.settings_json),
            Utc::now(),
            request.id
        ],
    )
    .map_err(|e| e.to_string())?;
    match new_key {
        None => {}
        Some("") => store.delete(&provider_account(&request.id))?,
        Some(key) => store.set(&provider_account(&request.id), key)?,
    }
    tx.commit().map_err(|e| e.to_string())
}

fn remove_provider(conn: &mut Connection, store: &dyn SecretStore, id: &str) -> Result<(), String> {
    let (_, stored) = find_provider(conn, id)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM ai_providers WHERE id = ?1", [id]).map_err(|e| e.to_string())?;
    if stored.as_deref() == Some(IN_KEYCHAIN) {
        store.delete(&provider_account(id))?;
    }
    tx.commit().map_err(|e| e.to_string())
}

fn done(data: Option<AIProvider>, providers: Option<Vec<AIProvider>>) -> AIProviderResponse {
    AIProviderResponse { success: true, data, providers, error: None }
}

/// 獲取所有AI提供者
#[tauri::command]
pub async fn get_ai_providers() -> Result<AIProviderResponse, String> {
    let conn = create_connection().map_err(|e| e.to_string())?;
    Ok(done(None, Some(list_providers(&conn)?)))
}

/// 創建新的AI提供者
#[tauri::command]
pub async fn create_ai_provider(request: CreateAIProviderRequest) -> Result<AIProviderResponse, String> {
    let mut conn = create_connection().map_err(|e| e.to_string())?;
    Ok(done(Some(insert_provider(&mut conn, system_store(), request)?), None))
}

/// 更新AI提供者
#[tauri::command]
pub async fn update_ai_provider(request: UpdateAIProviderRequest) -> Result<AIProviderResponse, String> {
    let mut conn = create_connection().map_err(|e| e.to_string())?;
    change_provider(&mut conn, system_store(), request)?;
    Ok(done(None, None))
}

/// 刪除AI提供者
#[tauri::command]
pub async fn delete_ai_provider(id: String) -> Result<AIProviderResponse, String> {
    let mut conn = create_connection().map_err(|e| e.to_string())?;
    remove_provider(&mut conn, system_store(), &id)?;
    Ok(done(None, None))
}

fn config_for(id: &str) -> Result<ProviderConfig, String> {
    let conn = create_connection().map_err(|e| e.to_string())?;
    load_config(&conn, system_store(), id)
}

fn models_to_json(models: Vec<ModelInfo>) -> Vec<serde_json::Value> {
    models
        .into_iter()
        .map(|model| {
            serde_json::json!({
                "id": model.id,
                "name": model.name,
                "description": model.description,
                "max_tokens": model.max_tokens,
                "supports_streaming": model.supports_streaming,
                "cost_per_token": model.cost_per_token,
            })
        })
        .collect()
}

/// 連線到服務並取得模型清單
async fn probe(config: ProviderConfig, models_required: bool) -> AIProviderTestResult {
    let outcome = async {
        let provider = AIProviderFactory::create_provider(&config)?;
        if !provider.check_availability().await? {
            return Err(anyhow!("服務不可用，請檢查金鑰與服務位址"));
        }
        match provider.get_models().await {
            Ok(models) => Ok(Some(models_to_json(models))),
            Err(e) if models_required => Err(anyhow!("無法獲取模型列表: {}", e)),
            Err(_) => Ok(None),
        }
    }
    .await;

    let (models, error) = match outcome {
        Ok(models) => (models, None),
        Err(e) => (None, Some(e.to_string())),
    };
    AIProviderTestResult {
        success: error.is_none(),
        provider_type: config.provider_type,
        models,
        error,
    }
}

/// 用表單上還沒儲存的設定組出連線資訊，什麼都不寫進資料庫。
///
/// 編輯既有服務時可以不填金鑰，改用存好的那組，但只能送到原本的位址。
fn search_config(
    conn: &Connection,
    store: &dyn SecretStore,
    request: ModelSearchRequest,
) -> Result<ProviderConfig, String> {
    let endpoint = check_endpoint(request.endpoint.as_deref(), sends_key(&request.provider_type))?;
    let typed = request.api_key.map(|key| key.trim().to_string()).filter(|key| !key.is_empty());
    let api_key = match (typed, &request.provider_id) {
        (None, Some(id)) => {
            let saved = load_config(conn, store, id)?;
            if saved.provider_type != request.provider_type
                || !same_origin(saved.endpoint.as_deref(), endpoint.as_deref())
            {
                return Err("服務位址換了，請重新輸入金鑰再搜尋".to_string());
            }
            saved.api_key
        }
        (typed, _) => typed,
    };
    // 這兩家用一次最小的生成來確認金鑰有效，所以要指定一個模型
    let model = match request.provider_type.as_str() {
        "claude" => "claude-haiku-4-5",
        "gemini" => "gemini-2.5-flash",
        _ => "",
    };
    Ok(ProviderConfig {
        provider_type: request.provider_type,
        api_key,
        endpoint,
        model: model.to_string(),
        is_enabled: true,
    })
}

/// 儲存之前先查有哪些模型可以用
#[tauri::command]
pub async fn search_ai_models(request: ModelSearchRequest) -> Result<AIProviderTestResult, String> {
    let config = {
        let conn = create_connection().map_err(|e| e.to_string())?;
        search_config(&conn, system_store(), request)?
    };
    Ok(probe(config, true).await)
}

/// 測試AI提供者連接
#[tauri::command]
pub async fn test_ai_provider(id: String) -> Result<AIProviderTestResult, String> {
    Ok(probe(config_for(&id)?, false).await)
}

/// 獲取指定AI提供者的可用模型列表
#[tauri::command]
#[allow(non_snake_case)]
pub async fn get_available_models(providerId: String) -> Result<AIProviderTestResult, String> {
    Ok(probe(config_for(&providerId)?, true).await)
}

/// 使用指定提供者生成文本（帶上下文構建）
#[tauri::command]
pub async fn generate_ai_text(request: AIGenerationRequestData) -> Result<AIGenerationResult, String> {
    log::info!("使用AI提供者生成文本（帶上下文）: {} -> {}", request.provider_id, request.model);
    log::info!("項目ID: {}, 章節ID: {}, 位置: {:?}", request.project_id, request.chapter_id, request.position);
    
    let start_time = std::time::Instant::now();
    
    let config = config_for(&request.provider_id)?;
    if !config.is_enabled {
        return Err("這個 AI 服務已停用，請先到 AI 設定啟用".to_string());
    }

    // 🔥 核心修復：添加上下文構建功能（和舊版 generate_with_context 一樣）
    let enhanced_prompt = if let Some(position) = request.position {
        log::info!("構建上下文，位置: {}", position);
        
        // 1. 構建上下文（使用和舊版相同的邏輯）
        match crate::commands::context::build_context(
            request.project_id.clone(),
            request.chapter_id.clone(), 
            position,
            Some("zh-TW".to_string())
        ).await {
            Ok(context) => {
                log::info!("上下文構建成功，長度: {} 字符", context.len());
                
                // 2. 如果設定了最大 token，進行壓縮（和舊版一樣）
                let final_context = if let Some(max_tokens) = request.max_tokens {
                    if max_tokens > 1000 {  // 預留一些空間給生成內容
                        let max_context_tokens = (max_tokens / 2) as usize; // 上下文佔一半 token
                        match crate::commands::context::compress_context(context.clone(), max_context_tokens).await {
                            Ok(compressed) => {
                                log::info!("上下文壓縮成功，從 {} 字符壓縮到 {} 字符", context.len(), compressed.len());
                                compressed
                            }
                            Err(e) => {
                                log::warn!("上下文壓縮失敗，使用原始上下文: {}", e);
                                context
                            }
                        }
                    } else {
                        context
                    }
                } else {
                    context
                };
                
                // 3. 構建完整的提示詞：上下文 + 原始提示
                let full_prompt = if request.prompt.trim().is_empty() {
                    // 如果沒有特別提示，使用預設的續寫提示
                    format!("{}

請根據以上內容繼續創作，保持一致的寫作風格和故事發展。", final_context)
                } else {
                    // 使用自定義提示
                    format!("{}

{}", final_context, request.prompt)
                };
                
                log::info!("最終提示詞長度: {} 字符", full_prompt.len());
                full_prompt
            }
            Err(e) => {
                log::warn!("構建上下文失敗，使用原始提示: {}", e);
                request.prompt.clone()
            }
        }
    } else {
        // 沒有位置信息，直接使用原始提示
        log::info!("沒有位置信息，使用原始提示");
        request.prompt.clone()
    };

    // 創建提供者實例
    let provider_instance = AIProviderFactory::create_provider(&config)
        .map_err(|e| format!("創建提供者實例失敗: {}", e))?;
    
    // 構建生成請求（使用增強的上下文提示詞）
    let generation_request = crate::services::ai_providers::AIGenerationRequest {
        model: request.model.clone(),
        prompt: enhanced_prompt.clone(), // 🔥 使用帶上下文的增強提示詞
        system_prompt: request.system_prompt.clone(),
        params: crate::services::ai_providers::AIGenerationParams {
            temperature: request.temperature.unwrap_or(0.7),
            max_tokens: request.max_tokens.unwrap_or(500), // 🔥 改為 500，適合小說續寫
            top_p: request.top_p,
            presence_penalty: request.presence_penalty,
            frequency_penalty: request.frequency_penalty,
            stop: request.stop.clone(),
        },
    };
    
    // 生成文本
    match provider_instance.generate_text(generation_request).await {
        Ok(response) => {
            let generation_time_ms = start_time.elapsed().as_millis() as i32;

            // 🔥 修復：實現歷史記錄保存功能
            let save_history_result = {
                use crate::commands::ai_history::create_ai_history;
                use crate::database::models::CreateAIHistoryRequest;

                let history_request = CreateAIHistoryRequest {
                    project_id: request.project_id.clone(),
                    chapter_id: request.chapter_id.clone(),
                    provider_id: Some(request.provider_id.clone()),
                    model: request.model.clone(),
                    prompt: enhanced_prompt.clone(), // 保存實際使用的完整提示詞
                    generated_text: response.text.clone(),
                    parameters: Some(serde_json::json!({
                        "temperature": request.temperature.unwrap_or(0.7),
                        "max_tokens": request.max_tokens.unwrap_or(500),
                        "top_p": request.top_p,
                        "presence_penalty": request.presence_penalty,
                        "frequency_penalty": request.frequency_penalty,
                        "stop": request.stop
                    }).to_string()),
                    language_purity: None, // 可以後續實現語言純度分析
                    token_count: response.usage.as_ref().and_then(|u| u.total_tokens),
                    generation_time_ms: Some(generation_time_ms),
                    position: request.position.map(|p| p as i32),
                };

                create_ai_history(history_request).await
            };

            // 記錄歷史保存結果
            match save_history_result {
                Ok(history) => {
                    log::info!("✅ 成功保存AI生成歷史記錄: {}", history.id);
                }
                Err(e) => {
                    log::warn!("⚠️ 保存AI生成歷史記錄失敗: {}", e);
                    // 不影響主要功能，只是記錄警告
                }
            }
            
            Ok(AIGenerationResult {
                success: true,
                generated_text: Some(response.text),
                model: Some(response.model),
                usage: response.usage.map(|usage| serde_json::json!({
                    "prompt_tokens": usage.prompt_tokens,
                    "completion_tokens": usage.completion_tokens,
                    "total_tokens": usage.total_tokens,
                })),
                provider_id: Some(request.provider_id),
                error: None,
            })
        }
        Err(e) => {
            Ok(AIGenerationResult {
                success: false,
                generated_text: None,
                model: None,
                usage: None,
                provider_id: Some(request.provider_id),
                error: Some(e.to_string()),
            })
        }
    }
}

/// 獲取支援的AI提供者類型
#[tauri::command]
pub async fn get_supported_ai_provider_types() -> Result<Vec<String>, String> {
    Ok(AIProviderFactory::supported_providers().iter().map(|s| s.to_string()).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::migrations::run_migrations;
    use crate::services::http::test_server::{reply, serve};
    use crate::services::key_store::memory::MemoryStore;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use tauri::async_runtime::block_on;

    const KEY: &str = "fake-key-1111";
    const NEW_KEY: &str = "fake-key-2222";

    fn database() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("DELETE FROM ai_providers", []).unwrap();
        conn
    }

    fn new_request(provider_type: &str, key: Option<&str>, endpoint: Option<&str>) -> CreateAIProviderRequest {
        CreateAIProviderRequest {
            name: "我的服務".to_string(),
            provider_type: provider_type.to_string(),
            api_key: key.map(String::from),
            endpoint: endpoint.map(String::from),
            model: "m".to_string(),
            is_enabled: None,
            settings_json: None,
        }
    }

    fn update(id: &str) -> UpdateAIProviderRequest {
        UpdateAIProviderRequest {
            id: id.to_string(),
            name: None,
            api_key: None,
            endpoint: None,
            model: None,
            is_enabled: None,
            settings_json: None,
        }
    }

    fn search(id: Option<&str>, key: Option<&str>, endpoint: Option<&str>) -> ModelSearchRequest {
        ModelSearchRequest {
            provider_id: id.map(String::from),
            provider_type: "openai".to_string(),
            api_key: key.map(String::from),
            endpoint: endpoint.map(String::from),
        }
    }

    fn key_of(conn: &Connection, store: &MemoryStore, id: &str) -> Option<String> {
        load_config(conn, store, id).unwrap().api_key
    }

    #[test]
    fn the_screen_only_learns_whether_a_key_exists() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let created = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).unwrap();
        insert_provider(&mut conn, &store, new_request("ollama", None, None)).unwrap();

        let listed = list_providers(&conn).unwrap();
        assert_eq!(listed.len(), 2);
        let with_key: Vec<_> = listed.iter().filter(|p| p.has_api_key).map(|p| p.provider_type.as_str()).collect();
        assert_eq!(with_key, ["openai"]);
        assert!(listed.iter().all(|p| !p.key_needs_move));
        let shown = serde_json::to_string(&done(Some(created), Some(listed))).unwrap();
        assert!(!shown.contains(KEY) && !shown.contains(&STANDARD.encode(KEY)));
        let stored: String = conn
            .query_row("SELECT api_key_encrypted FROM ai_providers WHERE provider_type = 'openai'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(stored, IN_KEYCHAIN);
    }

    #[test]
    fn editing_keeps_replaces_or_clears_the_key() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).unwrap().id;

        change_provider(&mut conn, &store, UpdateAIProviderRequest { name: Some("改名".into()), ..update(&id) }).unwrap();
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(KEY));
        assert_eq!(list_providers(&conn).unwrap()[0].name, "改名");

        change_provider(&mut conn, &store, UpdateAIProviderRequest { api_key: Some(NEW_KEY.into()), ..update(&id) }).unwrap();
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(NEW_KEY));

        change_provider(&mut conn, &store, UpdateAIProviderRequest { api_key: Some("".into()), ..update(&id) }).unwrap();
        assert_eq!(key_of(&conn, &store, &id), None);
        assert_eq!(store.get(&provider_account(&id)).unwrap(), None);
        assert!(change_provider(&mut conn, &store, update("missing")).is_err());
    }

    /// 只要能改位址又沿用舊金鑰，就等於能把金鑰騙出來
    #[test]
    fn a_saved_key_never_follows_a_new_address() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), Some("https://a.com/v1"))).unwrap().id;
        let moved = |endpoint: &str, key: Option<&str>| UpdateAIProviderRequest {
            endpoint: Some(endpoint.into()),
            api_key: key.map(String::from),
            ..update(&id)
        };

        for elsewhere in ["https://evil.com/v1", "https://a.com:444/v1", ""] {
            assert!(change_provider(&mut conn, &store, moved(elsewhere, None)).is_err(), "{}", elsewhere);
            assert!(search_config(&conn, &store, search(Some(&id), None, Some(elsewhere))).is_err());
        }
        assert_eq!(load_config(&conn, &store, &id).unwrap().endpoint.as_deref(), Some("https://a.com/v1"));

        change_provider(&mut conn, &store, moved("https://a.com/v2", None)).unwrap();
        change_provider(&mut conn, &store, moved("https://b.com", Some(NEW_KEY))).unwrap();
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(NEW_KEY));
        assert!(insert_provider(&mut conn, &store, new_request("openai", Some(KEY), Some("http://a.com"))).is_err());
    }

    #[test]
    fn a_locked_keychain_leaves_everything_as_it_was() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).unwrap().id;
        store.lock_out(true);

        assert!(insert_provider(&mut conn, &store, new_request("claude", Some(KEY), None)).is_err());
        let changed = UpdateAIProviderRequest {
            name: Some("改名".into()),
            api_key: Some(NEW_KEY.into()),
            ..update(&id)
        };
        assert!(change_provider(&mut conn, &store, changed).is_err());
        assert!(remove_provider(&mut conn, &store, &id).is_err());
        assert!(load_config(&conn, &store, &id).is_err());

        store.lock_out(false);
        let listed = list_providers(&conn).unwrap();
        assert_eq!((listed.len(), listed[0].name.as_str()), (1, "我的服務"));
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(KEY));
    }

    #[test]
    fn deleting_a_service_deletes_its_key() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).unwrap().id;
        remove_provider(&mut conn, &store, &id).unwrap();
        assert_eq!(store.get(&provider_account(&id)).unwrap(), None);
        assert!(list_providers(&conn).unwrap().is_empty());
    }

    #[test]
    fn a_key_still_in_the_database_works_and_is_flagged() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openrouter", None, None)).unwrap().id;
        conn.execute("UPDATE ai_providers SET api_key_encrypted = ?1", [STANDARD.encode(KEY)]).unwrap();

        assert!(list_providers(&conn).unwrap()[0].key_needs_move);
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(KEY));
        assert_eq!(key_for_type(&conn, &store, "openrouter").unwrap().as_deref(), Some(KEY));
        assert_eq!(key_for_type(&conn, &store, "gemini").unwrap(), None);
        change_provider(&mut conn, &store, UpdateAIProviderRequest { is_enabled: Some(false), ..update(&id) }).unwrap();
        assert_eq!(key_for_type(&conn, &store, "openrouter").unwrap(), None);
    }

    #[test]
    fn searching_models_uses_the_saved_key_without_saving_anything() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let body = r#"{"object":"list","data":[{"id":"gpt-x","object":"model","created":1,"owned_by":"o"}]}"#;
        let (url, requests) = serve(vec![reply("200 OK", "", body), reply("200 OK", "", body)]);
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), Some(&url))).unwrap().id;

        let config = search_config(&conn, &store, search(Some(&id), None, Some(&url))).unwrap();
        let result = block_on(probe(config, true));
        assert!(result.success, "{:?}", result.error);
        assert_eq!(result.models.unwrap()[0]["id"], "gpt-x");
        assert!(requests.recv().unwrap().contains(&format!("Bearer {}", KEY)));
        assert_eq!(list_providers(&conn).unwrap().len(), 1);
    }

    #[test]
    fn a_blank_key_field_means_use_the_saved_one() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).unwrap().id;
        let config = search_config(&conn, &store, search(Some(&id), Some("  "), None)).unwrap();
        assert_eq!(config.api_key.as_deref(), Some(KEY));
    }

    #[test]
    fn only_services_without_a_key_may_use_plain_http_elsewhere() {
        let (conn, store) = (database(), MemoryStore::default());
        let at = |provider_type: &str| {
            let request = ModelSearchRequest {
                provider_type: provider_type.to_string(),
                ..search(None, None, Some("http://ollama.example:11434"))
            };
            search_config(&conn, &store, request)
        };
        assert!(at("ollama").is_ok());
        assert!(at("openai").is_err());
    }

    #[test]
    fn services_checked_by_generating_get_a_model_to_generate_with() {
        let (conn, store) = (database(), MemoryStore::default());
        for provider_type in ["claude", "gemini"] {
            let request = ModelSearchRequest {
                provider_type: provider_type.to_string(),
                ..search(None, Some(KEY), None)
            };
            let model = search_config(&conn, &store, request).unwrap().model;
            assert!(model.starts_with(provider_type), "{}", model);
        }
    }

    #[test]
    fn a_refused_connection_is_explained_without_the_key() {
        let (url, _requests) = serve(vec![reply("401 Unauthorized", "", &format!("bad key {}", KEY)); 4]);
        for provider_type in ["openai", "claude", "gemini", "openrouter"] {
            for endpoint in [url.as_str(), "http://127.0.0.1:1"] {
                let config = ProviderConfig {
                    provider_type: provider_type.to_string(),
                    api_key: Some(KEY.to_string()),
                    endpoint: Some(endpoint.to_string()),
                    model: "m".to_string(),
                    is_enabled: true,
                };
                let provider = AIProviderFactory::create_provider(&config).unwrap();
                let request = crate::services::ai_providers::AIGenerationRequest {
                    model: "m".to_string(),
                    prompt: "hi".to_string(),
                    system_prompt: None,
                    params: Default::default(),
                };
                let error = block_on(provider.generate_text(request)).unwrap_err().to_string();
                assert!(!error.contains(KEY), "{}: {}", provider_type, error);
            }
        }
    }
}
