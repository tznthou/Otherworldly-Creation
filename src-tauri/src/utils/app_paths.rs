//! 「使用者資料放在哪裡」的唯一判定點。
//!
//! 資料庫、圖片、垃圾桶以前各有一套環境判斷，條件互相矛盾：
//! 資料庫看路徑有沒有 `/Applications/`，圖片看 `NODE_ENV`，垃圾桶看 `TAURI_DEV`。
//! 同一次執行可能資料庫走正式、圖片走開發，圖就全部破掉。

use std::error::Error;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// 只在 debug build 生效。讓實機驗證與手動測試指向暫存目錄，不碰真正的作品。
#[cfg(not(test))]
const DATA_DIR_ENV: &str = "GENESIS_DATA_DIR";

#[derive(Debug, Clone, PartialEq)]
pub enum DataRoot {
    /// 測試或 GENESIS_DATA_DIR 指定的隔離目錄
    Isolated(PathBuf),
    /// 從原始碼樹執行，資料放在 src-tauri 底下
    DevTree(PathBuf),
    /// 安裝版，資料放在系統的使用者資料目錄
    UserData,
}

fn enclosing_src_tauri(exe: &Path) -> Option<PathBuf> {
    exe.ancestors()
        .map(|p| p.join("src-tauri"))
        .find(|p| p.join("Cargo.toml").is_file())
}

/// 判定只看「執行檔在不在原始碼樹裡」。
///
/// 不看環境變數也不看工作目錄：使用者的電腦可能殘留 `NODE_ENV`，
/// 也可能從任何資料夾啟動 app，兩者都不代表這是開發版。
fn classify(exe: Option<&Path>, isolated: Option<PathBuf>, is_debug: bool) -> DataRoot {
    if is_debug {
        if let Some(dir) = isolated.filter(|d| d.is_absolute()) {
            return DataRoot::Isolated(dir);
        }
    }

    match exe.and_then(enclosing_src_tauri) {
        Some(dir) => DataRoot::DevTree(dir),
        // debug 執行檔可能被 CARGO_TARGET_DIR 放到別處，那仍然是開發版，不能去碰正式資料
        None if is_debug => DataRoot::DevTree(PathBuf::from(env!("CARGO_MANIFEST_DIR"))),
        None => DataRoot::UserData,
    }
}

pub fn data_root() -> &'static DataRoot {
    static ROOT: OnceLock<DataRoot> = OnceLock::new();
    ROOT.get_or_init(|| {
        #[cfg(test)]
        let isolated = {
            let dir = std::env::temp_dir().join(format!("genesis-chronicle-test-{}", std::process::id()));
            // 行程編號會重複，先清掉以前同編號的測試留下的資料
            let _ = std::fs::remove_dir_all(&dir);
            Some(dir)
        };
        #[cfg(not(test))]
        let isolated = std::env::var_os(DATA_DIR_ENV).map(PathBuf::from);

        let root = classify(
            std::env::current_exe().ok().as_deref(),
            isolated,
            cfg!(debug_assertions),
        );
        log::info!("[AppPaths] 資料位置: {:?}", root);
        root
    })
}

fn user_data_dir() -> Result<PathBuf, Box<dyn Error>> {
    // 找不到就回報錯誤。退到系統暫存目錄的話，使用者會以為有存檔，重開機後作品就沒了。
    Ok(dirs::data_dir()
        .ok_or("無法取得系統的使用者資料目錄，請確認帳號的家目錄可以使用")?
        .join("genesis-chronicle"))
}

/// Windows 的圖片從一開始就放在 Local 而不是 Roaming，改掉會讓既有使用者的圖消失
fn user_images_dir() -> Result<PathBuf, Box<dyn Error>> {
    #[cfg(target_os = "windows")]
    let base = dirs::data_local_dir()
        .ok_or("無法取得 Windows 使用者資料目錄")?
        .join("genesis-chronicle");
    #[cfg(not(target_os = "windows"))]
    let base = user_data_dir()?;

    Ok(base.join("generated-images"))
}

fn ensure_dir(dir: PathBuf) -> Result<PathBuf, Box<dyn Error>> {
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("無法建立目錄 {}: {}", dir.display(), e))?;
    Ok(dir)
}

pub fn database_path() -> Result<PathBuf, Box<dyn Error>> {
    match data_root() {
        DataRoot::Isolated(dir) => Ok(ensure_dir(dir.clone())?.join("genesis-chronicle.db")),
        DataRoot::DevTree(dir) => Ok(dir.join("genesis-chronicle-dev.db")),
        DataRoot::UserData => Ok(ensure_dir(user_data_dir()?)?.join("genesis-chronicle.db")),
    }
}

fn images_location() -> Result<PathBuf, Box<dyn Error>> {
    Ok(match data_root() {
        DataRoot::Isolated(dir) | DataRoot::DevTree(dir) => dir.join("generated-images"),
        DataRoot::UserData => user_images_dir()?,
    })
}

fn trash_location() -> Result<PathBuf, Box<dyn Error>> {
    Ok(match data_root() {
        DataRoot::Isolated(dir) | DataRoot::DevTree(dir) => dir.join("deleted-images"),
        DataRoot::UserData => user_data_dir()?.join("deleted-images"),
    })
}

pub fn images_dir() -> Result<PathBuf, Box<dyn Error>> {
    ensure_dir(images_location()?)
}

pub fn trash_dir() -> Result<PathBuf, Box<dyn Error>> {
    ensure_dir(trash_location()?)
}

/// 畫面可以讀圖的資料夾。這裡只算位置，資料夾現在能不能用都一樣
pub fn picture_folders() -> [Result<PathBuf, Box<dyn Error>>; 2] {
    [images_location(), trash_location()]
}

/// PDF、EPUB 的輸出位置
pub fn downloads_dir() -> Result<PathBuf, Box<dyn Error>> {
    if let DataRoot::Isolated(dir) = data_root() {
        return ensure_dir(dir.join("downloads"));
    }
    dirs::download_dir().ok_or_else(|| "無法取得下載資料夾".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_source_tree() -> (tempfile::TempDir, PathBuf) {
        let root = tempfile::tempdir().unwrap();
        let src_tauri = root.path().join("src-tauri");
        std::fs::create_dir_all(src_tauri.join("target/release")).unwrap();
        std::fs::write(src_tauri.join("Cargo.toml"), "").unwrap();
        (root, src_tauri)
    }

    #[test]
    fn binary_inside_source_tree_uses_dev_data() {
        let (_root, src_tauri) = fake_source_tree();
        let exe = src_tauri.join("target/release/genesis-chronicle");
        assert_eq!(classify(Some(&exe), None, false), DataRoot::DevTree(src_tauri));
    }

    /// 從 DMG、下載資料夾或 macOS 隔離區啟動的安裝版，以前會被當成開發版而直接啟動失敗；
    /// Windows 使用者名稱含 dev 時，圖片路徑也會判錯。
    #[test]
    fn installed_binary_uses_user_data_wherever_it_sits() {
        for exe in [
            "/Applications/genesis-chronicle.app/Contents/MacOS/genesis-chronicle",
            "/Volumes/genesis-chronicle/genesis-chronicle.app/Contents/MacOS/genesis-chronicle",
            "/private/var/folders/x/AppTranslocation/y/d/genesis-chronicle.app/Contents/MacOS/g",
            "/Users/devin/Downloads/debug/genesis-chronicle",
        ] {
            assert_eq!(classify(Some(Path::new(exe)), None, false), DataRoot::UserData, "{}", exe);
        }
    }

    /// 正式版必須忽略這個變數，否則改一個環境變數就能讓 app 讀寫任意位置
    #[test]
    fn release_build_ignores_isolation_override() {
        let isolated = std::env::temp_dir().join("elsewhere");
        let exe = std::env::temp_dir().join("installed/genesis-chronicle");
        assert_eq!(classify(Some(&exe), Some(isolated.clone()), false), DataRoot::UserData);
        assert_eq!(
            classify(Some(&exe), Some(isolated.clone()), true),
            DataRoot::Isolated(isolated)
        );
    }

    /// 位置一改，更新後的 app 就找不到使用者原本的作品和圖
    #[test]
    fn installed_app_keeps_looking_where_existing_works_are() {
        assert_eq!(user_data_dir().unwrap(), dirs::data_dir().unwrap().join("genesis-chronicle"));

        let images = user_images_dir().unwrap();
        #[cfg(target_os = "windows")]
        let base = dirs::data_local_dir().unwrap();
        #[cfg(not(target_os = "windows"))]
        let base = dirs::data_dir().unwrap();
        assert_eq!(images, base.join("genesis-chronicle").join("generated-images"));
    }

    #[test]
    fn debug_binary_outside_source_tree_still_uses_dev_data() {
        let exe = std::env::temp_dir().join("shared-target/debug/genesis-chronicle");
        assert_eq!(
            classify(Some(&exe), None, true),
            DataRoot::DevTree(PathBuf::from(env!("CARGO_MANIFEST_DIR")))
        );
    }

    #[test]
    fn relative_override_is_rejected() {
        let (_root, src_tauri) = fake_source_tree();
        let exe = src_tauri.join("target/debug/genesis-chronicle");
        assert_eq!(
            classify(Some(&exe), Some(PathBuf::from("relative")), true),
            DataRoot::DevTree(src_tauri)
        );
    }

    /// 啟動時只允許畫面讀這兩個資料夾。和真正放圖的位置不一樣的話，整個圖庫都是破圖
    #[test]
    fn the_page_may_read_exactly_where_pictures_are_kept() {
        let folders = picture_folders().map(|folder| folder.unwrap());
        assert_eq!(folders, [images_dir().unwrap(), trash_dir().unwrap()]);
    }

    /// 這條守的是「測試不碰真正的作品」。資料庫、圖片、垃圾桶都要落在暫存目錄。
    #[test]
    fn tests_never_touch_real_data() {
        let tmp = std::env::temp_dir();
        for path in [
            database_path().unwrap(),
            images_dir().unwrap(),
            trash_dir().unwrap(),
            downloads_dir().unwrap(),
        ] {
            assert!(path.starts_with(&tmp), "測試指向了暫存目錄以外: {:?}", path);
        }
    }
}
