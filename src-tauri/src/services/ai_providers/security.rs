use anyhow::{anyhow, Result};

use super::r#trait::AIGenerationRequest;

/// 以字數計。中文一個字佔三個位元組，用位元組算會讓長章節還沒到上限就被擋下
const MAX_PROMPT_CHARS: usize = 100_000;

fn within(name: &str, value: f64, min: f64, max: f64) -> Result<()> {
    // NaN 和任何數比較都是 false，所以要問「是不是在範圍內」
    if value >= min && value <= max {
        Ok(())
    } else {
        Err(anyhow!("{} 必須在 {} 到 {} 之間，目前是 {}", name, min, max, value))
    }
}

/// 送出去之前檢查參數與提示詞
pub fn validate(request: &AIGenerationRequest) -> Result<()> {
    if request.model.trim().is_empty() {
        return Err(anyhow!("請先選擇模型"));
    }
    if request.prompt.trim().is_empty() {
        return Err(anyhow!("提示詞不能為空"));
    }
    for text in [Some(&request.prompt), request.system_prompt.as_ref()].into_iter().flatten() {
        let length = text.chars().count();
        if length > MAX_PROMPT_CHARS {
            return Err(anyhow!("內容太長，最多 {} 字，目前 {} 字", MAX_PROMPT_CHARS, length));
        }
    }
    let params = &request.params;
    within("創意度", params.temperature, 0.0, 2.0)?;
    within("生成長度", f64::from(params.max_tokens), 1.0, 32768.0)?;
    if let Some(value) = params.top_p {
        within("多樣性", value, 0.0, 1.0)?;
    }
    if let Some(value) = params.presence_penalty {
        within("重複懲罰", value, -2.0, 2.0)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::ai_providers::AIGenerationParams;

    fn request(prompt: String, params: AIGenerationParams) -> AIGenerationRequest {
        AIGenerationRequest { model: "m".into(), prompt, system_prompt: None, params }
    }

    #[test]
    fn a_long_chinese_chapter_is_accepted() {
        assert!(validate(&request("字".repeat(100_000), Default::default())).is_ok());
        assert!(validate(&request("字".repeat(100_001), Default::default())).is_err());
        assert!(validate(&request("  ".into(), Default::default())).is_err());
    }

    #[test]
    fn settings_outside_the_range_are_refused() {
        let ok = AIGenerationParams::default();
        for params in [
            AIGenerationParams { temperature: 3.0, ..ok.clone() },
            AIGenerationParams { temperature: f64::NAN, ..ok.clone() },
            AIGenerationParams { max_tokens: 0, ..ok.clone() },
            AIGenerationParams { max_tokens: 40_000, ..ok.clone() },
            AIGenerationParams { top_p: Some(1.1), ..ok.clone() },
            AIGenerationParams { presence_penalty: Some(-3.0), ..ok.clone() },
        ] {
            assert!(validate(&request("續寫".into(), params.clone())).is_err(), "{:?}", params);
        }
        assert!(validate(&request("續寫".into(), ok)).is_ok());
    }
}
