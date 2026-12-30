//! 把模型的回覆整理成可以放進稿子的文字。
//!
//! 思考過程、拒絕訊息都不是故事。寧可告訴使用者沒寫出來，也不能把它們當成稿子。

use std::sync::LazyLock;

use regex::Regex;

/// 模型為什麼停下來
#[derive(Debug, Clone, PartialEq)]
pub enum Ending {
    Finished,
    /// 用完長度上限
    OutOfLength,
    /// 模型或服務不肯寫，附上它給的理由
    Refused(Option<String>),
}

static THINKING_BLOCKS: LazyLock<Vec<Regex>> = LazyLock::new(|| {
    [
        r"(?is)<(?:think|thinking|thought|reasoning|reflection)(?:\s[^>]*)?>.*?</(?:think|thinking|thought|reasoning|reflection)\s*>",
        r"(?is)\[thinking\].*?\[/thinking\]",
        r"(?is)```thinking\b.*?```",
    ]
    .iter()
    .map(|pattern| Regex::new(pattern).expect("固定的規則一定能編譯"))
    .collect()
});

/// 有些模型的範本會吃掉開頭的標籤，只留下結尾
static THINKING_END: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)^.*</(?:think|thinking)\s*>").expect("固定的規則一定能編譯"));

/// 只有開頭沒有結尾：想到一半就被截斷，後面全是思考過程
static THINKING_CUT_OFF: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)(?:<(?:think|thinking)(?:\s[^>]*)?>|\[thinking\]|```thinking\b).*$").expect("固定的規則一定能編譯")
});

static EXTRA_BLANK_LINES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\n[ \t]*(?:\n[ \t]*){2,}").expect("固定的規則一定能編譯"));

fn without_thinking(raw: &str) -> String {
    let mut text = raw.replace("\r\n", "\n");
    for block in THINKING_BLOCKS.iter() {
        text = block.replace_all(&text, "").into_owned();
    }
    text = THINKING_END.replace(&text, "").into_owned();
    text = THINKING_CUT_OFF.replace(&text, "").into_owned();
    EXTRA_BLANK_LINES.replace_all(&text, "\n\n").trim().to_string()
}

/// 取出故事正文；沒有正文就說明原因
pub fn story_text(raw: &str, ending: Ending) -> Result<String, String> {
    if let Ending::Refused(reason) = ending {
        return Err(match reason.map(|reason| reason.trim().to_string()).filter(|reason| !reason.is_empty()) {
            Some(reason) => format!("模型不願意寫這一段：{}", reason),
            None => "模型不願意寫這一段，請調整內容或換一個模型".to_string(),
        });
    }
    let text = without_thinking(raw);
    if !text.is_empty() {
        return Ok(text);
    }
    Err(if ending == Ending::OutOfLength || !raw.trim().is_empty() {
        "模型把長度都用在思考，還沒寫出正文。請調高生成長度，或換一個不需要長時間思考的模型".to_string()
    } else {
        "模型沒有回傳任何文字，請再試一次".to_string()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cleaned(raw: &str) -> String {
        story_text(raw, Ending::Finished).unwrap()
    }

    #[test]
    fn thinking_is_removed_in_every_form_models_use() {
        for raw in [
            "<think>先想想\n再寫</think>\n夜色降臨。",
            "<Thinking level=\"high\">嗯</Thinking>夜色降臨。",
            "[THINKING]嗯[/THINKING]夜色降臨。",
            "```thinking\n嗯\n```\n夜色降臨。",
            "先想想劇情\n</think>\n\n夜色降臨。",
            "夜色降臨。<think>要不要再寫",
        ] {
            assert_eq!(cleaned(raw), "夜色降臨。", "{}", raw);
        }
    }

    #[test]
    fn story_lines_are_never_thrown_away() {
        for story in [
            "他把 JSON 檔存進隨身碟。",
            "思考：這兩個字刻在石碑上。",
            "「走吧。」她說。\n\n「好。」",
            "\"Let's write: a letter,\" she said.\"",
            "他思考了很久 <3",
        ] {
            assert_eq!(cleaned(story), story);
        }
    }

    #[test]
    fn long_gaps_become_one_blank_line() {
        assert_eq!(cleaned("一\r\n\r\n\r\n \n二\n三"), "一\n\n二\n三");
    }

    #[test]
    fn a_reply_without_a_story_is_an_error_that_says_why() {
        let error = |raw, ending| story_text(raw, ending).unwrap_err();
        assert!(error("<think>想到一半", Ending::OutOfLength).contains("調高生成長度"));
        assert!(error("", Ending::OutOfLength).contains("調高生成長度"));
        assert!(error("<think>想完了</think>", Ending::Finished).contains("思考"));
        assert!(error(" \n", Ending::Finished).contains("沒有回傳"));
        assert!(error("抱歉", Ending::Refused(Some("內容不適合".into()))).contains("內容不適合"));
        assert!(error("", Ending::Refused(Some(" ".into()))).contains("換一個模型"));
    }
}
