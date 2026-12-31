mod commands;
mod database;
mod services;
mod utils;
#[cfg(test)]
mod end_to_end_tests;

use commands::system::{
    get_app_version, reload_app, show_save_dialog, show_open_dialog, open_external, check_for_updates,
    read_image_as_base64, get_image_path, show_in_folder,
    get_log_directory, open_log_directory, get_recent_logs, delete_old_logs,
};
use commands::project::{get_all_projects, get_project_by_id, create_project, update_project, delete_project};
use commands::chapter::{get_chapters_by_project_id, get_chapter_by_id, create_chapter, update_chapter, delete_chapter};
use commands::character::{
    get_characters_by_project_id, create_character, update_character, delete_character, create_character_relationship,
};
use commands::ai::{
    check_ollama_service,
};
use commands::ai_providers::{
    get_ai_providers, create_ai_provider, update_ai_provider, delete_ai_provider,
    test_ai_provider, ask_ai, generate_ai_text, get_supported_ai_provider_types, get_available_models, search_ai_models
};
use commands::database::{backup_database, restore_database, create_auto_backup, get_default_backup_dir, run_database_maintenance, get_database_stats, health_check, reindex_database, incremental_vacuum, get_wal_mode_status, set_wal_mode};
use commands::recovery::open_database;
use commands::ai_history::{create_ai_history, query_ai_history, mark_ai_history_selected, delete_ai_history, cleanup_ai_history};
use commands::epub::generate_epub;
use commands::pdf_chrome::generate_pdf_chrome;
use commands::illustration::{
    adopt_illustrations, batch_rename_illustrations, delete_illustrations, export_illustrations,
    generate_illustration, get_deleted_illustrations, get_illustration_history, list_image_models,
    restore_illustrations,
};
use commands::pollinations_auth::{
    save_pollinations_token, get_pollinations_token_info,
    remove_pollinations_token, test_pollinations_token
};
use tauri_plugin_log::{Target, TargetKind, RotationStrategy, TimezoneStrategy};

/// macOS 內建的「結束」會直接終止程式，畫面來不及把稿子存完。
/// 改成關視窗，走 useSaveBeforeClose.ts 那條先存檔的路；最後一個視窗關掉，程式就會結束。
#[cfg(target_os = "macos")]
fn quit_by_closing_the_window(app: &tauri::App) -> tauri::Result<()> {
  use tauri::menu::{Menu, MenuItem};
  use tauri::Manager;

  let menu = Menu::default(app.handle())?;
  if let Some(app_menu) = menu.items()?.first().and_then(|item| item.as_submenu()) {
    let built_in_quit = app_menu.items()?.len() - 1;
    app_menu.remove_at(built_in_quit)?;
    app_menu.append(&MenuItem::with_id(app, "quit", "結束創世紀元", true, Some("Cmd+Q"))?)?;
  }
  app.set_menu(menu)?;
  app.on_menu_event(|app, event| {
    if event.id() == "quit" {
      for window in app.webview_windows().values() {
        if let Err(e) = window.close() {
          log::error!("關閉視窗失敗: {}", e);
        }
      }
    }
  });
  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_store::Builder::default().build())
    .setup(|app| {
      use tauri::Manager;

      // 🔧 日誌系統配置 - 所有環境都啟用（v1.3.3 修復）
      // 根據編譯模式設置不同的日誌級別
      let log_level = if cfg!(debug_assertions) {
        log::LevelFilter::Debug  // 開發環境：詳細日誌
      } else {
        log::LevelFilter::Info   // 生產環境：重要資訊
      };

      // 配置日誌插件：輸出到終端 + 日誌檔案
      app.handle().plugin(
        tauri_plugin_log::Builder::default()
          .level(log_level)
          .targets([
            Target::new(TargetKind::Stdout),
            Target::new(TargetKind::LogDir { file_name: None }),
          ])
          .max_file_size(5_000_000)  // 5MB 單檔上限
          .rotation_strategy(RotationStrategy::KeepAll)
          .timezone_strategy(TimezoneStrategy::UseLocal)
          .build(),
      )?;

      // 記錄應用啟動資訊（方便診斷）
      log::info!("========================================");
      log::info!("Genesis Chronicle v{} 啟動", env!("CARGO_PKG_VERSION"));
      log::info!("環境: {}", if cfg!(debug_assertions) { "開發" } else { "生產" });
      log::info!("平台: {} {}", std::env::consts::OS, std::env::consts::ARCH);
      log::info!("日誌級別: {:?}", log_level);
      log::info!("========================================");

      // 打不開也要讓視窗出現：畫面會問 open_database，說明原因並帶使用者從備份還原
      if let Err(e) = database::init_database() {
        log::error!("資料庫初始化失敗: {:#}", e);
      }

      // 畫面只能讀到插畫與垃圾桶，讀不到電腦上的其他檔案。資料夾這時還不能用也要先允許，
      // 使用者排除問題、按「再試一次」之後才看得到圖
      for dir in utils::app_paths::picture_folders() {
        match dir {
          Ok(dir) => app.asset_protocol_scope().allow_directory(dir, true)?,
          Err(e) => log::error!("找不到插畫的資料夾，畫面會看不到圖: {}", e),
        }
      }

      #[cfg(target_os = "macos")]
      quit_by_closing_the_window(app)?;

      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      // System commands
      get_app_version,
      reload_app,
      open_database,
      show_save_dialog,
      show_open_dialog,
      open_external,
      check_for_updates,
      read_image_as_base64,
      get_image_path,
      show_in_folder,
      // Log Management commands (v1.3.3)
      get_log_directory,
      open_log_directory,
      get_recent_logs,
      delete_old_logs,
      // Project commands
      get_all_projects,
      get_project_by_id,
      create_project,
      update_project,
      delete_project,
      // Chapter commands
      get_chapters_by_project_id,
      get_chapter_by_id,
      create_chapter,
      update_chapter,
      delete_chapter,
      // Character commands
      get_characters_by_project_id,
      create_character,
      update_character,
      delete_character,
      create_character_relationship,
      // AI commands (legacy Ollama)
      check_ollama_service,
      // AI Providers commands (new multi-provider system)
      get_ai_providers,
      create_ai_provider,
      update_ai_provider,
      delete_ai_provider,
      test_ai_provider,
      ask_ai, generate_ai_text,
      get_supported_ai_provider_types,
      get_available_models,
      search_ai_models,
      // Database commands
      backup_database,
      restore_database,
      create_auto_backup,
      get_default_backup_dir,
      run_database_maintenance,
      get_database_stats,
      health_check,
      reindex_database,
      incremental_vacuum,
      get_wal_mode_status,
      set_wal_mode,
      // AI History commands
      create_ai_history,
      query_ai_history,
      mark_ai_history_selected,
      delete_ai_history,
      cleanup_ai_history,
      // EPUB commands
      generate_epub,
      generate_pdf_chrome,
      // Illustration commands
      list_image_models,
      generate_illustration,
      adopt_illustrations,
      get_illustration_history,
      export_illustrations,
      delete_illustrations,
      restore_illustrations,
      get_deleted_illustrations,
      batch_rename_illustrations,
      // Pollinations Authentication commands
      save_pollinations_token,
      get_pollinations_token_info,
      remove_pollinations_token,
      test_pollinations_token,
      // Context Optimization commands
    ])
    .build(tauri::generate_context!())
    .expect("error while running tauri application")
    .run(|_app, event| {
      if let tauri::RunEvent::Exit = event {
        database::backup::finish_replacing_before_exit();
      }
    });
}
