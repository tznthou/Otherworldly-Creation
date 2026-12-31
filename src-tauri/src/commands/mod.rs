pub mod system;
pub mod project;
pub mod templates;
pub mod chapter;
pub mod character;
pub mod ai;
pub mod ai_providers;
pub mod database;
pub mod recovery;
pub mod ai_history;
pub mod epub;
pub mod pdf_chrome;
pub mod illustration;
pub mod pollinations_auth;

/// 查不到和讀不到是兩回事。讀取失敗說成「不存在」，會讓人以為東西被刪掉了
fn missing_or_unreadable(error: rusqlite::Error, missing: &str) -> String {
    match error {
        rusqlite::Error::QueryReturnedNoRows => missing.to_string(),
        error => error.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unreadable_is_not_reported_as_missing() {
        let malformed = rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CORRUPT),
            Some("database disk image is malformed".to_string()),
        );
        assert_eq!(missing_or_unreadable(malformed, "這本書不存在"), "database disk image is malformed");
        assert_eq!(
            missing_or_unreadable(rusqlite::Error::QueryReturnedNoRows, "這本書不存在"),
            "這本書不存在"
        );
    }
}
