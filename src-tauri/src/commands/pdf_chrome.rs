use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::command;

use crate::commands::chapter::get_chapters_by_project_id;
use crate::commands::epub::{convert_slate_to_html, scan_project_illustrations, IllustrationFile};
use crate::database::{get_db, models::Chapter};
use crate::utils::export_file::save_to_downloads;

/// 章節與插圖很多時要排版一陣子，超過這個時間當作瀏覽器卡住
const PRINT_TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Debug, Clone, Copy, Default, PartialEq, Deserialize)]
pub enum PageSize {
    #[default]
    A4,
    Letter,
    Legal,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChapterBreak {
    #[default]
    NewPage,
    Spaced,
    Continuous,
}

/// 每章最多配一張圖，配不完的一律收在書末，不會漏掉
#[derive(Debug, Clone, Copy, Default, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IllustrationPlacement {
    None,
    Gallery,
    #[default]
    ChapterStart,
    ChapterEnd,
}

#[derive(Debug, Deserialize)]
#[serde(default)]
pub struct PdfOptions {
    pub page_size: PageSize,
    pub font_size: f64,
    pub include_cover: bool,
    pub author: String,
    pub chapter_break: ChapterBreak,
    pub illustrations: IllustrationPlacement,
}

impl Default for PdfOptions {
    fn default() -> Self {
        Self {
            page_size: PageSize::default(),
            font_size: 12.0,
            include_cover: true,
            author: String::new(),
            chapter_break: ChapterBreak::default(),
            illustrations: IllustrationPlacement::default(),
        }
    }
}

#[derive(Serialize)]
pub struct PdfResult {
    pub file_path: String,
    pub file_size: u64,
    pub title: String,
    pub chapter_count: usize,
    /// 數不出來就不顯示，不編一個數字
    pub page_count: Option<usize>,
}

fn browser_candidates() -> Vec<PathBuf> {
    if cfg!(target_os = "macos") {
        [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ]
        .map(PathBuf::from)
        .to_vec()
    } else if cfg!(target_os = "windows") {
        // Chrome 可能只裝給目前的使用者；Edge 是 Windows 內建的
        let roots = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"];
        ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe"]
            .iter()
            .flat_map(|program| {
                roots.iter().filter_map(move |root| Some(PathBuf::from(std::env::var_os(root)?).join(program)))
            })
            .collect()
    } else {
        ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"]
            .map(PathBuf::from)
            .to_vec()
    }
}

fn find_browser() -> Result<PathBuf, String> {
    browser_candidates()
        .into_iter()
        .find(|path| path.exists())
        .ok_or_else(|| "匯出 PDF 需要 Google Chrome 或 Microsoft Edge，請先安裝".to_string())
}

fn file_url(path: &Path) -> String {
    url::Url::from_file_path(path)
        .map(|u| u.to_string())
        .unwrap_or_else(|_| format!("file://{}", path.display()))
}

/// 用全新的設定檔執行，不會碰到使用者正在用的瀏覽器，也不會連到網路
const BROWSER_FLAGS: &[&str] = &[
    "--headless",
    "--disable-gpu",
    "--disable-extensions",
    "--disable-sync",
    "--disable-background-networking",
    "--disable-component-update",
    "--no-first-run",
    "--no-pdf-header-footer",
    // 不需要存密碼。不加的話 Chrome 會去開系統鑰匙圈，鎖住或找不到時跳出授權視窗
    "--use-mock-keychain",
];

fn browser_args(profile: &Path, pdf_path: &Path, html_path: &Path) -> Vec<String> {
    let mut args: Vec<String> = BROWSER_FLAGS.iter().map(|f| f.to_string()).collect();
    args.push(format!("--user-data-dir={}", profile.display()));
    args.push(format!("--print-to-pdf={}", pdf_path.display()));
    args.push(file_url(html_path));
    args
}

fn build_illustration_html(file_path: &Path) -> String {
    format!(
        "<div class=\"illustration\"><img src=\"{}\" alt=\"插畫\"></div>\n",
        html_escape::encode_double_quoted_attribute(&file_url(file_path))
    )
}

fn stylesheet(options: &PdfOptions) -> String {
    let page = match options.page_size {
        PageSize::A4 => "A4",
        PageSize::Letter => "letter",
        PageSize::Legal => "legal",
    };
    let chapter = match options.chapter_break {
        ChapterBreak::NewPage => "break-before: page;",
        ChapterBreak::Spaced => "margin-top: 5em;",
        ChapterBreak::Continuous => "margin-top: 1.5em;",
    };
    format!(
        r#"
        @page {{ size: {page}; margin: 20mm; }}
        body {{
            font-family: "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", sans-serif;
            font-size: {font_size}px;
            line-height: 1.6;
            color: #333;
            margin: 0;
        }}
        .cover {{ break-after: page; text-align: center; margin-top: 200px; }}
        .cover h1 {{ font-size: 36px; margin-bottom: 50px; color: #2c3e50; }}
        .cover .author {{ font-size: 18px; margin-bottom: 40px; }}
        .chapter + .chapter {{ {chapter} }}
        .chapter-title {{
            font-size: 24px;
            margin: 0 0 20px;
            color: #2c3e50;
            border-bottom: 2px solid #3498db;
            padding-bottom: 10px;
            break-after: avoid;
        }}
        .chapter-content {{ text-align: justify; }}
        .chapter-content p {{ margin: 0 0 1em; text-indent: 2em; }}
        .chapter-content h1, .chapter-content h2, .chapter-content h3 {{ margin: 20px 0 10px; break-after: avoid; }}
        .gallery {{ break-before: page; }}
        .illustration {{ text-align: center; margin: 30px 0; break-inside: avoid; }}
        .illustration img {{ max-width: 70%; max-height: 220mm; border-radius: 8px; }}
        "#,
        font_size = options.font_size.clamp(8.0, 24.0),
    )
}

/// 內容都是使用者與 AI 寫的文字，全部跳脫過；再用 CSP 確保頁面不能執行程式或連網
pub(crate) fn create_html_content(
    title: &str,
    chapters: &[Chapter],
    illustrations: &[IllustrationFile],
    options: &PdfOptions,
) -> Result<String, String> {
    let title = html_escape::encode_text(title);
    let mut body = String::new();

    if options.include_cover {
        let author = match options.author.trim() {
            "" => String::new(),
            name => format!("<p class=\"author\">{}</p>", html_escape::encode_text(name)),
        };
        body.push_str(&format!(
            "<div class=\"cover\"><h1>{title}</h1>{author}<p>Genesis Chronicle 創世紀年史</p></div>\n"
        ));
    }

    let placement = options.illustrations;
    let mut pictures = illustrations.iter().map(|picture| build_illustration_html(&picture.file_path));
    for chapter in chapters {
        let picture = match placement {
            IllustrationPlacement::ChapterStart | IllustrationPlacement::ChapterEnd => {
                pictures.next().unwrap_or_default()
            }
            _ => String::new(),
        };
        let (before, after) = match placement {
            IllustrationPlacement::ChapterEnd => ("", picture.as_str()),
            _ => (picture.as_str(), ""),
        };
        body.push_str(&format!(
            "<div class=\"chapter\"><h1 class=\"chapter-title\">{}</h1>{before}\
             <div class=\"chapter-content\">{}</div>{after}</div>\n",
            html_escape::encode_text(&chapter.title),
            convert_slate_to_html(chapter.content.as_deref().unwrap_or_default())?,
        ));
    }

    if placement != IllustrationPlacement::None {
        let rest: String = pictures.collect();
        if !rest.is_empty() {
            body.push_str(&format!(
                "<div class=\"gallery\"><h1 class=\"chapter-title\">插畫集錦</h1>{rest}</div>\n"
            ));
        }
    }

    Ok(format!(
        "<!DOCTYPE html>\n<html lang=\"zh-TW\"><head><meta charset=\"UTF-8\">\
         <meta http-equiv=\"Content-Security-Policy\" \
         content=\"default-src 'none'; img-src file:; style-src 'unsafe-inline'\">\
         <title>{title}</title><style>{}</style></head>\n<body>\n{body}</body></html>",
        stylesheet(options)
    ))
}

/// 每一頁在 PDF 裡是一個 `/Type /Page` 物件，`/Type /Pages` 是目錄不算
fn count_pages(pdf: &[u8]) -> Option<usize> {
    const PAGE: &[u8] = b"/Type /Page";
    let pages = pdf
        .windows(PAGE.len() + 1)
        .filter(|window| window.starts_with(PAGE) && !window[PAGE.len()].is_ascii_alphanumeric())
        .count();
    (pages > 0).then_some(pages)
}

async fn print_to_pdf(browser: &Path, html: &str) -> Result<Vec<u8>, String> {
    // 稿子會暫時寫在這裡。資料夾名稱猜不到，只有自己能讀，離開時整個刪掉
    let work = tempfile::Builder::new()
        .prefix("genesis-pdf-")
        .tempdir()
        .map_err(|e| format!("無法建立暫存資料夾: {}", e))?;
    let (html_path, pdf_path) = (work.path().join("book.html"), work.path().join("book.pdf"));
    fs::write(&html_path, html).map_err(|e| format!("無法寫入暫存檔: {}", e))?;

    let run = tokio::process::Command::new(browser)
        .args(browser_args(&work.path().join("profile"), &pdf_path, &html_path))
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true)
        .output();
    let outcome = tokio::time::timeout(PRINT_TIMEOUT, run).await;
    // 瀏覽器還沒放開設定檔時整個資料夾會刪不掉，所以稿子先單獨刪
    let _ = fs::remove_file(&html_path);

    let output = outcome
        .map_err(|_| "瀏覽器排版超過 5 分鐘沒有完成，已停止".to_string())?
        .map_err(|e| format!("無法啟動瀏覽器: {}", e))?;
    let pdf = fs::read(&pdf_path).unwrap_or_default();
    let _ = fs::remove_file(&pdf_path);
    if !pdf.starts_with(b"%PDF-") {
        log::error!("瀏覽器沒有產生 PDF（{}）: {}", output.status, String::from_utf8_lossy(&output.stderr));
        return Err(format!("瀏覽器沒有產生 PDF（{}）", output.status));
    }
    Ok(pdf)
}

#[command]
pub async fn generate_pdf_chrome(
    project_id: String,
    options: Option<PdfOptions>,
) -> Result<PdfResult, String> {
    let started = Instant::now();
    let options = options.unwrap_or_default();
    let browser = find_browser()?;

    let title = {
        let db = get_db().map_err(|e| format!("資料庫連接失敗: {}", e))?;
        let conn = db.lock().map_err(|_| "資料庫鎖定狀態異常，請重新啟動應用程式".to_string())?;
        conn.query_row("SELECT name FROM projects WHERE id = ?1", [&project_id], |row| row.get::<_, String>(0))
            .map_err(|e| match e {
                rusqlite::Error::QueryReturnedNoRows => "專案不存在".to_string(),
                e => format!("獲取專案失敗: {}", e),
            })?
    };
    let chapters = get_chapters_by_project_id(project_id.clone()).await?;
    if chapters.is_empty() {
        return Err("專案沒有章節內容".to_string());
    }
    let illustrations = match options.illustrations {
        IllustrationPlacement::None => Vec::new(),
        _ => scan_project_illustrations(&project_id)?,
    };

    let html = create_html_content(&title, &chapters, &illustrations, &options)?;
    let pdf = print_to_pdf(&browser, &html).await?;
    let saved = save_to_downloads(&title, "pdf", &mut pdf.as_slice())?;

    log::info!("PDF 匯出完成: {} 章，{} 位元組，{:?}", chapters.len(), pdf.len(), started.elapsed());
    Ok(PdfResult {
        file_path: saved.to_string_lossy().into_owned(),
        file_size: pdf.len() as u64,
        page_count: count_pages(&pdf),
        chapter_count: chapters.len(),
        title,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn abs(rel: &str) -> String {
        std::env::temp_dir().join(rel).to_string_lossy().into_owned()
    }

    fn src_attr(html: &str) -> &str {
        html.split(r#"src=""#).nth(1).and_then(|s| s.split('"').next()).unwrap()
    }

    #[test]
    fn illustration_html_neutralizes_quotes_in_path() {
        let html = build_illustration_html(Path::new(&abs(r#"a" onerror="alert(1)"#)));
        assert!(!html.contains(r#"" onerror"#), "屬性被跳脫: {}", html);
        assert!(html.contains("%22"), "雙引號應被編碼: {}", html);
        assert!(!src_attr(&html).contains('"'), "src 屬性值內不得有裸引號: {}", html);
    }

    #[test]
    fn illustration_url_encodes_fragment_and_query_chars() {
        let html = build_illustration_html(Path::new(&abs("scene #1?x.png")));
        assert!(html.contains("%23"), "# 未編碼會被當成 fragment: {}", html);
        assert!(html.contains("%3F"), "? 未編碼會被當成 query: {}", html);
    }

    #[test]
    fn illustration_html_escapes_ampersand_left_literal_by_url() {
        let html = build_illustration_html(Path::new(&abs("a&b.png")));
        assert!(html.contains("a&amp;b.png"), "& 會被當成實體參照起始: {}", html);
    }

    #[test]
    fn illustration_html_keeps_normal_path_usable() {
        let html = build_illustration_html(Path::new(&abs("genesis/img_01.png")));
        let src = src_attr(&html);
        assert!(src.starts_with("file:///"), "{}", src);
        assert!(src.ends_with("/genesis/img_01.png"), "{}", src);
    }

    #[test]
    fn illustration_html_falls_back_on_relative_path() {
        let html = build_illustration_html(Path::new("relative/img.png"));
        assert!(html.contains("relative/img.png"), "{}", html);
        assert!(!html.contains(r#"" onerror"#), "{}", html);
    }

    #[test]
    fn relative_path_fallback_still_blocks_attribute_injection() {
        let html = build_illustration_html(Path::new(r#"relative/a" onerror="alert(1)"#));
        assert!(!html.contains(r#"" onerror"#), "fallback 仍須擋住屬性跳脫: {}", html);
        assert!(!src_attr(&html).contains('"'), "{}", html);
    }

    #[test]
    fn the_browser_runs_on_a_throwaway_profile_with_web_security_on() {
        let args = browser_args(Path::new("/w/profile"), Path::new("/w/out.pdf"), Path::new(&abs("in.html")));
        assert!(!args.iter().any(|a| a.contains("disable-web-security") || a.contains("no-sandbox")));
        for expected in ["--headless", "--use-mock-keychain", "--user-data-dir=/w/profile", "--print-to-pdf=/w/out.pdf"] {
            assert!(args.iter().any(|a| a == expected), "少了 {}", expected);
        }
        assert!(args.last().unwrap().starts_with("file://"));
    }

    fn chapter(title: &str, text: &str) -> Chapter {
        serde_json::from_value(serde_json::json!({
            "id": title, "project_id": "p", "title": title, "order_index": 0, "chapter_number": 0,
            "content": if text.is_empty() { String::new() } else {
                serde_json::json!([{ "type": "paragraph", "children": [{ "text": text }] }]).to_string()
            },
            "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"
        }))
        .unwrap()
    }

    fn pictures(names: &[&str]) -> Vec<IllustrationFile> {
        names
            .iter()
            .map(|name| IllustrationFile { file_path: PathBuf::from(abs(name)), filename: name.to_string() })
            .collect()
    }

    /// 只留下順序，方便比對圖片落在哪一段文字前後
    fn order(placement: IllustrationPlacement, images: &[&str]) -> Vec<String> {
        let options = PdfOptions { illustrations: placement, include_cover: false, ..Default::default() };
        let chapters = [chapter("甲章", "甲文"), chapter("乙章", "乙文")];
        let html = create_html_content("書", &chapters, &pictures(images), &options).unwrap();
        let mut found: Vec<(usize, String)> = ["甲章", "甲文", "乙章", "乙文", "插畫集錦"]
            .iter()
            .chain(images)
            .filter_map(|mark| Some((html.find(mark)?, mark.to_string())))
            .collect();
        found.sort();
        found.into_iter().map(|(_, mark)| mark).collect()
    }

    #[test]
    fn every_illustration_ends_up_in_the_book_exactly_where_asked() {
        use IllustrationPlacement::*;
        let three = ["1.png", "2.png", "3.png"];
        assert_eq!(order(ChapterStart, &three), ["甲章", "1.png", "甲文", "乙章", "2.png", "乙文", "插畫集錦", "3.png"]);
        assert_eq!(order(ChapterEnd, &three), ["甲章", "甲文", "1.png", "乙章", "乙文", "2.png", "插畫集錦", "3.png"]);
        assert_eq!(order(Gallery, &three), ["甲章", "甲文", "乙章", "乙文", "插畫集錦", "1.png", "2.png", "3.png"]);
        assert_eq!(order(None, &three), ["甲章", "甲文", "乙章", "乙文"]);
        assert_eq!(order(ChapterStart, &three[..1]), ["甲章", "1.png", "甲文", "乙章", "乙文"]);
    }

    #[test]
    fn every_option_changes_the_page() {
        let html = |json: serde_json::Value| {
            let options: PdfOptions = serde_json::from_value(json).unwrap();
            create_html_content("書名", &[chapter("章", "文")], &[], &options).unwrap()
        };
        let plain = html(serde_json::json!({}));
        assert!(plain.contains("size: A4") && plain.contains("font-size: 12px") && plain.contains("class=\"cover\""));
        assert!(plain.contains(".chapter + .chapter { break-before: page; }") && !plain.contains("class=\"author\""));
        assert!(html(serde_json::json!({ "page_size": "Letter" })).contains("size: letter"));
        assert!(html(serde_json::json!({ "page_size": "Legal" })).contains("size: legal"));
        assert!(html(serde_json::json!({ "font_size": 18 })).contains("font-size: 18px"));
        assert!(html(serde_json::json!({ "font_size": 900 })).contains("font-size: 24px"));
        assert!(!html(serde_json::json!({ "include_cover": false })).contains("class=\"cover\""));
        assert!(html(serde_json::json!({ "author": " 林 <b> " })).contains("林 &lt;b&gt;</p>"));
        assert!(html(serde_json::json!({ "chapter_break": "spaced" })).contains("margin-top: 5em"));
        assert!(html(serde_json::json!({ "chapter_break": "continuous" })).contains("margin-top: 1.5em"));
    }

    #[test]
    fn an_empty_chapter_does_not_stop_the_export() {
        let html = create_html_content("書", &[chapter("空章", "")], &[], &PdfOptions::default()).unwrap();
        assert!(html.contains("空章"));
    }

    #[test]
    fn story_text_cannot_become_part_of_the_page() {
        let evil = "<script>x</script>";
        let html = create_html_content(evil, &[chapter(evil, evil)], &[], &PdfOptions::default()).unwrap();
        assert!(!html.contains("<script"));
        assert!(html.contains("default-src 'none'"));
    }

    #[test]
    fn pages_are_counted_without_counting_the_index() {
        assert_eq!(count_pages(b"<</Type /Pages /Count 2>> <</Type /Page\n>> <</Type /Page/Parent 1>>"), Some(2));
        assert_eq!(count_pages(b"not a pdf"), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_browser_that_fails_is_an_error_not_a_finished_book() {
        for program in ["/usr/bin/false", "/usr/bin/true", "/nonexistent"] {
            assert!(tauri::async_runtime::block_on(print_to_pdf(Path::new(program), "x")).is_err());
        }
    }

    /// 需要這台電腦有瀏覽器，沒有就略過
    #[test]
    fn a_real_browser_prints_every_page() {
        let Ok(browser) = find_browser() else { return };
        let chapters = [chapter("第一章", "很久以前"), chapter("第二章", "後來")];
        let html = create_html_content("書", &chapters, &[], &PdfOptions::default()).unwrap();
        let pdf = tauri::async_runtime::block_on(print_to_pdf(&browser, &html)).unwrap();
        assert_eq!(count_pages(&pdf), Some(3), "封面加兩章");
    }
}
