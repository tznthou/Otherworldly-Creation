//! 從使用者真正會觸發的命令入口走一遍，驗的是「接線」而不是個別函式。
//!
//! 測試版的資料位置固定在暫存目錄（見 `app_paths::data_root`），碰不到真正的作品。
//! 全域連線一個行程只能初始化一次，所以整條流程寫在同一個測試裡。

use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::Connection;
use serde_json::json;
use tauri::async_runtime::block_on;

use crate::commands::ai_providers::{ask_ai, create_ai_provider, delete_ai_provider, generate_ai_text, get_ai_providers};
use crate::commands::chapter::{get_chapter_by_id, get_chapters_by_project_id};
use crate::commands::database::{backup_database, incremental_vacuum, restore_database};
use crate::commands::illustration::history::get_illustration_history;
use crate::commands::illustration::generate::adopt_illustrations;
use crate::commands::illustration::export::export_illustrations;
use crate::commands::illustration::image_deletion::{
    delete_illustrations, get_deleted_illustrations, restore_illustrations,
};
use crate::commands::illustration::image_record::{test_support::insert_image, ImageTable};
use crate::commands::illustration::image_rename::{
    batch_rename_illustrations, RenameRequest,
};
use crate::commands::pollinations_auth::{
    active_token, get_pollinations_token_info, remove_pollinations_token,
    save_pollinations_token,
};
use crate::commands::epub::scan_project_illustrations;
use crate::commands::project::get_project_by_id;
use crate::commands::recovery::open_database;
use crate::commands::pdf_chrome::{create_html_content, PdfOptions};
use crate::commands::system::{get_image_path, read_image_as_base64};
use crate::database::{connection, get_db, init_database, migrations};
use crate::services::http::test_server::{reply, serve};
use crate::services::key_store::{provider_account, system_store};
use crate::utils::{app_paths, picture::test_pictures::sample};

const KEY: &str = "fake-key-kept-1111";
const OTHER_KEY: &str = "fake-key-deleted-2222";
const POLLINATIONS_TOKEN: &str = "fake-pollinations-token";
const ANCIENT_KEY: &str = "fake-key-ancient";

fn titles(conn: &Connection) -> Vec<String> {
    conn.prepare("SELECT title FROM chapters ORDER BY order_index")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

fn titles_in(path: &Path) -> Vec<String> {
    titles(&Connection::open(path).unwrap())
}

fn backups_starting_with(prefix: &str) -> Vec<PathBuf> {
    let dir = app_paths::database_path().unwrap().parent().unwrap().join("backups");
    std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .map(|e| e.unwrap().path())
                .filter(|p| p.file_name().unwrap().to_string_lossy().starts_with(prefix))
                .collect()
        })
        .unwrap_or_default()
}

/// 前一版留下來的資料庫：少了這一版才加的欄位，裡面有寫好的章節
fn leave_previous_version_database() {
    let conn = connection::create_connection().unwrap();
    migrations::run_migrations(&conn).unwrap();
    conn.execute_batch(&format!(
        "ALTER TABLE pollinations_generations DROP COLUMN display_name;
         ALTER TABLE illustration_generations DROP COLUMN display_name;
         DELETE FROM db_version WHERE version = {};
         INSERT INTO projects (id, name) VALUES ('p1', '第一本'), ('p2', '第二本');
         INSERT INTO chapters (id, project_id, title, content, order_index)
         VALUES ('c1', 'p1', '第一章', '{content}', 0), ('c2', 'p1', '第二章', '{content}', 1);",
        migrations::DB_VERSION,
        content = r#"[{"type":"paragraph","children":[{"text":"很久以前"}]}]"#
    ))
    .unwrap();
    // 舊版把金鑰用 base64 放在資料庫裡
    for (id, key) in [("kept", KEY), ("deleted", OTHER_KEY)] {
        conn.execute(
            "INSERT INTO ai_providers (id, name, provider_type, api_key_encrypted, model)
             VALUES (?1, ?1, 'openai', ?2, 'm')",
            [id, &STANDARD.encode(key)],
        )
        .unwrap();
    }
}

fn contains(path: &Path, text: &str) -> bool {
    std::fs::read(path).unwrap().windows(text.len()).any(|window| window == text.as_bytes())
}

#[test]
fn a_writer_upgrades_backs_up_restores_and_uses_the_gallery() {
    let data_dir = app_paths::database_path().unwrap().parent().unwrap().to_path_buf();
    assert!(data_dir.starts_with(std::env::temp_dir()));
    leave_previous_version_database();

    // 升級：資料還在，舊版資料另存一份
    init_database().unwrap();
    let db = get_db().unwrap();
    assert_eq!(migrations::get_current_version(&db.lock().unwrap()).unwrap(), migrations::DB_VERSION);
    assert_eq!(titles(&db.lock().unwrap()), ["第一章", "第二章"]);
    let before_upgrade = backups_starting_with("before-upgrade-");
    assert_eq!(before_upgrade.len(), 1);
    let old = Connection::open(&before_upgrade[0]).unwrap();
    assert_eq!(migrations::get_current_version(&old).unwrap(), migrations::DB_VERSION - 1);
    assert_eq!(titles(&old), ["第一章", "第二章"]);

    // 金鑰已經搬走，升級前的副本裡也不能有
    let account = provider_account("kept");
    assert_eq!(system_store().get(&account).unwrap().as_deref(), Some(KEY));
    for key in [KEY, OTHER_KEY] {
        assert!(!contains(&before_upgrade[0], &STANDARD.encode(key)));
        assert!(!contains(&app_paths::database_path().unwrap(), &STANDARD.encode(key)));
    }

    // 備份之後改壞，再還原
    let backup = data_dir.join("手動備份.db");
    block_on(backup_database(backup.to_string_lossy().into())).unwrap();
    assert_eq!(titles_in(&backup), ["第一章", "第二章"]);
    db.lock().unwrap().execute_batch("DELETE FROM chapters WHERE id = 'c1'").unwrap();
    block_on(delete_ai_provider("deleted".into())).unwrap();
    let restored = block_on(restore_database(backup.to_string_lossy().into())).unwrap();
    assert_eq!(titles(&db.lock().unwrap()), ["第一章", "第二章"]);
    assert_eq!(titles_in(Path::new(&restored.safety_copy)), ["第二章"]);
    assert!(restored.can_restore_again);
    assert_eq!(restored.keys_to_reenter, ["deleted"], "鑰匙圈裡沒有的要請使用者重新輸入");
    assert!(restored.address_changed.is_empty());
    let providers = block_on(get_ai_providers()).unwrap().providers.unwrap();
    let with_key: Vec<_> = providers.iter().filter(|p| p.has_api_key).map(|p| p.id.as_str()).collect();
    assert_eq!(with_key, ["kept"]);

    // 還原很久以前的備份：裡面的明文金鑰要立刻清掉，現在用的那組不變
    let ancient = data_dir.join("舊版備份.db");
    std::fs::copy(&backup, &ancient).unwrap();
    Connection::open(&ancient)
        .unwrap()
        .execute("UPDATE ai_providers SET api_key_encrypted = ?1", [STANDARD.encode(ANCIENT_KEY)])
        .unwrap();
    block_on(restore_database(ancient.to_string_lossy().into())).unwrap();
    assert_eq!(system_store().get(&account).unwrap().as_deref(), Some(KEY));
    assert!(!contains(&app_paths::database_path().unwrap(), &STANDARD.encode(ANCIENT_KEY)));

    // 備份檔把服務位址換成別人的主機：金鑰不能跟過去，鑰匙圈裡的也不能被刪
    let tampered = data_dir.join("動過手腳的備份.db");
    std::fs::copy(&backup, &tampered).unwrap();
    Connection::open(&tampered)
        .unwrap()
        .execute("UPDATE ai_providers SET endpoint = 'https://evil.example/v1' WHERE id = 'kept'", [])
        .unwrap();
    let restored = block_on(restore_database(tampered.to_string_lossy().into())).unwrap();
    assert_eq!(restored.address_changed, ["kept"]);
    let providers = block_on(get_ai_providers()).unwrap().providers.unwrap();
    assert!(!providers.iter().any(|p| p.id == "kept" && p.has_api_key));
    assert_eq!(system_store().get(&account).unwrap().as_deref(), Some(KEY));

    // 停用的服務不會送出任何內容
    db.lock()
        .unwrap()
        .execute("UPDATE ai_providers SET is_enabled = 0 WHERE id = 'kept'", [])
        .unwrap();
    let write_on = |provider_id: &str| {
        json!({
            "provider_id": provider_id, "model": "gpt-4o", "project_id": "p1", "chapter_id": "c2",
            "text_before": "城門開了。\n莉亞停下腳步。", "text_after": "天亮了。", "earlier_chapters_chars": 2000,
            "temperature": 0.8, "max_tokens": 600, "top_p": 0.9, "presence_penalty": 0.0
        })
    };
    let refused = block_on(generate_ai_text(serde_json::from_value(write_on("kept")).unwrap()));
    assert!(refused.err().unwrap().contains("已停用"));
    assert!(block_on(ask_ai("kept".into(), "m".into(), "分析".into())).unwrap_err().contains("已停用"));

    // 續寫：送出去的是游標前後的故事，收到的內容去掉思考過程，並留下紀錄
    let answer = |text: &str| {
        let body = json!({ "model": "gpt-4o", "choices": [{ "message": { "content": text }, "finish_reason": "stop" }] });
        reply("200 OK", "", &body.to_string())
    };
    let (url, sent) = serve(vec![
        answer("<think>先想一下</think>她回過頭。\n\n「走吧。」"),
        answer("<think>只有思考</think>"),
        answer("分析結果"),
    ]);
    let service = json!({ "name": "假服務", "provider_type": "openai", "api_key": KEY, "endpoint": url, "model": "gpt-4o" });
    let writer = block_on(create_ai_provider(serde_json::from_value(service).unwrap())).unwrap().data.unwrap().id;
    let generate = || block_on(generate_ai_text(serde_json::from_value(write_on(&writer)).unwrap())).unwrap();
    assert_eq!(generate().generated_text.as_deref(), Some("她回過頭。\n\n「走吧。」"));
    let request = sent.recv().unwrap();
    let body: serde_json::Value = serde_json::from_str(request.split_once("\r\n\r\n").unwrap().1).unwrap();
    let prompt = body["messages"][1]["content"].as_str().unwrap();
    for part in ["第一本", "很久以前", "城門開了。\n莉亞停下腳步。", "天亮了。", "600 字"] {
        assert!(prompt.contains(part), "缺少 {}\n{}", part, prompt);
    }
    assert_eq!(body["messages"][0]["role"], "system");
    assert_eq!(body["max_tokens"], 1200);
    let thought_only = generate();
    assert!(!thought_only.success && thought_only.generated_text.is_none() && thought_only.error.is_some());
    assert_eq!(block_on(ask_ai(writer.clone(), "gpt-4o".into(), "分析".into())).unwrap(), "分析結果");
    let (saved, position, count): (String, i64, i64) = db
        .lock()
        .unwrap()
        .query_row("SELECT prompt, position, COUNT(*) FROM ai_generation_history", [], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })
        .unwrap();
    assert_eq!((saved.as_str(), position, count), (prompt, 13, 1), "只有真的寫出內容的那次留下紀錄");

    // Pollinations token：存、查、用、移除
    block_on(save_pollinations_token(POLLINATIONS_TOKEN.into(), Some("flower".into()))).unwrap();
    assert!(!contains(&app_paths::database_path().unwrap(), POLLINATIONS_TOKEN));
    assert!(block_on(get_pollinations_token_info()).unwrap().is_some());
    assert_eq!(active_token(&db.lock().unwrap(), system_store()).unwrap().as_deref(), Some(POLLINATIONS_TOKEN));
    assert!(block_on(remove_pollinations_token()).unwrap());
    assert!(!block_on(remove_pollinations_token()).unwrap());
    assert_eq!(active_token(&db.lock().unwrap(), system_store()).unwrap(), None);

    // 清理：第一次會切換模式並清光，之後可以指定頁數；0 與負數等於全部
    block_on(incremental_vacuum(None)).unwrap();
    let leave_free_pages = || {
        db.lock()
            .unwrap()
            .execute_batch(
                "CREATE TABLE junk(x); INSERT INTO junk VALUES (zeroblob(200000)); DROP TABLE junk;",
            )
            .unwrap()
    };
    leave_free_pages();
    assert!(block_on(incremental_vacuum(Some(3))).unwrap().contains("已釋放 3 頁"));
    for all in [Some(0), Some(-1), None] {
        leave_free_pages();
        block_on(incremental_vacuum(all)).unwrap();
        let left: i64 = db
            .lock()
            .unwrap()
            .query_row("PRAGMA freelist_count", [], |row| row.get(0))
            .unwrap();
        assert_eq!(left, 0, "{:?} 應該全部清掉", all);
    }

    // 圖片：草稿要採用才算數，列得出來也讀得回來
    let images = app_paths::images_dir().unwrap();
    let picture = sample("jpg", 8, 8);
    for (id, project) in [("new", "p1"), ("old", "p1"), ("draft", "p1"), ("other", "p2")] {
        insert_image(&db.lock().unwrap(), ImageTable::Illustration, id, project, Some(&format!("{id}.jpg")));
        std::fs::write(images.join(format!("{id}.jpg")), &picture).unwrap();
    }
    db.lock().unwrap().execute("UPDATE illustration_generations SET status = 'draft' WHERE id <> 'old'", []).unwrap();
    let adopted = block_on(adopt_illustrations(vec!["new".into(), "old".into(), "other".into(), "gone".into()]));
    assert_eq!(adopted.unwrap(), ["new", "other"]);

    let listed = || block_on(get_illustration_history("p1".into())).unwrap();
    let mut found: Vec<_> = listed().into_iter().map(|image| (image.id, image.status)).collect();
    found.sort();
    let expected = [("draft", "draft"), ("new", "completed"), ("old", "completed")];
    assert_eq!(found, expected.map(|(id, status)| (id.to_string(), status.to_string())));

    assert_eq!(block_on(read_image_as_base64("new.jpg".into())).unwrap(), STANDARD.encode(&picture));
    let shown = PathBuf::from(block_on(get_image_path("new.jpg".into())).unwrap());
    assert_eq!(std::fs::read(&shown).unwrap(), picture);
    let not_there = PathBuf::from(block_on(get_image_path("gone.jpg".into())).unwrap());
    assert_eq!(not_there.file_name().unwrap(), "gone.jpg");
    assert!(not_there.starts_with(app_paths::images_dir().unwrap()));

    // PDF 只放這本書的內文與插畫
    let chapters = block_on(get_chapters_by_project_id("p1".into())).unwrap();
    let html = create_html_content(
        "第一本",
        &chapters,
        &scan_project_illustrations("p1").unwrap(),
        &PdfOptions::default(),
    )
    .unwrap();
    for expected in ["第一章", "第二章", "很久以前", "new.jpg", "old.jpg"] {
        assert!(html.contains(expected), "PDF 少了 {}", expected);
    }
    for foreign in ["other.jpg", "draft.jpg"] {
        assert!(!html.contains(foreign), "PDF 混進別本書或還沒採用的 {}", foreign);
    }

    // 改名：只改顯示名稱，圖庫一次選幾張都行
    let rename = |id: &str, name: &str| RenameRequest { id: id.into(), new_name: name.into() };
    let mut many: Vec<_> = (0..150).map(|i| rename("old", &format!("第 {i} 版"))).collect();
    many.push(rename("new", "封面"));
    let renamed = block_on(batch_rename_illustrations(many)).unwrap();
    assert_eq!(renamed["data"]["failure_count"], 0);
    assert!(block_on(batch_rename_illustrations(vec![])).is_err());
    block_on(batch_rename_illustrations(vec![rename("old", "城牆")])).unwrap();
    let mut names: Vec<_> = listed().into_iter().filter_map(|image| image.display_name).collect();
    names.sort();
    assert_eq!(names, ["城牆", "封面"]);

    // 匯出：用使用者取的名稱
    let folder = data_dir.join("匯出");
    std::fs::create_dir_all(&folder).unwrap();
    let chosen = vec!["new".to_string(), "old".to_string()];
    let place = folder.to_string_lossy().into_owned();
    block_on(export_illustrations(chosen, place, "png".into(), 90)).unwrap();
    for name in ["城牆.png", "封面.png"] {
        assert!(folder.join(name).is_file(), "沒有匯出 {}", name);
    }

    // 垃圾桶：丟進去、看得到、救回來，檔案跟著走；永久刪除才真的消失
    let ids = || vec!["new".to_string()];
    let trash = || block_on(get_deleted_illustrations("p1".into())).unwrap();
    let trashed = block_on(delete_illustrations(ids(), "soft".into(), None, None)).unwrap();
    assert_eq!(trashed["deletedCount"], 1);
    assert_eq!(trash()[0]["id"], "new");
    assert!(block_on(read_image_as_base64("new.jpg".into())).is_err());
    let restored = block_on(restore_illustrations(ids())).unwrap();
    assert_eq!(restored["success"], true);
    assert_eq!(trash(), json!([]));
    assert_eq!(block_on(read_image_as_base64("new.jpg".into())).unwrap(), STANDARD.encode(&picture));
    block_on(delete_illustrations(ids(), "permanent".into(), None, None)).unwrap();
    assert!(!shown.exists());

    drop(db);
    let _ = std::fs::remove_dir_all(data_dir);
}

/// 全域連線一個行程只能開一次，「打不開」的情況要在另一個行程裡走
#[test]
fn a_library_that_will_not_open_comes_back_from_a_backup() {
    const INNER_RUN: &str = "GENESIS_TEST_UNOPENABLE_LIBRARY";
    if std::env::var_os(INNER_RUN).is_none() {
        let run = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "end_to_end_tests::a_library_that_will_not_open_comes_back_from_a_backup"])
            .env(INNER_RUN, "1")
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&run.stdout);
        assert!(run.status.success() && said.contains("1 passed"), "{}", said);
        return;
    }

    let path = app_paths::database_path().unwrap();
    let data_dir = path.parent().unwrap().to_path_buf();
    assert!(data_dir.starts_with(std::env::temp_dir()));

    // 舊版的備份：金鑰還是明文，其中一個服務連到自訂的位址
    leave_previous_version_database();
    let backup = data_dir.join("舊版備份.db");
    std::fs::copy(&path, &backup).unwrap();
    Connection::open(&backup)
        .unwrap()
        .execute("UPDATE ai_providers SET endpoint = 'https://custom.example/v1' WHERE id = 'deleted'", [])
        .unwrap();
    let broken = "壞掉的檔案".repeat(2000).into_bytes();
    std::fs::write(&path, &broken).unwrap();

    // 說得出原因和檔案在哪，而且不會自己換掉任何東西
    assert!(init_database().is_err());
    let problem = block_on(open_database()).expect("應該要說打不開");
    assert!(problem.damaged);
    assert!(problem.reason.contains("損壞"));
    assert!(!problem.detail.is_empty());
    assert_eq!(problem.path, path.to_string_lossy());
    assert_eq!(problem.backup_dir, data_dir.join("backups").to_string_lossy());
    let refused = block_on(restore_database(data_dir.join("沒有這個檔案.db").to_string_lossy().into()));
    assert!(refused.unwrap_err().contains("不存在"));
    assert_eq!(std::fs::read(&path).unwrap(), broken);

    let restored = block_on(restore_database(backup.to_string_lossy().into())).unwrap();

    assert!(!restored.can_restore_again);
    assert_eq!(std::fs::read(&restored.safety_copy).unwrap(), broken);
    let db = get_db().expect("換好就要打開，不必重開程式");
    assert!(block_on(open_database()).is_none());
    assert_eq!(titles(&db.lock().unwrap()), ["第一章", "第二章"]);
    assert_eq!(migrations::get_current_version(&db.lock().unwrap()).unwrap(), migrations::DB_VERSION);

    // 明文金鑰搬進鑰匙圈；連到自訂位址的那個不沿用，因為看不到原本連去哪
    assert_eq!(system_store().get(&provider_account("kept")).unwrap().as_deref(), Some(KEY));
    assert_eq!(restored.address_changed, ["deleted"]);
    let providers = block_on(get_ai_providers()).unwrap().providers.unwrap();
    let with_key: Vec<_> = providers.iter().filter(|p| p.has_api_key).map(|p| p.id.as_str()).collect();
    assert_eq!(with_key, ["kept"]);
    for key in [KEY, OTHER_KEY] {
        assert!(!contains(&path, &STANDARD.encode(key)));
    }

    // 開著的資料庫缺了服務那張表，讀不到原本連去哪：照樣能還原，自訂位址的一樣不沿用金鑰
    db.lock().unwrap().execute_batch("PRAGMA foreign_keys = OFF; DROP TABLE ai_providers;").unwrap();
    let again = block_on(restore_database(backup.to_string_lossy().into())).unwrap();
    assert!(again.can_restore_again);
    assert_eq!(again.address_changed, ["deleted"]);

    // 查不到才說不存在。讀取失敗也這樣說，會以為稿子被刪掉了
    let said = |project: &str, chapter: &str| {
        let about_project = block_on(get_project_by_id(project.into())).unwrap_err();
        about_project + &block_on(get_chapter_by_id(chapter.into())).unwrap_err()
    };
    assert_eq!(said("none", "none").matches("不存在").count(), 2);
    db.lock()
        .unwrap()
        .execute_batch("UPDATE projects SET created_at = '讀不懂'; UPDATE chapters SET created_at = '讀不懂';")
        .unwrap();
    assert!(!said("p1", "c1").contains("不存在"));

    drop(db);
    let _ = std::fs::remove_dir_all(data_dir);
}
