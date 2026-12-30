use tauri::{AppHandle, Emitter, Manager};
use serde::{Serialize, Deserialize};
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Debug)]
pub struct UpdateCheckResult {
    #[serde(rename = "hasUpdate")]
    pub has_update: bool,
    #[serde(rename = "currentVersion")]
    pub current_version: String,
    #[serde(rename = "latestVersion")]
    pub latest_version: Option<String>,
    pub error: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct DialogFilter {
    pub name: String,
    pub extensions: Vec<String>,
}

#[derive(Serialize, Deserialize)]
pub struct SaveDialogOptions {
    pub title: Option<String>,
    #[serde(rename = "defaultPath")]
    pub default_path: Option<String>,
    pub filters: Option<Vec<DialogFilter>>,
}

#[derive(Serialize, Deserialize)]
pub struct OpenDialogOptions {
    pub title: Option<String>,
    pub filters: Option<Vec<DialogFilter>>,
    pub properties: Option<Vec<String>>,
}

#[derive(Serialize, Deserialize)]
pub struct SaveDialogResult {
    pub canceled: bool,
    #[serde(rename = "filePath")]
    pub file_path: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct OpenDialogResult {
    pub canceled: bool,
    #[serde(rename = "filePaths")]
    pub file_paths: Option<Vec<String>>,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct EnvironmentInfo {
    #[serde(rename = "isDevelopment")]
    pub is_development: bool,
    #[serde(rename = "imagesDir")]
    pub images_dir: String,
    pub platform: String,
}

#[tauri::command]
pub fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
pub async fn reload_app(window: tauri::Window) -> Result<(), String> {
    // 在 Tauri v2 中使用 emit 來觸發前端的重載
    window.emit("reload-app", ()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn show_save_dialog(
    app: AppHandle,
    options: SaveDialogOptions,
) -> Result<SaveDialogResult, String> {
    use tauri_plugin_dialog::DialogExt;
    use std::sync::{Arc, Mutex};
    
    let mut builder = app.dialog().file();
    
    if let Some(title) = options.title {
        builder = builder.set_title(&title);
    }
    
    if let Some(default_path) = options.default_path {
        builder = builder.set_file_name(&default_path);
    }
    
    if let Some(filters) = options.filters {
        for filter in filters {
            let extensions: Vec<&str> = filter.extensions.iter().map(|s| s.as_str()).collect();
            builder = builder.add_filter(&filter.name, &extensions);
        }
    }
    
    let result = Arc::new(Mutex::new(None));
    let result_clone = Arc::clone(&result);
    
    builder.save_file(move |file_path| {
        *result_clone.lock().unwrap() = Some(file_path);
    });
    
    // 等待結果
    loop {
        tokio::time::sleep(tokio::time::Duration::from_millis(10)).await;
        let guard = result.lock().unwrap();
        if guard.is_some() {
            let file_path = guard.clone().unwrap();
            break match file_path {
                Some(path) => Ok(SaveDialogResult {
                    canceled: false,
                    file_path: Some(path.to_string()),
                }),
                None => Ok(SaveDialogResult {
                    canceled: true,
                    file_path: None,
                }),
            };
        }
    }
}

#[tauri::command]
pub async fn show_open_dialog(
    app: AppHandle,
    options: OpenDialogOptions,
) -> Result<OpenDialogResult, String> {
    use tauri_plugin_dialog::DialogExt;
    use std::sync::{Arc, Mutex};
    
    let mut builder = app.dialog().file();
    
    if let Some(title) = options.title {
        builder = builder.set_title(&title);
    }
    
    if let Some(filters) = options.filters {
        for filter in filters {
            let extensions: Vec<&str> = filter.extensions.iter().map(|s| s.as_str()).collect();
            builder = builder.add_filter(&filter.name, &extensions);
        }
    }
    
    // 檢查是否是目錄選擇
    let is_directory = options.properties
        .as_ref()
        .map(|props| props.contains(&"openDirectory".to_string()))
        .unwrap_or(false);

    // 檢查是否需要多選
    let is_multiple = options.properties
        .as_ref()
        .map(|props| props.contains(&"multiSelections".to_string()))
        .unwrap_or(false);

    if is_directory {
        // 目錄選擇
        let result = Arc::new(Mutex::new(None));
        let result_clone = Arc::clone(&result);

        builder.pick_folder(move |folder_path| {
            *result_clone.lock().unwrap() = Some(folder_path);
        });

        // 等待結果
        loop {
            tokio::time::sleep(tokio::time::Duration::from_millis(10)).await;
            let guard = result.lock().unwrap();
            if guard.is_some() {
                let folder_path = guard.clone().unwrap();
                break match folder_path {
                    Some(path) => Ok(OpenDialogResult {
                        canceled: false,
                        file_paths: Some(vec![path.to_string()]),
                    }),
                    None => Ok(OpenDialogResult {
                        canceled: true,
                        file_paths: None,
                    }),
                };
            }
        }
    } else if is_multiple {
        let result = Arc::new(Mutex::new(None));
        let result_clone = Arc::clone(&result);
        
        builder.pick_files(move |file_paths| {
            *result_clone.lock().unwrap() = Some(file_paths);
        });
        
        // 等待結果
        loop {
            tokio::time::sleep(tokio::time::Duration::from_millis(10)).await;
            let guard = result.lock().unwrap();
            if guard.is_some() {
                let file_paths = guard.clone().unwrap();
                break match file_paths {
                    Some(paths) => Ok(OpenDialogResult {
                        canceled: false,
                        file_paths: Some(paths.iter().map(|p| p.to_string()).collect()),
                    }),
                    None => Ok(OpenDialogResult {
                        canceled: true,
                        file_paths: None,
                    }),
                };
            }
        }
    } else {
        let result = Arc::new(Mutex::new(None));
        let result_clone = Arc::clone(&result);
        
        builder.pick_file(move |file_path| {
            *result_clone.lock().unwrap() = Some(file_path);
        });
        
        // 等待結果
        loop {
            tokio::time::sleep(tokio::time::Duration::from_millis(10)).await;
            let guard = result.lock().unwrap();
            if guard.is_some() {
                let file_path = guard.clone().unwrap();
                break match file_path {
                    Some(path) => Ok(OpenDialogResult {
                        canceled: false,
                        file_paths: Some(vec![path.to_string()]),
                    }),
                    None => Ok(OpenDialogResult {
                        canceled: true,
                        file_paths: None,
                    }),
                };
            }
        }
    }
}

/// 只有網頁能交給系統開啟。`file:`、`javascript:` 或其他程式的協定都可能執行東西。
fn web_address(url: &str) -> Result<String, String> {
    tauri::Url::parse(url)
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https") && url.host().is_some())
        .map(String::from)
        .ok_or_else(|| "只能開啟 http 或 https 的網址".to_string())
}

#[tauri::command]
pub async fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;

    app.opener()
        .open_url(web_address(&url)?, None::<String>)
        .map_err(|e| format!("無法開啟網址: {}", e))
}

const LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/tznthou/Otherworldly-Creation/releases/latest";

#[tauri::command]
pub async fn check_for_updates() -> Result<UpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let latest = fetch_latest_version(LATEST_RELEASE_URL).await;
    Ok(UpdateCheckResult {
        has_update: latest.as_ref().is_ok_and(|latest| compare_versions(&current_version, latest)),
        current_version,
        error: latest.as_ref().err().cloned(),
        latest_version: latest.ok(),
    })
}

async fn fetch_latest_version(url: &str) -> Result<String, String> {
    use crate::services::http;

    let request = http::client(std::time::Duration::from_secs(15))?
        .get(url)
        .header("User-Agent", format!("genesis-chronicle/{}", env!("CARGO_PKG_VERSION")))
        .header("Accept", "application/vnd.github+json");
    let (status, body) = http::exchange(request).await?;
    match status.as_u16() {
        200 => http::parse_json::<serde_json::Value>(&body)?
            .get("tag_name")
            .and_then(|tag| tag.as_str())
            .map(|tag| tag.trim_start_matches('v').to_string())
            .ok_or_else(|| "看不懂 GitHub 的版本資訊".to_string()),
        404 => Err("GitHub 上還沒有發布版本".to_string()),
        403 | 429 => Err("查詢次數太多，請稍後再試".to_string()),
        _ => Err(format!("GitHub 沒有回應版本資訊（{}）", status)),
    }
}

// 輔助函數：比較版本號
fn compare_versions(current: &str, latest: &str) -> bool {
    fn parse_version(version: &str) -> Vec<u32> {
        version
            .split('.')
            .filter_map(|s| s.parse().ok())
            .collect()
    }
    
    let current_parts = parse_version(current);
    let latest_parts = parse_version(latest);
    
    for i in 0..std::cmp::max(current_parts.len(), latest_parts.len()) {
        let current_part = current_parts.get(i).unwrap_or(&0);
        let latest_part = latest_parts.get(i).unwrap_or(&0);
        
        if latest_part > current_part {
            return true;
        } else if latest_part < current_part {
            return false;
        }
    }
    
    false
}

#[tauri::command]
pub async fn read_image_as_base64(image_path: String) -> Result<String, String> {
    use base64::{Engine, engine::general_purpose};

    let path = crate::utils::path_utils::find_image(&image_path).map_err(|e| {
        log::error!("[read_image_as_base64] {}", e);
        e.to_string()
    })?;

    std::fs::read(&path)
        .map(|bytes| general_purpose::STANDARD.encode(bytes))
        .map_err(|e| {
            log::error!("[read_image_as_base64] {}: {}", path.display(), e);
            format!("無法讀取圖片文件: {}", e)
        })
}

#[tauri::command]
pub async fn get_image_path(filename: String) -> Result<String, String> {
    use crate::utils::path_utils;

    log::info!("[get_image_path] 請求圖片路徑: {}", filename);

    match path_utils::find_image(&filename).or_else(|_| path_utils::from_relative_path(&filename)) {
        Ok(path) => {
            // 🔧 Windows兼容性修復：統一路徑分隔符為正斜線
            let path_str = path.to_string_lossy()
                .replace('\\', "/")  // 確保convertFileSrc在Windows上正常工作
                .to_string();
            log::info!("[get_image_path] 返回路徑: {}", path_str);
            Ok(path_str)
        },
        Err(e) => {
            let error_msg = format!("無法解析圖片路徑 {}: {}", filename, e);
            log::error!("[get_image_path] {}", error_msg);
            Err(error_msg)
        }
    }
}

/// 匯出的內容一定要真的是圖片，副檔名也要一致
fn image_matches_extension(bytes: &[u8], extension: &str) -> bool {
    match extension {
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpg" | "jpeg" => bytes.starts_with(b"\xff\xd8\xff"),
        "webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        _ => false,
    }
}

/// 建立一個還不存在的檔案。撞名就在檔名後面加編號，不覆蓋使用者原本的檔案。
fn create_new_file(path: &Path) -> Result<(PathBuf, std::fs::File), String> {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let extension = path.extension().unwrap_or_default().to_string_lossy();
    for number in 1..=999 {
        let candidate = match number {
            1 => path.to_path_buf(),
            n => path.with_file_name(format!("{} ({}).{}", stem, n, extension)),
        };
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(file) => return Ok((candidate, file)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("無法寫入 {}: {}", candidate.display(), e)),
        }
    }
    Err("同名的檔案太多了，請換一個資料夾".to_string())
}

/// 把插畫存到使用者選的資料夾
#[tauri::command]
pub async fn save_export_file(data_url: String, output_path: String) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::io::Write;

    let path = match output_path.strip_prefix("~/") {
        Some(rest) => dirs::home_dir().ok_or("無法取得使用者的家目錄")?.join(rest),
        None => PathBuf::from(&output_path),
    };
    let escapes = path.components().any(|part| part == std::path::Component::ParentDir);
    if !path.is_absolute() || escapes {
        return Err("匯出位置不正確，請重新選擇資料夾".to_string());
    }
    let extension = path.extension().unwrap_or_default().to_string_lossy().to_lowercase();
    let bytes = data_url
        .strip_prefix("data:image/")
        .and_then(|rest| rest.split_once(";base64,"))
        .and_then(|(_, encoded)| STANDARD.decode(encoded).ok())
        .filter(|bytes| image_matches_extension(bytes, &extension))
        .ok_or("要匯出的內容不是圖片")?;

    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("無法建立資料夾 {}: {}", parent.display(), e))?;
    }
    let (saved, mut file) = create_new_file(&path)?;
    if let Err(e) = file.write_all(&bytes) {
        let _ = std::fs::remove_file(&saved);
        return Err(format!("無法寫入 {}: {}", saved.display(), e));
    }
    Ok(saved.to_string_lossy().into_owned())
}

fn existing_file(path: &str) -> Result<PathBuf, String> {
    Some(PathBuf::from(path))
        .filter(|path| path.is_absolute() && path.exists())
        .ok_or_else(|| "找不到這個檔案，可能已經被移走".to_string())
}

/// 在 Finder 或檔案總管裡標出檔案，不會打開它
#[tauri::command]
pub async fn show_in_folder(app: AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;

    app.opener()
        .reveal_item_in_dir(existing_file(&path)?)
        .map_err(|e| format!("無法打開檔案所在的資料夾: {}", e))
}

// ============================================================================
// 日誌管理 Commands (v1.3.3)
// ============================================================================

/// 獲取日誌目錄路徑
#[tauri::command]
pub fn get_log_directory(app: AppHandle) -> Result<String, String> {
    // 使用 Tauri 的標準 API 獲取日誌目錄
    let log_dir = app.path()
        .app_log_dir()
        .map_err(|e| format!("無法獲取日誌目錄: {}", e))?;

    let log_dir_str = log_dir.to_string_lossy().to_string();
    log::info!("[get_log_directory] 日誌目錄: {}", log_dir_str);

    Ok(log_dir_str)
}

/// 打開日誌目錄（跨平台）
#[tauri::command]
pub async fn open_log_directory(app: AppHandle) -> Result<(), String> {
    let log_dir = get_log_directory(app)?;

    log::info!("[open_log_directory] 準備打開日誌目錄: {}", log_dir);

    // 跨平台打開目錄
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&log_dir)
            .spawn()
            .map_err(|e| format!("無法打開日誌目錄: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&log_dir)
            .spawn()
            .map_err(|e| format!("無法打開日誌目錄: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&log_dir)
            .spawn()
            .map_err(|e| format!("無法打開日誌目錄: {}", e))?;
    }

    log::info!("[open_log_directory] ✅ 已打開日誌目錄");
    Ok(())
}

/// 獲取最近的日誌內容
#[tauri::command]
pub async fn get_recent_logs(app: AppHandle, lines: Option<usize>) -> Result<String, String> {
    let log_dir = get_log_directory(app)?;
    let log_path = std::path::Path::new(&log_dir);

    log::info!("[get_recent_logs] 讀取日誌目錄: {}", log_dir);

    // 確保日誌目錄存在
    if !log_path.exists() {
        let error_msg = format!("日誌目錄不存在: {}", log_dir);
        log::warn!("[get_recent_logs] {}", error_msg);
        return Err(error_msg);
    }

    // 找到所有 .log 檔案並按修改時間排序
    let mut log_files: Vec<_> = std::fs::read_dir(&log_path)
        .map_err(|e| format!("無法讀取日誌目錄: {}", e))?
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry.path().extension()
                .and_then(|s| s.to_str())
                .map(|s| s == "log")
                .unwrap_or(false)
        })
        .collect();

    if log_files.is_empty() {
        let error_msg = "找不到日誌檔案".to_string();
        log::warn!("[get_recent_logs] {}", error_msg);
        return Err(error_msg);
    }

    // 按修改時間排序，最新的在最後
    log_files.sort_by_key(|entry| {
        entry.metadata()
            .and_then(|m| m.modified())
            .unwrap_or(std::time::SystemTime::UNIX_EPOCH)
    });

    let latest_log = log_files.last()
        .ok_or("找不到最新的日誌檔案")?;

    let log_file_path = latest_log.path();
    log::info!("[get_recent_logs] 讀取檔案: {:?}", log_file_path);

    // 讀取日誌內容
    let content = std::fs::read_to_string(&log_file_path)
        .map_err(|e| format!("無法讀取日誌檔案: {}", e))?;

    // 取最後 N 行
    let line_count = lines.unwrap_or(1000);
    let all_lines: Vec<&str> = content.lines().collect();
    let total_lines = all_lines.len();
    let start = total_lines.saturating_sub(line_count);

    let result = all_lines[start..].join("\n");

    log::info!("[get_recent_logs] ✅ 成功讀取 {} 行 (共 {} 行)",
        result.lines().count(), total_lines);

    Ok(result)
}

/// 刪除舊日誌（保留最近兩天）
#[tauri::command]
pub async fn delete_old_logs(app: AppHandle) -> Result<String, String> {
    let log_dir = get_log_directory(app)?;
    let log_path = std::path::Path::new(&log_dir);

    log::info!("[delete_old_logs] 開始清理舊日誌，日誌目錄: {}", log_dir);

    // 確保日誌目錄存在
    if !log_path.exists() {
        let error_msg = format!("日誌目錄不存在: {}", log_dir);
        log::warn!("[delete_old_logs] {}", error_msg);
        return Err(error_msg);
    }

    // 計算兩天前的時間戳
    let two_days_ago = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| format!("時間計算錯誤: {}", e))?
        .as_secs() - (2 * 24 * 60 * 60); // 減去兩天的秒數

    // 收集要刪除的檔案
    let mut deleted_count = 0;
    let mut total_size = 0u64;
    let mut kept_count = 0;

    let entries = std::fs::read_dir(&log_path)
        .map_err(|e| format!("無法讀取日誌目錄: {}", e))?;

    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();

        // 只處理 .log 檔案
        if let Some(ext) = path.extension() {
            if ext != "log" {
                continue;
            }
        } else {
            continue;
        }

        // 獲取檔案的修改時間
        if let Ok(metadata) = entry.metadata() {
            if let Ok(modified) = metadata.modified() {
                let modified_secs = modified
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or(0);

                // 如果檔案超過兩天，刪除它
                if modified_secs < two_days_ago {
                    let file_size = metadata.len();
                    match std::fs::remove_file(&path) {
                        Ok(_) => {
                            deleted_count += 1;
                            total_size += file_size;
                            log::info!("[delete_old_logs] 已刪除: {:?} (大小: {} bytes)", path, file_size);
                        }
                        Err(e) => {
                            log::warn!("[delete_old_logs] 刪除失敗: {:?}, 錯誤: {}", path, e);
                        }
                    }
                } else {
                    kept_count += 1;
                }
            }
        }
    }

    // 轉換檔案大小為可讀格式
    let size_mb = total_size as f64 / (1024.0 * 1024.0);
    let result_msg = format!(
        "清理完成！刪除了 {} 個舊日誌檔案，釋放 {:.2} MB 空間。保留了 {} 個最近的日誌檔案。",
        deleted_count, size_mb, kept_count
    );

    log::info!("[delete_old_logs] ✅ {}", result_msg);

    Ok(result_msg)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::http::test_server::{reply, serve};
    use base64::{engine::general_purpose::STANDARD, Engine};
    use tauri::async_runtime::block_on;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    fn export(bytes: &[u8], path: &Path) -> Result<String, String> {
        let url = format!("data:image/png;base64,{}", STANDARD.encode(bytes));
        block_on(save_export_file(url, path.to_string_lossy().into_owned()))
    }

    #[test]
    fn only_web_pages_are_handed_to_the_system() {
        for bad in [
            "file:///Applications/Calculator.app",
            "/Applications/Calculator.app",
            "javascript:alert(1)",
            "smb://evil/share",
            "vscode://open?x",
            "-a Calculator",
            "",
        ] {
            assert!(web_address(bad).is_err(), "{}", bad);
        }
        assert_eq!(web_address("https://openrouter.ai/").unwrap(), "https://openrouter.ai/");
    }

    #[test]
    fn exporting_never_replaces_an_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("new/castle.png");
        assert_eq!(export(PNG, &path).unwrap(), path.to_string_lossy());
        std::fs::write(&path, b"mine").unwrap();

        let second = export(PNG, &path).unwrap();
        assert!(second.ends_with("castle (2).png"), "{}", second);
        assert_eq!(std::fs::read(&path).unwrap(), b"mine");
        assert_eq!(std::fs::read(second).unwrap(), PNG);
    }

    #[test]
    fn every_supported_image_type_can_be_exported() {
        let dir = tempfile::tempdir().unwrap();
        for (name, bytes) in [
            ("a.jpg", &b"\xff\xd8\xff\xe0"[..]),
            ("a.jpeg", b"\xff\xd8\xff\xe0"),
            ("a.webp", b"RIFF\0\0\0\0WEBPVP8 "),
        ] {
            let saved = export(bytes, &dir.path().join(name)).unwrap();
            assert_eq!(std::fs::read(saved).unwrap(), bytes);
        }
    }

    #[test]
    fn a_folder_that_cannot_be_written_is_reported_as_such() {
        let dir = tempfile::tempdir().unwrap();
        let error = create_new_file(&dir.path().join("missing/a.png")).unwrap_err();
        assert!(error.contains("無法寫入"), "{}", error);
    }

    #[test]
    fn only_files_that_exist_can_be_shown() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.epub");
        std::fs::write(&file, "x").unwrap();
        assert_eq!(existing_file(&file.to_string_lossy()).unwrap(), file);
        assert!(existing_file(&dir.path().join("gone.epub").to_string_lossy()).is_err());
        assert!(existing_file("Cargo.toml").is_err(), "相對路徑不收");
    }

    #[test]
    fn exporting_only_writes_images_to_a_plain_absolute_path() {
        let dir = tempfile::tempdir().unwrap();
        assert!(export(b"#!/bin/sh", &dir.path().join("a.png")).is_err());
        assert!(export(PNG, &dir.path().join("a.sh")).is_err());
        assert!(export(PNG, &dir.path().join("a.jpg")).is_err(), "內容和副檔名要一致");
        assert!(export(PNG, &dir.path().join("sub/../a.png")).is_err());
        assert!(export(PNG, Path::new("a.png")).is_err());
        assert!(export(b"RIFF....WAVE", &dir.path().join("a.webp")).is_err());
        assert!(export(b"....\0\0\0\0WEBP", &dir.path().join("a.webp")).is_err());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn the_latest_version_comes_from_github_and_failures_are_explained() {
        let (url, _requests) = serve(vec![
            reply("200 OK", "", r#"{"tag_name":"v9.1.0"}"#),
            reply("404 Not Found", "", "{}"),
            reply("200 OK", "", "<html>"),
            reply("403 Forbidden", "", "{}"),
        ]);
        assert_eq!(block_on(fetch_latest_version(&url)).unwrap(), "9.1.0");
        assert!(block_on(fetch_latest_version(&url)).unwrap_err().contains("還沒有發布"));
        assert!(block_on(fetch_latest_version(&url)).is_err());
        assert!(block_on(fetch_latest_version(&url)).unwrap_err().contains("次數太多"));
        assert!(compare_versions("2.0.1", "2.0.10") && !compare_versions("2.0.1", "2.0.1"));
    }
}
