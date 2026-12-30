//! 把選取的插畫存到使用者指定的資料夾。

use std::path::Path;

use rusqlite::Connection;
use serde::Serialize;

use super::image_record::find_image_record;
use crate::database::connection::create_connection;
use crate::utils::app_paths;
use crate::utils::export_file::{file_stem, write_new_file};
use crate::utils::path_utils::image_path_in;
use crate::utils::picture::Picture;

const FORMATS: [&str; 4] = ["original", "png", "jpg", "webp"];

#[derive(Debug, Serialize, PartialEq)]
pub struct FailedExport {
    name: String,
    reason: String,
}

#[derive(Debug, Serialize)]
pub struct ExportReport {
    saved: Vec<String>,
    failed: Vec<FailedExport>,
}

/// 批次改名會把副檔名也放進名稱，不拿掉會存成 `封面.png.png`
fn without_image_extension(name: &str) -> &str {
    match name.rsplit_once('.') {
        Some((stem, extension))
            if !stem.trim().is_empty()
                && ["jpg", "jpeg", "png", "webp"].contains(&extension.to_ascii_lowercase().as_str()) => stem,
        _ => name,
    }
}

fn export_one(
    conn: &Connection,
    images_dir: &Path,
    folder: &Path,
    image_id: &str,
    format: &str,
    quality: u8,
) -> Result<String, FailedExport> {
    let fail = |name: &str, reason: String| FailedExport { name: name.to_string(), reason };
    let record = find_image_record(conn, image_id).map_err(|e| fail(image_id, e))?;
    let name = record.display_name;
    let save = || -> Result<String, String> {
        let file = record.file.ok_or("這筆紀錄沒有圖片檔案")?;
        let source = image_path_in(images_dir, &file).map_err(|e| e.to_string())?;
        let bytes = std::fs::read(&source).map_err(|_| "圖片檔案已經不存在".to_string())?;
        let picture = Picture::read(&bytes)?;
        let (extension, content) = match format {
            // 內容不動。舊版不論什麼格式都存成 .jpg，匯出時改用正確的副檔名
            "original" => (picture.extension(), bytes),
            other => (other, picture.convert(other, quality)?),
        };
        let target = folder.join(format!("{}.{}", file_stem(without_image_extension(&name)), extension));
        write_new_file(&target, &mut content.as_slice()).map(|saved| saved.to_string_lossy().into_owned())
    };
    save().map_err(|reason| fail(&name, reason))
}

fn export_all(
    conn: &Connection,
    images_dir: &Path,
    folder: &Path,
    image_ids: &[String],
    format: &str,
    quality: u8,
) -> Result<ExportReport, String> {
    if !FORMATS.contains(&format) {
        return Err(format!("不支援的圖片格式: {:?}", format));
    }
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("找不到這個資料夾，請重新選擇".to_string());
    }
    let mut report = ExportReport { saved: Vec::new(), failed: Vec::new() };
    for image_id in image_ids {
        match export_one(conn, images_dir, folder, image_id, format, quality) {
            Ok(path) => report.saved.push(path),
            Err(failed) => report.failed.push(failed),
        }
    }
    Ok(report)
}

#[tauri::command]
#[allow(non_snake_case)]
pub async fn export_illustrations(
    imageIds: Vec<String>,
    folder: String,
    format: String,
    quality: u8,
) -> Result<ExportReport, String> {
    let conn = create_connection().map_err(|e| format!("資料庫連接失敗: {}", e))?;
    let images_dir = app_paths::images_dir().map_err(|e| e.to_string())?;
    export_all(&conn, &images_dir, Path::new(&folder), &imageIds, &format, quality)
}

#[cfg(test)]
mod tests {
    use super::super::image_record::{test_support::*, ImageTable};
    use super::*;
    use crate::utils::picture::test_pictures::sample;

    struct Fixture {
        conn: Connection,
        root: tempfile::TempDir,
    }

    impl Fixture {
        fn new() -> Self {
            let root = tempfile::tempdir().unwrap();
            for folder in ["images", "out"] {
                std::fs::create_dir(root.path().join(folder)).unwrap();
            }
            Self { conn: test_db(), root }
        }
        fn add(&self, id: &str, name: &str, content: &[u8]) {
            let file = format!("{id}.jpg");
            std::fs::write(self.root.path().join("images").join(&file), content).unwrap();
            insert_image(&self.conn, ImageTable::Illustration, id, "p1", Some(&file));
            self.conn
                .execute("UPDATE illustration_generations SET display_name = ?1 WHERE id = ?2", [name, id])
                .unwrap();
        }
        fn export(&self, ids: &[&str], format: &str) -> Result<ExportReport, String> {
            let ids: Vec<_> = ids.iter().map(|id| id.to_string()).collect();
            let root = self.root.path();
            export_all(&self.conn, &root.join("images"), &root.join("out"), &ids, format, 85)
        }
        fn exported(&self) -> Vec<String> {
            let mut names: Vec<_> = std::fs::read_dir(self.root.path().join("out"))
                .unwrap()
                .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }
    }

    #[test]
    fn files_are_named_after_the_picture_and_never_overwritten() {
        let f = Fixture::new();
        f.add("a", "第一章/封面", &sample("jpg", 8, 8));
        f.add("b", "第一章/封面", &sample("jpg", 9, 9));
        assert_eq!(f.export(&["a", "b"], "original").unwrap().saved.len(), 2);
        f.export(&["a"], "original").unwrap();
        assert_eq!(f.exported(), ["第一章_封面 (2).jpg", "第一章_封面 (3).jpg", "第一章_封面.jpg"]);
        let first = std::fs::read(f.root.path().join("out/第一章_封面.jpg")).unwrap();
        assert_eq!(first, sample("jpg", 8, 8), "原檔匯出要一個位元都不差");
    }

    #[test]
    fn an_extension_in_the_name_is_not_repeated() {
        let f = Fixture::new();
        f.add("a", "ch-01-cover.JPG", &sample("png", 8, 8));
        f.add("b", "第 1.5 章", &sample("png", 8, 8));
        f.add("c", ".png", &sample("png", 8, 8));
        assert_eq!(f.export(&["a", "b", "c"], "original").unwrap().saved.len(), 3);
        assert_eq!(f.exported(), ["ch-01-cover.png", "png.png", "第 1.5 章.png"]);
    }

    #[test]
    fn the_file_really_is_the_format_it_says() {
        let f = Fixture::new();
        f.add("a", "城", &sample("png", 12, 6));
        for format in ["original", "png", "jpg", "webp"] {
            let saved = f.export(&["a"], format).unwrap().saved.remove(0);
            let extension = if format == "original" { "png" } else { format };
            assert!(saved.ends_with(&format!(".{extension}")), "{saved}");
            let picture = Picture::read(&std::fs::read(&saved).unwrap()).unwrap();
            assert_eq!((picture.extension(), picture.width()), (extension, 12));
        }
    }

    #[test]
    fn one_bad_picture_does_not_stop_the_others_and_is_named() {
        let f = Fixture::new();
        f.add("good", "好圖", &sample("jpg", 8, 8));
        f.add("bad", "壞圖", b"not a picture");
        f.add("lost", "不見的圖", b"x");
        std::fs::remove_file(f.root.path().join("images/lost.jpg")).unwrap();
        let report = f.export(&["bad", "lost", "nope", "good"], "png").unwrap();
        assert_eq!(report.saved.len(), 1);
        let names: Vec<_> = report.failed.iter().map(|failed| failed.name.as_str()).collect();
        assert_eq!(names, ["壞圖", "不見的圖", "nope"]);
        assert!(report.failed[1].reason.contains("不存在"));
        assert_eq!(f.exported(), ["好圖.png"]);
    }

    #[test]
    fn refuses_unknown_formats_and_folders() {
        let f = Fixture::new();
        f.add("a", "城", &sample("jpg", 8, 8));
        assert!(f.export(&["a"], "exe").is_err());
        let ids = ["a".to_string()];
        let images = f.root.path().join("images");
        for folder in ["", "out", "../out", "/no/such/folder"] {
            assert!(export_all(&f.conn, &images, Path::new(folder), &ids, "png", 90).is_err(), "{folder}");
        }
        assert!(f.exported().is_empty());
    }
}
