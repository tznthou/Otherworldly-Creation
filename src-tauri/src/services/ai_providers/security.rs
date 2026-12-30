use anyhow::{Result, anyhow};

/// 安全常數配置
pub struct SecurityConstants;

impl SecurityConstants {
    // 參數驗證限制
    pub const MIN_TEMPERATURE: f64 = 0.0;
    pub const MAX_TEMPERATURE: f64 = 2.0;
    pub const MIN_MAX_TOKENS: i32 = 1;
    pub const MAX_MAX_TOKENS: i32 = 32768;
    pub const MIN_TOP_P: f64 = 0.0;
    pub const MAX_TOP_P: f64 = 1.0;
    pub const MIN_PENALTY: f64 = -2.0;
    pub const MAX_PENALTY: f64 = 2.0;
    
    // API 金鑰顯示配置
    pub const API_KEY_VISIBLE_PREFIX: usize = 4;
    pub const API_KEY_VISIBLE_SUFFIX: usize = 4;
    pub const API_KEY_MIN_LENGTH_TO_MASK: usize = 10;
}

/// 安全工具集合
pub struct SecurityUtils;

impl SecurityUtils {
    /// 遮蔽 API 金鑰，用於安全日誌記錄
    /// 
    /// # Examples
    ///
    /// 這段標成 text 而不是可執行的 doctest —— doctest 以外部 crate 的身分編譯，
    /// 而 `lib.rs` 的 `mod services` 是私有的，範例裡的型別根本進不了 scope。
    /// 實際行為由 `tests::test_api_key_masking` 驗證，斷言與這裡一致。
    ///
    /// ```text
    /// let masked = SecurityUtils::mask_api_key("sk-1234567890abcdef");
    /// assert_eq!(masked, "sk-1...cdef");
    /// ```
    pub fn mask_api_key(api_key: &str) -> String {
        if api_key.len() < SecurityConstants::API_KEY_MIN_LENGTH_TO_MASK {
            // 太短的金鑰完全遮蔽
            return "*".repeat(api_key.len());
        }
        
        let prefix_len = SecurityConstants::API_KEY_VISIBLE_PREFIX.min(api_key.len() / 3);
        let suffix_len = SecurityConstants::API_KEY_VISIBLE_SUFFIX.min(api_key.len() / 3);
        
        if prefix_len + suffix_len >= api_key.len() {
            return "*".repeat(api_key.len());
        }
        
        format!(
            "{}...{}",
            &api_key[..prefix_len],
            &api_key[api_key.len() - suffix_len..]
        )
    }
    
    /// 驗證 AI 生成參數的安全性和合法性
    pub fn validate_generation_params(params: &super::r#trait::AIGenerationParams) -> Result<()> {
        // 驗證 temperature
        if params.temperature < SecurityConstants::MIN_TEMPERATURE || 
           params.temperature > SecurityConstants::MAX_TEMPERATURE {
            return Err(anyhow!(
                "temperature 必須在 {} 到 {} 之間，當前值: {}",
                SecurityConstants::MIN_TEMPERATURE,
                SecurityConstants::MAX_TEMPERATURE,
                params.temperature
            ));
        }
        
        // 驗證 max_tokens
        if params.max_tokens < SecurityConstants::MIN_MAX_TOKENS || 
           params.max_tokens > SecurityConstants::MAX_MAX_TOKENS {
            return Err(anyhow!(
                "max_tokens 必須在 {} 到 {} 之間，當前值: {}",
                SecurityConstants::MIN_MAX_TOKENS,
                SecurityConstants::MAX_MAX_TOKENS,
                params.max_tokens
            ));
        }
        
        // 驗證 top_p（如果提供）
        if let Some(top_p) = params.top_p {
            if top_p < SecurityConstants::MIN_TOP_P || top_p > SecurityConstants::MAX_TOP_P {
                return Err(anyhow!(
                    "top_p 必須在 {} 到 {} 之間，當前值: {}",
                    SecurityConstants::MIN_TOP_P,
                    SecurityConstants::MAX_TOP_P,
                    top_p
                ));
            }
        }
        
        // 驗證 presence_penalty（如果提供）
        if let Some(penalty) = params.presence_penalty {
            if penalty < SecurityConstants::MIN_PENALTY || penalty > SecurityConstants::MAX_PENALTY {
                return Err(anyhow!(
                    "presence_penalty 必須在 {} 到 {} 之間，當前值: {}",
                    SecurityConstants::MIN_PENALTY,
                    SecurityConstants::MAX_PENALTY,
                    penalty
                ));
            }
        }
        
        // 驗證 frequency_penalty（如果提供）
        if let Some(penalty) = params.frequency_penalty {
            if penalty < SecurityConstants::MIN_PENALTY || penalty > SecurityConstants::MAX_PENALTY {
                return Err(anyhow!(
                    "frequency_penalty 必須在 {} 到 {} 之間，當前值: {}",
                    SecurityConstants::MIN_PENALTY,
                    SecurityConstants::MAX_PENALTY,
                    penalty
                ));
            }
        }
        
        Ok(())
    }
    
    /// 驗證提示詞內容的安全性
    pub fn validate_prompt_content(prompt: &str, system_prompt: Option<&str>) -> Result<()> {
        // 檢查提示詞長度
        if prompt.is_empty() {
            return Err(anyhow!("提示詞不能為空"));
        }
        
        const MAX_PROMPT_LENGTH: usize = 100_000; // 100K 字符
        if prompt.len() > MAX_PROMPT_LENGTH {
            return Err(anyhow!(
                "提示詞長度超過限制，最大 {} 字符，當前 {} 字符",
                MAX_PROMPT_LENGTH,
                prompt.len()
            ));
        }
        
        // 檢查系統提示詞（如果提供）
        if let Some(sys_prompt) = system_prompt {
            if sys_prompt.len() > MAX_PROMPT_LENGTH {
                return Err(anyhow!(
                    "系統提示詞長度超過限制，最大 {} 字符，當前 {} 字符",
                    MAX_PROMPT_LENGTH,
                    sys_prompt.len()
                ));
            }
        }
        
        Ok(())
    }
    
    /// 清理錯誤訊息中的敏感資訊
    pub fn sanitize_error_message(error_msg: &str, api_key: &str) -> String {
        let mut sanitized = error_msg.to_string();
        
        // 移除完整的 API 金鑰
        sanitized = sanitized.replace(api_key, &Self::mask_api_key(api_key));
        
        // 移除其他可能的敏感模式
        let sensitive_patterns = [
            (r"Bearer [A-Za-z0-9_-]+", "Bearer [MASKED]"),
            (r#"api[_-]?key['"]?\s*[:=]\s*['"]?[A-Za-z0-9_-]+"#, "api_key: [MASKED]"),
            (r"sk-[A-Za-z0-9_-]+", "[API_KEY_MASKED]"),
            (r#"password['"]?\s*[:=]\s*['"]?[^\s'"]+"#, "password: [MASKED]"),
        ];
        
        for (pattern, replacement) in sensitive_patterns {
            if let Ok(regex) = regex::Regex::new(pattern) {
                sanitized = regex.replace_all(&sanitized, replacement).to_string();
            }
        }
        
        sanitized
    }
    
}

#[cfg(test)]
mod tests {
    use super::*;
    
    #[test]
    fn test_api_key_masking() {
        assert_eq!(SecurityUtils::mask_api_key("sk-1234567890abcdef"), "sk-1...cdef");
        assert_eq!(SecurityUtils::mask_api_key("short"), "*****");
        assert_eq!(SecurityUtils::mask_api_key(""), "");
    }
    
    #[test]
    fn test_parameter_validation() {
        use crate::services::ai_providers::r#trait::AIGenerationParams;
        
        // 有效參數
        let valid_params = AIGenerationParams {
            temperature: 0.7,
            max_tokens: 1000,
            top_p: Some(0.9),
            presence_penalty: Some(0.0),
            frequency_penalty: Some(0.0),
            stop: None,
        };
        assert!(SecurityUtils::validate_generation_params(&valid_params).is_ok());
        
        // 無效的 temperature
        let invalid_temp = AIGenerationParams {
            temperature: 3.0, // 超出範圍
            ..valid_params.clone()
        };
        assert!(SecurityUtils::validate_generation_params(&invalid_temp).is_err());
    }
}