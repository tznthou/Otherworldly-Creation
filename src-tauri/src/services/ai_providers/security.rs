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

}

/// 安全工具集合
pub struct SecurityUtils;

impl SecurityUtils {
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
    
}

#[cfg(test)]
mod tests {
    use super::*;
    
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