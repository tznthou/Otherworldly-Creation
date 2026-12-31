use crate::commands::ai_history::create_ai_history;
use crate::database::{connection::create_connection, models::*};
use crate::services::ai_providers::{
    create_provider, destination, AIGenerationParams, AIGenerationRequest, ModelInfo, ProviderConfig,
    SUPPORTED_PROVIDERS,
};
use crate::services::http::check_endpoint;
use crate::services::key_store::{
    account_in_use, is_in_keychain, keep_key_if_saved, provider_account, provider_key, system_store, SecretStore,
    IN_KEYCHAIN_BOUND,
};
use crate::services::story_prompt::{continuation_prompt, Continuation, SYSTEM_PROMPT};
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

/// 續寫請求。只帶游標前後的文字，角色、前情和提示詞都由後端準備
#[derive(Debug, Deserialize)]
pub struct AIGenerationRequestData {
    pub provider_id: String,
    pub model: String,
    pub project_id: String,
    pub chapter_id: String,
    pub text_before: String,
    pub text_after: String,
    /// 前面章節最多帶入幾個字
    pub earlier_chapters_chars: usize,
    pub temperature: f64,
    /// 希望寫多長
    pub max_tokens: i32,
    pub top_p: Option<f64>,
    pub presence_penalty: Option<f64>,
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

const PROVIDER_GONE: &str = "找不到這個 AI 服務，可能已經被刪除";

fn provider_from_row(row: &Row) -> rusqlite::Result<(AIProvider, Option<String>)> {
    let stored: Option<String> = row.get("api_key_encrypted")?;
    let stored = stored.filter(|value| !value.is_empty());
    let provider = AIProvider {
        id: row.get("id")?,
        name: row.get("name")?,
        provider_type: row.get("provider_type")?,
        has_api_key: stored.is_some(),
        key_needs_move: stored.as_deref().is_some_and(|value| !is_in_keychain(value)),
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
    .ok_or_else(|| PROVIDER_GONE.to_string())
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
    let goes_to = destination(&provider.provider_type, provider.endpoint.as_deref());
    Ok(ProviderConfig {
        api_key: provider_key(store, id, &goes_to, stored.as_deref())?,
        endpoint: check_endpoint(provider.endpoint.as_deref(), sends_key(&provider.provider_type))?,
        provider_type: provider.provider_type,
        is_enabled: provider.is_enabled,
    })
}

/// 依服務類型找出使用者設定好的連線，給插畫生成使用。位址跟著金鑰走，不把金鑰送去別的地方。
/// 有金鑰但停用時照實說，不叫使用者再輸入一次
pub fn config_for_type(
    conn: &Connection,
    store: &dyn SecretStore,
    provider_type: &str,
) -> Result<ProviderConfig, String> {
    let found: Option<(String, bool)> = conn
        .query_row(
            "SELECT id, is_enabled FROM ai_providers
             WHERE provider_type = ?1
               AND api_key_encrypted IS NOT NULL AND api_key_encrypted <> ''
             ORDER BY is_enabled DESC, updated_at DESC LIMIT 1",
            [provider_type],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    match found {
        Some((id, true)) => load_config(conn, store, &id),
        Some(_) => Err("這個服務目前停用，請先到 AI 設定啟用".to_string()),
        None => Err("還沒有設定這個服務的金鑰，請先到 AI 設定新增".to_string()),
    }
}

fn insert_provider(
    conn: &Connection,
    store: &dyn SecretStore,
    request: CreateAIProviderRequest,
) -> Result<AIProvider, String> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    let key = request.api_key.as_deref().map(str::trim).filter(|key| !key.is_empty());
    let endpoint = check_endpoint(request.endpoint.as_deref(), sends_key(&request.provider_type))?;
    let account = provider_account(&id, &destination(&request.provider_type, endpoint.as_deref()));

    let save = || {
        conn.execute(
            "INSERT INTO ai_providers (
                id, name, provider_type, api_key_encrypted, endpoint, model,
                is_enabled, settings_json, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
            params![
                id,
                request.name,
                request.provider_type,
                key.map(|_| IN_KEYCHAIN_BOUND),
                endpoint,
                request.model,
                request.is_enabled.unwrap_or(true),
                request.settings_json,
                now
            ],
        )
        .map_err(|e| e.to_string())
    };
    match key {
        Some(key) => keep_key_if_saved(store, &account, key, save)?,
        None => save()?,
    };

    find_provider(conn, &id).map(|(provider, _)| provider)
}

fn change_provider(
    conn: &Connection,
    store: &dyn SecretStore,
    request: UpdateAIProviderRequest,
) -> Result<(), String> {
    let (current, stored) = find_provider(conn, &request.id)?;
    let new_key = request.api_key.as_deref().map(str::trim);
    let went_to = destination(&current.provider_type, current.endpoint.as_deref());
    let old_account = account_in_use(&request.id, &went_to, stored.as_deref());

    let endpoint = match &request.endpoint {
        Some(endpoint) => {
            let endpoint = check_endpoint(Some(endpoint), sends_key(&current.provider_type))?;
            // 換了位址就等於把金鑰交給另一個服務，要使用者自己再輸入一次才算數
            if current.has_api_key
                && new_key.is_none()
                && went_to != destination(&current.provider_type, endpoint.as_deref())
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
        Some(_) => Some(IN_KEYCHAIN_BOUND.to_string()),
    };
    let account = provider_account(&request.id, &destination(&current.provider_type, endpoint.as_deref()));

    let save = || {
        let changed = conn
            .execute(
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
        if changed == 0 {
            return Err(PROVIDER_GONE.to_string());
        }
        Ok(())
    };
    match new_key {
        None => save(),
        Some("") => old_account.map_or(Ok(()), |old| store.delete(&old)).and_then(|_| save()),
        Some(key) => {
            keep_key_if_saved(store, &account, key, save)?;
            // 給舊位址的那組用不到了。新的已經存好，刪不掉也不算失敗
            if let Some(old) = old_account.filter(|old| *old != account) {
                if let Err(e) = store.delete(&old) {
                    log::warn!("換了服務位址，但給舊位址的金鑰還留在鑰匙圈: {}", e);
                }
            }
            Ok(())
        }
    }
}

fn remove_provider(conn: &Connection, store: &dyn SecretStore, id: &str) -> Result<(), String> {
    let (provider, stored) = find_provider(conn, id)?;
    let goes_to = destination(&provider.provider_type, provider.endpoint.as_deref());
    if let Some(account) = account_in_use(id, &goes_to, stored.as_deref()) {
        store.delete(&account)?;
    }
    conn.execute("DELETE FROM ai_providers WHERE id = ?1", [id]).map(|_| ()).map_err(|e| e.to_string())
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
    let conn = create_connection().map_err(|e| e.to_string())?;
    Ok(done(Some(insert_provider(&conn, system_store(), request)?), None))
}

/// 更新AI提供者
#[tauri::command]
pub async fn update_ai_provider(request: UpdateAIProviderRequest) -> Result<AIProviderResponse, String> {
    let conn = create_connection().map_err(|e| e.to_string())?;
    change_provider(&conn, system_store(), request)?;
    Ok(done(None, None))
}

/// 刪除AI提供者
#[tauri::command]
pub async fn delete_ai_provider(id: String) -> Result<AIProviderResponse, String> {
    let conn = create_connection().map_err(|e| e.to_string())?;
    remove_provider(&conn, system_store(), &id)?;
    Ok(done(None, None))
}

fn config_for(id: &str) -> Result<ProviderConfig, String> {
    let conn = create_connection().map_err(|e| e.to_string())?;
    load_config(&conn, system_store(), id)
}

fn models_to_json(models: Vec<ModelInfo>) -> Vec<serde_json::Value> {
    models
        .into_iter()
        .map(|model| serde_json::json!({ "id": model.id, "name": model.name, "description": model.description }))
        .collect()
}

/// 連線到服務並取得模型清單，清單拿得到就代表位址和金鑰都對
async fn probe(config: ProviderConfig) -> AIProviderTestResult {
    let outcome = match create_provider(&config) {
        Ok(provider) => provider.get_models().await,
        Err(e) => Err(e),
    };
    let (models, error) = match outcome {
        Ok(models) => (Some(models_to_json(models)), None),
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
                || destination(&saved.provider_type, saved.endpoint.as_deref())
                    != destination(&request.provider_type, endpoint.as_deref())
            {
                return Err("服務位址換了，請重新輸入金鑰再搜尋".to_string());
            }
            saved.api_key
        }
        (typed, _) => typed,
    };
    Ok(ProviderConfig {
        provider_type: request.provider_type,
        api_key,
        endpoint,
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
    Ok(probe(config).await)
}

/// 測試AI提供者連接
#[tauri::command]
pub async fn test_ai_provider(id: String) -> Result<AIProviderTestResult, String> {
    Ok(probe(config_for(&id)?).await)
}

/// 獲取指定AI提供者的可用模型列表
#[tauri::command]
#[allow(non_snake_case)]
pub async fn get_available_models(providerId: String) -> Result<AIProviderTestResult, String> {
    Ok(probe(config_for(&providerId)?).await)
}

fn enabled_config_for(id: &str) -> Result<ProviderConfig, String> {
    let config = config_for(id)?;
    if config.is_enabled {
        Ok(config)
    } else {
        Err("這個 AI 服務已停用，請先到 AI 設定啟用".to_string())
    }
}

/// 從游標的位置接著寫，並留下一筆生成紀錄
#[tauri::command]
pub async fn generate_ai_text(request: AIGenerationRequestData) -> Result<AIGenerationResult, String> {
    let started = std::time::Instant::now();
    let config = enabled_config_for(&request.provider_id)?;
    let prompt = {
        let conn = create_connection().map_err(|e| e.to_string())?;
        continuation_prompt(
            &conn,
            &Continuation {
                project_id: &request.project_id,
                chapter_id: &request.chapter_id,
                before: &request.text_before,
                after: &request.text_after,
                earlier_chars: request.earlier_chapters_chars,
                length: request.max_tokens,
            },
        )?
    };
    let generation = AIGenerationRequest {
        model: request.model.clone(),
        prompt: prompt.clone(),
        system_prompt: Some(SYSTEM_PROMPT.to_string()),
        params: AIGenerationParams {
            temperature: request.temperature,
            // 字數寫在提示詞裡。上限放寬一倍，才不會在句子中間被切斷
            max_tokens: request.max_tokens.saturating_mul(2),
            top_p: request.top_p,
            presence_penalty: request.presence_penalty,
        },
    };
    let response = match create_provider(&config) {
        Ok(provider) => provider.generate_text(generation).await,
        Err(e) => Err(e),
    };
    let response = match response {
        Ok(response) => response,
        Err(e) => {
            return Ok(AIGenerationResult {
                success: false,
                generated_text: None,
                model: None,
                usage: None,
                provider_id: Some(request.provider_id),
                error: Some(e.to_string()),
            })
        }
    };

    let history = CreateAIHistoryRequest {
        project_id: request.project_id,
        chapter_id: request.chapter_id,
        provider_id: Some(request.provider_id.clone()),
        model: request.model,
        prompt,
        generated_text: response.text.clone(),
        parameters: Some(
            serde_json::json!({
                "temperature": request.temperature,
                "max_tokens": request.max_tokens,
                "top_p": request.top_p,
                "presence_penalty": request.presence_penalty,
            })
            .to_string(),
        ),
        language_purity: None,
        token_count: response.usage.as_ref().and_then(|usage| usage.total_tokens),
        generation_time_ms: Some(started.elapsed().as_millis() as i32),
        position: Some(request.text_before.chars().count() as i32),
    };
    // 已經寫好的內容比紀錄重要，紀錄存不進去也要把內容交給使用者
    if let Err(e) = create_ai_history(history).await {
        log::warn!("AI 生成紀錄沒有存成功: {}", e);
    }

    Ok(AIGenerationResult {
        success: true,
        generated_text: Some(response.text),
        model: Some(response.model),
        usage: response.usage.map(|usage| {
            serde_json::json!({
                "prompt_tokens": usage.prompt_tokens,
                "completion_tokens": usage.completion_tokens,
                "total_tokens": usage.total_tokens,
            })
        }),
        provider_id: Some(request.provider_id),
        error: None,
    })
}

/// 問 AI 一個和稿子無關的問題，例如分析匯入的小說。不留生成紀錄
#[tauri::command]
#[allow(non_snake_case)]
pub async fn ask_ai(providerId: String, model: String, prompt: String) -> Result<String, String> {
    let provider = create_provider(&enabled_config_for(&providerId)?).map_err(|e| e.to_string())?;
    let params = AIGenerationParams { temperature: 0.3, ..Default::default() };
    provider
        .generate_text(AIGenerationRequest { model, prompt, system_prompt: None, params })
        .await
        .map(|response| response.text)
        .map_err(|e| e.to_string())
}

/// 獲取支援的AI提供者類型
#[tauri::command]
pub async fn get_supported_ai_provider_types() -> Result<Vec<String>, String> {
    Ok(SUPPORTED_PROVIDERS.map(String::from).to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::migrations::run_migrations;
    use crate::services::http::test_server::{reply, serve};
    use crate::services::key_store::{memory::MemoryStore, IN_KEYCHAIN};
    use base64::{engine::general_purpose::STANDARD, Engine};
    use tauri::async_runtime::block_on;

    const KEY: &str = "fake-key-1111";
    const NEW_KEY: &str = "fake-key-2222";
    const OPENAI: &str = "https://api.openai.com";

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
        assert_eq!(stored, IN_KEYCHAIN_BOUND);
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
        assert_eq!(store.get(&provider_account(&id, OPENAI)).unwrap(), None);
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

        let cleared = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), Some("https://c.com"))).unwrap().id;
        change_provider(&mut conn, &store, UpdateAIProviderRequest { id: cleared.clone(), ..moved("https://d.com", Some("")) }).unwrap();
        assert_eq!(store.get(&provider_account(&cleared, "https://c.com")).unwrap(), None, "清掉的是原本那組");

        change_provider(&mut conn, &store, moved("https://a.com/v2", None)).unwrap();
        change_provider(&mut conn, &store, moved("https://b.com", Some(NEW_KEY))).unwrap();
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(NEW_KEY));
        assert_eq!(store.get(&provider_account(&id, "https://a.com")).unwrap(), None, "給舊位址的不留著");
        assert!(insert_provider(&mut conn, &store, new_request("openai", Some(KEY), Some("http://a.com"))).is_err());
    }

    #[test]
    fn a_saved_key_is_not_used_for_another_kind_of_service() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let gateway = Some("https://a.com/v1");
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), gateway)).unwrap().id;
        let ask = |provider_type: &str| {
            let request = ModelSearchRequest { provider_type: provider_type.to_string(), ..search(Some(&id), None, gateway) };
            search_config(&conn, &store, request).map(|config| config.api_key)
        };
        assert_eq!(ask("openai").unwrap().as_deref(), Some(KEY));
        assert!(ask("claude").is_err());
    }

    /// 照提示文字填了官方位址，和留空是同一個地方
    #[test]
    fn typing_the_official_address_changes_nothing() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).unwrap().id;
        let official = Some("https://api.openai.com/v1");

        let config = search_config(&conn, &store, search(Some(&id), None, official)).unwrap();
        assert_eq!(config.api_key.as_deref(), Some(KEY));
        change_provider(&mut conn, &store, UpdateAIProviderRequest { endpoint: official.map(String::from), ..update(&id) }).unwrap();
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(KEY));
    }

    /// 啟動時沒換成功的舊名稱，照樣要能用、能換、能刪
    #[test]
    fn a_key_under_its_old_name_still_works() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let mut under_old_name = || {
            let id = insert_provider(&mut conn, &store, new_request("openai", None, None)).unwrap().id;
            conn.execute("UPDATE ai_providers SET api_key_encrypted = ?1 WHERE id = ?2", [IN_KEYCHAIN, &id]).unwrap();
            store.set(&format!("ai-provider:{}", id), KEY).unwrap();
            id
        };
        let (changed, removed) = (under_old_name(), under_old_name());
        assert!(list_providers(&conn).unwrap().iter().all(|p| p.has_api_key && !p.key_needs_move));
        assert_eq!(key_of(&conn, &store, &changed).as_deref(), Some(KEY));

        change_provider(&mut conn, &store, UpdateAIProviderRequest { api_key: Some(NEW_KEY.into()), ..update(&changed) }).unwrap();
        assert_eq!(key_of(&conn, &store, &changed).as_deref(), Some(NEW_KEY));
        remove_provider(&mut conn, &store, &removed).unwrap();
        remove_provider(&mut conn, &store, &changed).unwrap();
        assert!(store.is_empty());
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
        for endpoint in [None, Some("https://a.com/v1")] {
            let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), endpoint)).unwrap().id;
            assert!(!store.is_empty());
            remove_provider(&mut conn, &store, &id).unwrap();
            assert!(store.is_empty(), "{:?}", endpoint);
        }
        assert!(list_providers(&conn).unwrap().is_empty());
    }

    #[test]
    fn a_service_stays_listed_until_its_key_is_really_gone() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).unwrap().id;
        let cleared = || UpdateAIProviderRequest { api_key: Some(String::new()), ..update(&id) };
        store.keep_what_it_deletes(true);
        assert!(change_provider(&mut conn, &store, cleared()).is_err());
        assert!(remove_provider(&mut conn, &store, &id).is_err());
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(KEY), "刪不掉時要看得到這個服務，才能再刪一次");

        store.keep_what_it_deletes(false);
        change_provider(&mut conn, &store, cleared()).unwrap();
        assert!(store.is_empty());
        remove_provider(&mut conn, &store, &id).unwrap();
        assert!(list_providers(&conn).unwrap().is_empty());
    }

    #[test]
    fn a_key_still_in_the_database_works_and_is_flagged() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openrouter", None, None)).unwrap().id;
        conn.execute("UPDATE ai_providers SET api_key_encrypted = ?1", [STANDARD.encode(KEY)]).unwrap();

        assert!(list_providers(&conn).unwrap()[0].key_needs_move);
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(KEY));
        let config = config_for_type(&conn, &store, "openrouter").unwrap();
        assert_eq!((config.api_key.as_deref(), config.endpoint), (Some(KEY), None));
        assert!(config_for_type(&conn, &store, "gemini").err().unwrap().contains("還沒有設定"));
        change_provider(&mut conn, &store, UpdateAIProviderRequest { is_enabled: Some(false), ..update(&id) }).unwrap();
        assert!(config_for_type(&conn, &store, "openrouter").err().unwrap().contains("停用"));
    }

    #[test]
    fn searching_models_uses_the_saved_key_without_saving_anything() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let body = r#"{"object":"list","data":[{"id":"gpt-x","object":"model","created":1,"owned_by":"o"}]}"#;
        let (url, requests) = serve(vec![reply("200 OK", "", body)]);
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), Some(&url))).unwrap().id;

        let config = search_config(&conn, &store, search(Some(&id), None, Some(&url))).unwrap();
        let result = block_on(probe(config));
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
    fn a_refused_connection_is_explained_without_the_key() {
        let (url, _requests) = serve(vec![reply("401 Unauthorized", "", &format!("bad key {}", KEY)); 4]);
        for provider_type in ["openai", "claude", "gemini", "openrouter"] {
            for endpoint in [url.as_str(), "http://127.0.0.1:1"] {
                let config = ProviderConfig {
                    provider_type: provider_type.to_string(),
                    api_key: Some(KEY.to_string()),
                    endpoint: Some(endpoint.to_string()),
                    is_enabled: true,
                };
                let provider = create_provider(&config).unwrap();
                let request = AIGenerationRequest {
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

    /// 有稿子的資料庫檔，以及「另一條連線現在存不存得進去」
    fn database_with_a_chapter() -> (tempfile::TempDir, Connection, impl Fn() + Send + Clone + 'static) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("book.db");
        let conn = Connection::open(&path).unwrap();
        conn.pragma_update(None, "journal_mode", "WAL").unwrap();
        run_migrations(&conn).unwrap();
        conn.execute_batch(
            "DELETE FROM ai_providers;
             INSERT INTO projects (id, name) VALUES ('p', '書');
             INSERT INTO chapters (id, project_id, title, content, order_index) VALUES ('c', 'p', '一', '[]', 0);",
        )
        .unwrap();
        let save = move || {
            let other = Connection::open(&path).unwrap();
            other.busy_timeout(std::time::Duration::ZERO).unwrap();
            other.execute("UPDATE chapters SET content = '[1]' WHERE id = 'c'", []).expect("授權視窗開著時稿子要存得進去");
        };
        (dir, conn, save)
    }

    #[test]
    fn the_manuscript_can_be_saved_while_a_keychain_dialog_is_open() {
        let (_dir, mut conn, save) = database_with_a_chapter();
        let store = MemoryStore::default();
        store.while_dialog_is_open(save);

        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).unwrap().id;
        change_provider(&mut conn, &store, UpdateAIProviderRequest { api_key: Some(NEW_KEY.into()), ..update(&id) }).unwrap();
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(NEW_KEY));
        change_provider(&mut conn, &store, UpdateAIProviderRequest { api_key: Some(String::new()), ..update(&id) }).unwrap();
        assert_eq!(key_of(&conn, &store, &id), None);
        change_provider(&mut conn, &store, UpdateAIProviderRequest { api_key: Some(KEY.into()), ..update(&id) }).unwrap();
        remove_provider(&mut conn, &store, &id).unwrap();
        assert_eq!(store.get(&provider_account(&id, OPENAI)).unwrap(), None);
    }

    #[test]
    fn a_key_does_not_stay_behind_when_the_settings_cannot_be_saved() {
        let (mut conn, store) = (database(), MemoryStore::default());
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), Some("https://old.example"))).unwrap().id;
        conn.execute_batch(
            "CREATE TRIGGER no_update BEFORE UPDATE ON ai_providers BEGIN SELECT RAISE(ABORT, '磁碟滿了'); END;
             CREATE TRIGGER no_insert BEFORE INSERT ON ai_providers BEGIN SELECT RAISE(ABORT, '磁碟滿了'); END;",
        )
        .unwrap();

        // 新位址沒存成：給它的金鑰不留著，舊位址照樣用原本那組
        let moved = UpdateAIProviderRequest {
            api_key: Some(NEW_KEY.into()),
            endpoint: Some("https://new.example".into()),
            ..update(&id)
        };
        assert!(change_provider(&mut conn, &store, moved).unwrap_err().contains("磁碟滿了"));
        assert_eq!(key_of(&conn, &store, &id).as_deref(), Some(KEY));
        store.delete(&provider_account(&id, "https://old.example")).unwrap();
        assert!(store.is_empty());

        assert!(insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).is_err());
        assert!(store.is_empty());
    }

    #[test]
    fn a_service_deleted_while_the_dialog_was_open_gets_no_key() {
        let (dir, mut conn, _) = database_with_a_chapter();
        let store = MemoryStore::default();
        let id = insert_provider(&mut conn, &store, new_request("openai", Some(KEY), None)).unwrap().id;
        let path = dir.path().join("book.db");
        store.while_dialog_is_open(move || {
            Connection::open(&path).unwrap().execute("DELETE FROM ai_providers", []).unwrap();
        });
        let result = change_provider(&mut conn, &store, UpdateAIProviderRequest { api_key: Some(NEW_KEY.into()), ..update(&id) });
        assert!(result.unwrap_err().contains("找不到這個 AI 服務"));
        assert!(store.is_empty());
    }
}
