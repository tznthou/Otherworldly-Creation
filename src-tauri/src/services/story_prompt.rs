//! 組出續寫用的提示詞：故事背景、角色、前情，以及游標前後的文字。

use rusqlite::{Connection, OptionalExtension};
use serde_json::Value;

/// 游標前後各帶多少字。前面決定語氣和劇情，後面只是用來銜接。
const BEFORE_CHARS: usize = 4000;
const AFTER_CHARS: usize = 600;
/// 沒有要求帶入前面章節時，至少接得上前一章的結尾
const PREVIOUS_ENDING_CHARS: usize = 600;
const CHARACTERS_CHARS: usize = 3000;
const NOTES_CHARS: usize = 1500;

pub const SYSTEM_PROMPT: &str = "你是中文小說的續寫助手。用臺灣繁體中文寫作，只輸出要放進稿子的故事內容，\
不要標題、說明、思考過程或任何評論。";

/// 續寫的位置與份量
pub struct Continuation<'a> {
    pub project_id: &'a str,
    pub chapter_id: &'a str,
    /// 編輯器裡游標之前、之後的文字，段落之間以換行分開
    pub before: &'a str,
    pub after: &'a str,
    /// 前面章節最多帶入幾個字，0 代表只帶前一章的結尾
    pub earlier_chars: usize,
    /// 希望寫多少字
    pub length: i32,
}

pub fn continuation_prompt(conn: &Connection, request: &Continuation) -> Result<String, String> {
    let failed = |e: rusqlite::Error| format!("讀取作品資料失敗: {}", e);
    let (name, description, kind) = conn
        .query_row("SELECT name, description, type FROM projects WHERE id = ?1", [request.project_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?, row.get::<_, Option<String>>(2)?))
        })
        .optional()
        .map_err(failed)?
        .ok_or("找不到這部作品")?;
    let (title, metadata) = conn
        .query_row(
            "SELECT title, metadata FROM chapters WHERE id = ?1 AND project_id = ?2",
            [request.chapter_id, request.project_id],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?)),
        )
        .optional()
        .map_err(failed)?
        .ok_or("找不到這個章節")?;

    let before = ending(request.before, BEFORE_CHARS);
    let mut sections = vec![background(&name, description.as_deref(), kind.as_deref())];
    sections.extend(characters(conn, request.project_id, &before).map_err(failed)?);
    sections.extend(relationships(conn, request.project_id).map_err(failed)?);
    sections.extend(earlier_chapters(conn, request).map_err(failed)?);
    sections.push(format!("【目前章節】\n{}", title));
    if let Some(notes) = notes(metadata.as_deref()) {
        sections.push(format!("【作者對這一章的筆記】\n{}", opening(&notes, NOTES_CHARS)));
    }
    if !before.is_empty() {
        sections.push(format!("【續寫位置之前的內容】\n{}", before));
    }
    let after = opening(request.after, AFTER_CHARS);
    if !after.is_empty() {
        sections.push(format!("【續寫位置之後的內容】\n{}", after));
    }
    sections.push(instructions(!before.is_empty(), !after.is_empty(), request.length));
    Ok(sections.join("\n\n"))
}

fn background(name: &str, description: Option<&str>, kind: Option<&str>) -> String {
    let mut text = format!("【故事背景】\n書名：{}", name);
    if let Some(description) = description.map(str::trim).filter(|text| !text.is_empty()) {
        text.push_str(&format!("\n簡介：{}", description));
    }
    let kind = match kind.unwrap_or_default() {
        "isekai" => "異世界",
        "school" => "校園",
        "scifi" => "科幻",
        "fantasy" => "奇幻",
        "blank" | "" => return text,
        other => other,
    };
    text.push_str(&format!("\n類型：{}", kind));
    text
}

/// 正在場上的角色排前面，篇幅不夠時先保留他們
fn characters(conn: &Connection, project_id: &str, before: &str) -> rusqlite::Result<Option<String>> {
    let mut cast = conn
        .prepare("SELECT name, description, attributes FROM characters WHERE project_id = ?1 ORDER BY created_at, id")?
        .query_map([project_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?, row.get::<_, Option<String>>(2)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    cast.sort_by_key(|(name, _, _)| !before.contains(name.as_str()));

    let mut text = String::new();
    let mut used = 0;
    for (name, description, attributes) in cast {
        let entry = character(&name, description.as_deref(), attributes.as_deref());
        used += entry.chars().count();
        if used > CHARACTERS_CHARS && !text.is_empty() {
            break;
        }
        text.push('\n');
        text.push_str(&entry);
    }
    Ok((!text.is_empty()).then(|| format!("【角色設定】{}", text)))
}

fn character(name: &str, description: Option<&str>, attributes: Option<&str>) -> String {
    const LABELS: [(&str, &str); 6] = [
        ("archetype", "類型"),
        ("age", "年齡"),
        ("gender", "性別"),
        ("appearance", "外貌"),
        ("personality", "個性"),
        ("background", "背景"),
    ];
    let attributes: Value = attributes.and_then(|text| serde_json::from_str(text).ok()).unwrap_or_default();
    let mut details: Vec<String> = LABELS
        .iter()
        .filter_map(|(key, label)| {
            let value = match &attributes[*key] {
                Value::String(text) => text.trim().to_string(),
                Value::Number(number) => number.to_string(),
                _ => return None,
            };
            (!value.is_empty()).then(|| format!("{}：{}", label, value))
        })
        .collect();
    // 畫面會把背景同時存進描述，不重複說兩次
    if let Some(text) = description.map(str::trim).filter(|text| !text.is_empty()) {
        if attributes["background"].as_str().map(str::trim) != Some(text) {
            details.push(format!("描述：{}", text));
        }
    }
    std::iter::once(format!("◆ {}", name)).chain(details.into_iter().map(|line| format!("  {}", line))).collect::<Vec<_>>().join("\n")
}

fn relationships(conn: &Connection, project_id: &str) -> rusqlite::Result<Option<String>> {
    let lines = conn
        .prepare(
            "SELECT a.name, b.name, r.relationship_type, r.description
             FROM character_relationships r
             JOIN characters a ON r.from_character_id = a.id
             JOIN characters b ON r.to_character_id = b.id
             WHERE a.project_id = ?1 ORDER BY r.created_at, r.id LIMIT 60",
        )?
        .query_map([project_id], |row| {
            let (from, to, kind) = (row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?);
            let detail = row.get::<_, Option<String>>(3)?.filter(|text| !text.trim().is_empty());
            Ok(format!("- {}對{}：{}{}", from, to, kind, detail.map(|text| format!("（{}）", text.trim())).unwrap_or_default()))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok((!lines.is_empty()).then(|| format!("【角色關係】\n{}", lines.join("\n"))))
}

/// 從最近的一章往回帶，放不下的那一章只留結尾
fn earlier_chapters(conn: &Connection, request: &Continuation) -> rusqlite::Result<Option<String>> {
    let mut stmt = conn.prepare(
        "SELECT title, content FROM chapters
         WHERE project_id = ?1 AND (order_index, created_at, id) <
               (SELECT order_index, created_at, id FROM chapters WHERE id = ?2)
         ORDER BY order_index DESC, created_at DESC, id DESC",
    )?;
    let mut rows = stmt.query([request.project_id, request.chapter_id])?;
    let mut remaining = if request.earlier_chars == 0 { PREVIOUS_ENDING_CHARS } else { request.earlier_chars };
    let mut parts = Vec::new();
    while let Some(row) = rows.next()? {
        let text = chapter_text(row.get::<_, Option<String>>(1)?.as_deref().unwrap_or_default());
        if text.is_empty() {
            continue;
        }
        let kept = ending(&text, remaining);
        let whole = kept.chars().count() == text.chars().count();
        parts.push(format!("〈{}〉{}\n{}", row.get::<_, String>(0)?, if whole { "" } else { "（只附結尾）" }, kept));
        remaining = remaining.saturating_sub(kept.chars().count());
        if request.earlier_chars == 0 || !whole || remaining == 0 {
            break;
        }
    }
    parts.reverse();
    Ok((!parts.is_empty()).then(|| format!("【前面的章節】\n{}", parts.join("\n\n"))))
}

fn notes(metadata: Option<&str>) -> Option<String> {
    let metadata: Value = serde_json::from_str(metadata?).ok()?;
    metadata["notes"].as_str().map(str::trim).filter(|text| !text.is_empty()).map(String::from)
}

fn instructions(has_before: bool, has_after: bool, length: i32) -> String {
    let start = match (has_before, has_after) {
        (true, true) => "從「續寫位置之前的內容」最後一個字接著寫，並自然銜接到「續寫位置之後的內容」。不要重複前後已有的文字。",
        (true, false) => "從「續寫位置之前的內容」最後一個字接著寫。不要重複已有的文字。",
        (false, true) => "寫出「續寫位置之後的內容」前面的段落，並自然銜接。不要重複已有的文字。",
        (false, false) => "這一章還沒有內容，請寫出開頭。",
    };
    format!(
        "【要求】\n{}\n維持原本的敘事視角、語氣、時間和地點，角色的言行要符合設定。\n篇幅大約 {} 字，在完整的句子結束。",
        start, length
    )
}

/// 編輯器存的格式轉成純文字，一個段落一行
fn chapter_text(content: &str) -> String {
    fn collect(node: &Value, text: &mut String) {
        if let Some(part) = node["text"].as_str() {
            text.push_str(part);
        }
        for child in node["children"].as_array().into_iter().flatten() {
            collect(child, text);
        }
    }
    let Ok(Value::Array(blocks)) = serde_json::from_str::<Value>(content) else {
        return String::new();
    };
    let lines: Vec<String> = blocks
        .iter()
        .map(|block| {
            let mut line = String::new();
            collect(block, &mut line);
            line
        })
        .collect();
    lines.join("\n").trim().to_string()
}

fn is_break(c: char) -> bool {
    matches!(c, '。' | '！' | '？' | '」' | '』' | '…' | '\n' | '.' | '!' | '?')
}

/// 留下最後幾個字，並從完整的句子開始
fn ending(text: &str, limit: usize) -> String {
    let text = text.trim();
    let total = text.chars().count();
    if total <= limit {
        return text.to_string();
    }
    let tail: Vec<char> = text.chars().skip(total - limit).collect();
    // 整段都沒有標點時照字數切，總比什麼都不給好
    let sentence_end = tail.iter().take(limit / 2).position(|c| is_break(*c));
    let start = sentence_end.map_or(0, |end| end + tail[end..].iter().take_while(|c| is_break(**c)).count());
    tail[start..].iter().collect::<String>().trim().to_string()
}

/// 留下開頭幾個字，並停在完整的句子
fn opening(text: &str, limit: usize) -> String {
    let text = text.trim();
    if text.chars().count() <= limit {
        return text.to_string();
    }
    let head: Vec<char> = text.chars().take(limit).collect();
    let end = head.iter().rposition(|c| is_break(*c)).filter(|end| *end >= limit / 2).map_or(limit, |end| end + 1);
    head[..end].iter().collect::<String>().trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::migrations::run_migrations;
    use rusqlite::params;

    fn slate(paragraphs: &[&str]) -> String {
        let blocks: Vec<_> = paragraphs
            .iter()
            .map(|text| serde_json::json!({"type": "paragraph", "children": [{"text": text, "bold": true}]}))
            .collect();
        serde_json::to_string(&blocks).unwrap()
    }

    fn library() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name, description, type) VALUES ('p', '星之書', '少年與龍', 'isekai')", []).unwrap();
        for (id, order, title, text) in [
            ("c1", 1, "啟程", vec!["第一章開頭。", "第一章結尾。"]),
            ("c2", 2, "森林", vec!["第二章開頭。", "第二章結尾。"]),
            ("c3", 3, "城門", vec!["存檔裡的舊內容。"]),
            ("c4", 4, "之後", vec!["第四章不該出現。"]),
        ] {
            conn.execute(
                "INSERT INTO chapters (id, project_id, title, content, order_index, metadata) VALUES (?1, 'p', ?2, ?3, ?4, ?5)",
                params![id, title, slate(&text), order, r#"{"notes":"讓她先開口"}"#],
            )
            .unwrap();
        }
        for (id, name) in [("a", "艾倫"), ("b", "莉亞")] {
            conn.execute(
                "INSERT INTO characters (id, project_id, name, description, attributes) VALUES (?1, 'p', ?2, '孤兒', ?3)",
                params![id, name, r#"{"age":17,"personality":"倔強","background":"孤兒","gender":""}"#],
            )
            .unwrap();
        }
        conn.execute(
            "INSERT INTO character_relationships (id, from_character_id, to_character_id, relationship_type, description)
             VALUES ('r', 'a', 'b', '青梅竹馬', ''), ('s', 'b', 'a', '暗戀', ' 沒說出口 ')",
            [],
        )
        .unwrap();
        conn
    }

    fn at<'a>(before: &'a str, after: &'a str, earlier_chars: usize) -> Continuation<'a> {
        Continuation { project_id: "p", chapter_id: "c3", before, after, earlier_chars, length: 600 }
    }

    #[test]
    fn the_model_sees_the_story_around_the_cursor() {
        let prompt = continuation_prompt(&library(), &at("城門緩緩打開。\n莉亞、艾倫……停下腳步。", "天亮了。", 0)).unwrap();
        for part in [
            "書名：星之書", "簡介：少年與龍", "類型：異世界", "年齡：17", "個性：倔強", "艾倫對莉亞：青梅竹馬\n", "莉亞對艾倫：暗戀（沒說出口）", "城門\n",
            "讓她先開口", "【續寫位置之前的內容】\n城門緩緩打開。\n莉亞、艾倫……停下腳步。", "【續寫位置之後的內容】\n天亮了。", "600 字",
        ] {
            assert!(prompt.contains(part), "缺少 {}\n{}", part, prompt);
        }
        for noise in ["children", "\"text\"", "{", "存檔裡的舊內容", "第四章", "性別", "描述：孤兒"] {
            assert!(!prompt.contains(noise), "不該有 {}\n{}", noise, prompt);
        }
    }

    #[test]
    fn earlier_chapters_come_in_when_asked_for() {
        let prompt = |chars| continuation_prompt(&library(), &at("城門。", "", chars)).unwrap();
        let only_previous = prompt(0);
        assert!(only_previous.contains("第二章結尾。") && !only_previous.contains("第一章"));
        let everything = prompt(4000);
        let (first, second) = (everything.find("第一章開頭。").unwrap(), everything.find("第二章開頭。").unwrap());
        assert!(first < second, "要照故事順序");
        let tight = prompt(22);
        assert!(tight.contains("第一章結尾。") && !tight.contains("第一章開頭。") && tight.contains("（只附結尾）"), "{}", tight);
        // 第二章剛好放滿，或放到一半，都不再往前帶
        for chars in [13, 10] {
            let full = prompt(chars);
            assert!(full.contains("第二章結尾。") && !full.contains("啟程"), "{}", full);
        }
    }

    #[test]
    fn characters_on_stage_are_kept_first() {
        let conn = library();
        let long = "長".repeat(CHARACTERS_CHARS);
        conn.execute("UPDATE characters SET description = ?1", [long]).unwrap();
        let prompt = continuation_prompt(&conn, &at("莉亞抬起頭。", "", 0)).unwrap();
        assert!(prompt.contains("◆ 莉亞") && !prompt.contains("◆ 艾倫"));
    }

    #[test]
    fn an_empty_chapter_asks_for_an_opening() {
        let prompt = continuation_prompt(&library(), &at(" \n", "", 0)).unwrap();
        assert!(prompt.contains("請寫出開頭") && !prompt.contains("續寫位置之前"));
        assert!(continuation_prompt(&library(), &Continuation { chapter_id: "x", ..at("", "", 0) }).is_err());
    }

    #[test]
    fn long_text_is_cut_at_a_sentence_by_characters() {
        assert_eq!(ending("甲甲甲。乙乙乙乙。丙丙丙丙。", 11), "乙乙乙乙。丙丙丙丙。");
        assert_eq!(ending("她說：「走吧。」他點頭。", 7), "他點頭。");
        assert_eq!(ending(&"字".repeat(50), 10), "字".repeat(10));
        // 標點離切點太遠時照字數切，不然會丟掉一大半
        assert_eq!(ending("甲甲甲甲甲甲甲甲甲甲。乙", 10), "甲甲甲甲甲甲甲甲。乙");
        assert_eq!(opening("甲。乙乙乙乙乙乙乙乙乙乙", 10), "甲。乙乙乙乙乙乙乙乙");
        assert_eq!(opening("甲甲甲。乙乙乙。丙丙", 9), "甲甲甲。乙乙乙。");
        assert_eq!(opening(&"字".repeat(50), 10), "字".repeat(10));
        assert_eq!(chapter_text("不是 JSON"), "");
    }
}
