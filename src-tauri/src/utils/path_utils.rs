use std::error::Error;
use std::path::{Path, PathBuf};

use crate::utils::app_paths;

/// 圖片檔案的路徑工具
///
/// 資料庫只存檔名，實際位置由 `app_paths` 依執行環境決定。
/// 前端傳進來的任何路徑都只取最後一段檔名，再接到圖片目錄底下，
/// 所以 `../` 或絕對路徑都指不到圖片目錄以外的檔案。

const IMAGE_EXTENSIONS: &[&str] = &["jpg", "jpeg", "png", "webp"];

pub fn get_images_base_dir() -> Result<PathBuf, Box<dyn Error>> {
    app_paths::images_dir()
}

/// 確認前的圖片與正式圖片分開放，清理過期暫存檔時才不會掃到正式圖片
pub fn get_temp_images_dir() -> Result<PathBuf, Box<dyn Error>> {
    let temp_path = get_images_base_dir()?.join("temp");
    std::fs::create_dir_all(&temp_path)?;
    Ok(temp_path)
}

pub fn get_final_images_dir() -> Result<PathBuf, Box<dyn Error>> {
    get_images_base_dir()
}

pub fn has_image_extension(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| IMAGE_EXTENSIONS.contains(&e.to_lowercase().as_str()))
}

/// 從任意路徑字串取出檔名。兩種分隔符都認，因為資料可能在 Windows 寫入、在 macOS 讀取。
pub fn file_name_only(path: &str) -> Result<&str, Box<dyn Error>> {
    let name = path.rsplit(['/', '\\']).next().unwrap_or("");
    if name.trim().is_empty() || name == "." || name == ".." || name.contains('\0') {
        return Err(format!("無效的圖片檔名: {:?}", path).into());
    }
    // Windows 的 `C:evil.jpg` 會被 join 解讀成另一個磁碟機
    if name.contains(':') {
        return Err(format!("無效的圖片檔名: {:?}", path).into());
    }
    Ok(name)
}

/// 把檔名接到指定目錄，並確認它沒有經由符號連結跑到目錄外
pub fn image_path_in(dir: &Path, path: &str) -> Result<PathBuf, Box<dyn Error>> {
    let full = dir.join(file_name_only(path)?);
    if let Ok(real) = full.canonicalize() {
        if !real.starts_with(dir.canonicalize()?) {
            return Err(format!("圖片不在允許的目錄內: {:?}", path).into());
        }
    }
    Ok(full)
}

fn image_file_name(image_id: &str) -> Result<String, Box<dyn Error>> {
    let name = file_name_only(image_id)?;
    Ok(if has_image_extension(name) {
        name.to_string()
    } else {
        format!("{}.jpg", name)
    })
}

pub fn from_relative_path(filename: &str) -> Result<PathBuf, Box<dyn Error>> {
    image_path_in(&get_images_base_dir()?, filename)
}

pub fn get_temp_image_path(image_id: &str) -> Result<PathBuf, Box<dyn Error>> {
    image_path_in(&get_temp_images_dir()?, &image_file_name(image_id)?)
}

pub fn get_final_image_path(image_id: &str) -> Result<PathBuf, Box<dyn Error>> {
    image_path_in(&get_final_images_dir()?, &image_file_name(image_id)?)
}

/// 找出圖片實際所在位置，正式目錄優先，其次是尚未確認的暫存目錄
pub fn find_image(image: &str) -> Result<PathBuf, Box<dyn Error>> {
    let final_path = get_final_image_path(image)?;
    if final_path.is_file() {
        return Ok(final_path);
    }
    let temp_path = get_temp_image_path(image)?;
    if temp_path.is_file() {
        return Ok(temp_path);
    }
    Err(format!("圖片文件不存在: {}", final_path.display()).into())
}

/// 搬移檔案，任何一步失敗都保證來源還在
///
/// 目標已存在時拒絕，不覆蓋。跨磁碟時 rename 會失敗，改成複製後核對大小，
/// 確認寫完整了才刪來源。
pub fn move_file_safe(from: &Path, to: &Path) -> Result<(), Box<dyn Error>> {
    if !from.is_file() {
        return Err(format!("來源檔案不存在: {}", from.display()).into());
    }
    if to.exists() {
        return Err(format!("目標位置已有同名檔案: {}", to.display()).into());
    }
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }

    if std::fs::rename(from, to).is_ok() {
        return Ok(());
    }

    let expected = std::fs::metadata(from)?.len();
    let copied = std::fs::copy(from, to);
    if !matches!(copied, Ok(n) if n == expected) {
        let _ = std::fs::remove_file(to);
        return Err(match copied {
            Err(e) => format!("搬移檔案失敗: {}", e),
            Ok(n) => format!("搬移檔案不完整: 應為 {} bytes，只寫入 {}", expected, n),
        }
        .into());
    }
    // 來源刪不掉（例如 Windows 上被別的程式開著）就不算搬成，留下複本會擋住下一次
    std::fs::remove_file(from).map_err(|e| {
        let _ = std::fs::remove_file(to);
        format!("搬移檔案失敗，來源刪不掉: {}", e).into()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn temp_dir_is_separate_from_final_dir() {
        let temp = get_temp_images_dir().unwrap();
        let final_dir = get_final_images_dir().unwrap();
        assert_eq!(temp, final_dir.join("temp"));
    }

    #[test]
    fn paths_from_frontend_cannot_escape_image_dir() {
        let base = get_final_images_dir().unwrap();
        for evil in [
            "../../../../etc/secret.jpg",
            "/Users/someone/Pictures/private.jpg",
            "..\\..\\private.jpg",
            "C:\\Users\\someone\\private.jpg",
        ] {
            let resolved = get_final_image_path(evil).unwrap();
            assert_eq!(resolved.parent().unwrap(), base, "跳出了圖片目錄: {}", evil);
        }
    }

    #[test]
    fn meaningless_names_are_rejected() {
        for bad in ["", "   ", "..", "foo/..", "foo/", "C:evil.jpg", "a\0b.jpg"] {
            assert!(file_name_only(bad).is_err(), "應拒絕: {:?}", bad);
        }
    }

    #[cfg(unix)]
    #[test]
    fn symlink_out_of_image_dir_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let secret = outside.path().join("secret.jpg");
        std::fs::write(&secret, b"private").unwrap();
        std::os::unix::fs::symlink(&secret, dir.path().join("link.jpg")).unwrap();

        assert!(image_path_in(dir.path(), "link.jpg").is_err());
    }

    #[test]
    fn extension_is_only_added_when_missing() {
        assert_eq!(image_file_name("abc").unwrap(), "abc.jpg");
        assert_eq!(image_file_name("abc.jpg").unwrap(), "abc.jpg");
        assert_eq!(image_file_name("abc.PNG").unwrap(), "abc.PNG");
    }

    #[test]
    fn move_puts_content_at_destination_and_removes_source() {
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("a.jpg");
        let to = dir.path().join("sub/b.jpg");
        std::fs::write(&from, b"image").unwrap();

        move_file_safe(&from, &to).unwrap();

        assert_eq!(std::fs::read(&to).unwrap(), b"image");
        assert!(!from.exists());
    }

    #[test]
    fn move_never_overwrites_an_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("a.jpg");
        let to = dir.path().join("b.jpg");
        std::fs::write(&from, b"new").unwrap();
        std::fs::write(&to, b"precious").unwrap();

        assert!(move_file_safe(&from, &to).is_err());
        assert_eq!(std::fs::read(&to).unwrap(), b"precious");
        assert_eq!(std::fs::read(&from).unwrap(), b"new", "失敗時來源必須還在");
    }

    /// 目的地寫不進去時，改名和複製都會失敗。這時刪掉來源，圖就真的沒了
    #[cfg(unix)]
    #[test]
    fn source_survives_when_the_destination_cannot_be_written() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("a.jpg");
        let locked = dir.path().join("locked");
        std::fs::write(&from, b"image").unwrap();
        std::fs::create_dir(&locked).unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o555)).unwrap();

        let moved = move_file_safe(&from, &locked.join("b.jpg"));
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();

        assert!(moved.is_err());
        assert_eq!(std::fs::read(&from).unwrap(), b"image");
        assert!(!locked.join("b.jpg").exists());
    }

    /// 來源刪不掉就不算搬成。留下複本的話，下次會說「已有同名檔案」，永遠搬不了
    #[cfg(unix)]
    #[test]
    fn a_source_that_cannot_be_removed_leaves_no_copy_behind() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let (locked, to) = (dir.path().join("locked"), dir.path().join("b.jpg"));
        let from = locked.join("a.jpg");
        std::fs::create_dir(&locked).unwrap();
        std::fs::write(&from, b"image").unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o555)).unwrap();

        let moved = move_file_safe(&from, &to);
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();

        assert!(moved.is_err());
        assert!(!to.exists());
        move_file_safe(&from, &to).unwrap();
        assert_eq!(std::fs::read(&to).unwrap(), b"image");
    }

    #[test]
    fn moving_a_missing_file_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let to = dir.path().join("b.jpg");
        assert!(move_file_safe(&dir.path().join("nope.jpg"), &to).is_err());
        assert!(!to.exists());
    }
}
