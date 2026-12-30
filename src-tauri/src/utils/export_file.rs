//! 使用者拿得到的輸出檔：檔名安全，而且不蓋掉原本的檔案。

use std::fs::{File, OpenOptions};
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};

/// 單一檔名在多數檔案系統的上限是 255 位元組，留給編號與副檔名 15 個
const MAX_TITLE_BYTES: usize = 240;

/// 書名或圖片名稱變成檔名。拿掉系統不收的字元，太長就依字元邊界截斷。
pub fn file_stem(title: &str) -> String {
    let mut stem = String::new();
    for character in title.trim().trim_start_matches('.').chars() {
        let character = match character {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            c => c,
        };
        if stem.len() + character.len_utf8() > MAX_TITLE_BYTES {
            break;
        }
        stem.push(character);
    }
    // Windows 不收結尾的句點與空白
    match stem.trim_end_matches(['.', ' ']) {
        "" => "untitled".to_string(),
        stem => stem.to_string(),
    }
}

/// 建立一個還不存在的檔案。撞名就在檔名後面加編號，不覆蓋使用者原本的檔案。
pub fn create_new_file(path: &Path) -> Result<(PathBuf, File), String> {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let extension = path.extension().unwrap_or_default().to_string_lossy();
    for number in 1..=999 {
        let candidate = match number {
            1 => path.to_path_buf(),
            n => path.with_file_name(format!("{} ({}).{}", stem, n, extension)),
        };
        match OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(file) => return Ok((candidate, file)),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("無法寫入 {}: {}", candidate.display(), e)),
        }
    }
    Err("同名的檔案太多了，請換一個資料夾".to_string())
}

/// 寫到一半失敗會把半成品刪掉
pub fn write_new_file(path: &Path, content: &mut impl Read) -> Result<PathBuf, String> {
    let (saved, mut file) = create_new_file(path)?;
    if let Err(e) = std::io::copy(content, &mut file) {
        let _ = std::fs::remove_file(&saved);
        return Err(format!("無法寫入 {}: {}", saved.display(), e));
    }
    Ok(saved)
}

pub fn save_to_downloads(title: &str, extension: &str, content: &mut impl Read) -> Result<PathBuf, String> {
    let downloads = super::app_paths::downloads_dir().map_err(|e| e.to_string())?;
    write_new_file(&downloads.join(format!("{}.{}", file_stem(title), extension)), content)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_become_names_every_system_accepts() {
        assert_eq!(file_stem("城/堡: \"序\"?"), "城_堡_ _序__");
        assert_eq!(file_stem("第一行\n第二行"), "第一行_第二行");
        assert_eq!(file_stem("..."), "untitled");
        assert_eq!(file_stem("  "), "untitled");
        assert_eq!(file_stem("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(file_stem("完. "), "完");
        let long = file_stem(&"很".repeat(300));
        assert_eq!(long, "很".repeat(80));
    }

    #[test]
    fn a_second_book_with_the_same_title_gets_a_number() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("書.v2.pdf");
        let first = write_new_file(&path, &mut &b"one"[..]).unwrap();
        let second = write_new_file(&path, &mut &b"two"[..]).unwrap();
        assert_eq!(first, path);
        assert_eq!(second, dir.path().join("書.v2 (2).pdf"));
        assert_eq!(std::fs::read(first).unwrap(), b"one");
        assert_eq!(std::fs::read(second).unwrap(), b"two");
    }

    #[test]
    fn downloads_land_where_the_app_says_they_do() {
        let saved = save_to_downloads("第一本/序", "pdf", &mut &b"book"[..]).unwrap();
        assert!(saved.starts_with(std::env::temp_dir()), "測試不能寫進真的下載資料夾");
        assert_eq!(saved.file_name().unwrap(), "第一本_序.pdf");
        assert_eq!(std::fs::read(&saved).unwrap(), b"book");
        std::fs::remove_file(saved).unwrap();
    }

    #[test]
    fn a_folder_that_cannot_be_written_is_reported_as_such() {
        let dir = tempfile::tempdir().unwrap();
        let error = create_new_file(&dir.path().join("missing/a.png")).unwrap_err();
        assert!(error.contains("無法寫入"), "{}", error);
    }

    #[test]
    fn a_half_written_file_is_removed() {
        struct Broken;
        impl Read for Broken {
            fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
                Err(std::io::Error::other("disk"))
            }
        }
        let dir = tempfile::tempdir().unwrap();
        assert!(write_new_file(&dir.path().join("a.pdf"), &mut Broken).is_err());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }
}
