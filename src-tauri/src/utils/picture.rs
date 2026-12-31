//! 判斷一段內容是不是真的圖片，以及圖片格式轉換。

use std::io::Cursor;

use image::codecs::{jpeg::JpegEncoder, webp::WebPEncoder};
use image::{DynamicImage, ImageFormat, ImageReader, Limits};

/// 邊長上限。產圖服務最大也只到 8K，再大多半是惡意檔案
const MAX_SIDE: u32 = 16_384;

pub struct Picture {
    format: ImageFormat,
    pixels: DynamicImage,
}

impl Picture {
    /// 整張解開才算數。只看開頭幾個字會把下載到一半的檔案當成好的
    pub fn read(bytes: &[u8]) -> Result<Self, String> {
        let mut reader = ImageReader::new(Cursor::new(bytes))
            .with_guessed_format()
            .map_err(|_| "內容不是圖片".to_string())?;
        let format = reader
            .format()
            .filter(|format| extension_of(*format).is_some())
            .ok_or("內容不是 JPG、PNG 或 WebP 圖片")?;
        let mut limits = Limits::default();
        limits.max_image_width = Some(MAX_SIDE);
        limits.max_image_height = Some(MAX_SIDE);
        reader.limits(limits);
        let pixels = reader.decode().map_err(|e| format!("圖片不完整或已經損壞: {}", e))?;
        Ok(Self { format, pixels })
    }

    pub fn extension(&self) -> &'static str {
        extension_of(self.format).unwrap_or("jpg")
    }

    pub fn width(&self) -> u32 {
        self.pixels.width()
    }

    pub fn height(&self) -> u32 {
        self.pixels.height()
    }

    /// 轉成另一種格式。JPG 沒有透明，透明的地方鋪成白色，否則會變成黑色
    pub fn convert(&self, extension: &str, quality: u8) -> Result<Vec<u8>, String> {
        let mut output = Vec::new();
        match extension {
            "png" => self.pixels.write_to(&mut Cursor::new(&mut output), ImageFormat::Png),
            "webp" => self.pixels.to_rgba8().write_with_encoder(WebPEncoder::new_lossless(&mut output)),
            "jpg" => {
                let mut flat = self.pixels.to_rgba8();
                for pixel in flat.pixels_mut() {
                    let alpha = u32::from(pixel[3]);
                    for channel in 0..3 {
                        let blended = (u32::from(pixel[channel]) * alpha + 255 * (255 - alpha)) / 255;
                        pixel[channel] = blended as u8;
                    }
                }
                DynamicImage::ImageRgba8(flat)
                    .to_rgb8()
                    .write_with_encoder(JpegEncoder::new_with_quality(&mut output, quality.clamp(1, 100)))
            }
            other => return Err(format!("不支援的圖片格式: {:?}", other)),
        }
        .map_err(|e| format!("轉換圖片格式失敗: {}", e))?;
        Ok(output)
    }
}

fn extension_of(format: ImageFormat) -> Option<&'static str> {
    match format {
        ImageFormat::Jpeg => Some("jpg"),
        ImageFormat::Png => Some("png"),
        ImageFormat::WebP => Some("webp"),
        _ => None,
    }
}

#[cfg(test)]
pub mod test_pictures {
    use super::*;
    use image::{Rgba, RgbaImage};

    pub fn sample(extension: &str, width: u32, height: u32) -> Vec<u8> {
        let pixels = RgbaImage::from_fn(width, height, |x, _| Rgba([(x * 7) as u8, 80, 160, 255]));
        Picture { format: ImageFormat::Png, pixels: DynamicImage::ImageRgba8(pixels) }.convert(extension, 90).unwrap()
    }

    pub fn transparent(width: u32, height: u32) -> Vec<u8> {
        let pixels = RgbaImage::from_pixel(width, height, Rgba([200, 0, 0, 0]));
        Picture { format: ImageFormat::Png, pixels: DynamicImage::ImageRgba8(pixels) }.convert("png", 90).unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::test_pictures::*;
    use super::*;
    use image::{Rgba, RgbaImage};

    #[test]
    fn every_supported_format_is_recognised_by_content() {
        for extension in ["png", "jpg", "webp"] {
            let picture = Picture::read(&sample(extension, 30, 20)).unwrap();
            assert_eq!(picture.extension(), extension);
            assert_eq!((picture.width(), picture.height()), (30, 20));
        }
    }

    #[test]
    fn things_that_are_not_whole_pictures_are_refused() {
        let whole = sample("png", 64, 64);
        for bad in [
            &b""[..],
            b"<html>error</html>",
            b"<svg xmlns='http://www.w3.org/2000/svg'/>",
            b"GIF89a\x01\x00\x01\x00\x00\x00\x00;",
            &whole[..whole.len() / 2],
            &whole[..8],
        ] {
            assert!(Picture::read(bad).is_err(), "{:?}", String::from_utf8_lossy(&bad[..bad.len().min(20)]));
        }
    }

    #[test]
    fn a_picture_claiming_an_absurd_size_is_refused_before_using_memory() {
        let mut bomb = sample("png", 8, 8);
        bomb[16..20].copy_from_slice(&100_000u32.to_be_bytes());
        bomb[20..24].copy_from_slice(&100_000u32.to_be_bytes());
        assert!(Picture::read(&bomb).is_err());
    }

    #[test]
    fn converting_keeps_the_size_and_really_changes_the_format() {
        let picture = Picture::read(&sample("png", 40, 25)).unwrap();
        for extension in ["png", "jpg", "webp"] {
            let converted = Picture::read(&picture.convert(extension, 80).unwrap()).unwrap();
            assert_eq!(converted.extension(), extension);
            assert_eq!((converted.width(), converted.height()), (40, 25));
        }
        assert!(picture.convert("gif", 80).is_err());
        assert!(picture.convert("jpg", 5).unwrap().len() < picture.convert("jpg", 100).unwrap().len());
    }

    #[test]
    fn transparent_areas_turn_white_in_jpg() {
        let jpg = Picture::read(&transparent(16, 16)).unwrap().convert("jpg", 95).unwrap();
        let pixel = image::load_from_memory(&jpg).unwrap().to_rgb8().get_pixel(8, 8).0;
        assert!(pixel.iter().all(|channel| *channel > 250), "{:?}", pixel);
    }

    #[test]
    fn half_transparent_colours_are_mixed_with_white_in_jpg() {
        let pixels = RgbaImage::from_pixel(16, 16, Rgba([200, 0, 100, 100]));
        let picture = Picture { format: ImageFormat::Png, pixels: DynamicImage::ImageRgba8(pixels) };
        let jpg = picture.convert("jpg", 100).unwrap();
        let mixed = image::load_from_memory(&jpg).unwrap().to_rgb8().get_pixel(8, 8).0;
        for (channel, expected) in mixed.iter().zip([233i32, 155, 194]) {
            assert!((i32::from(*channel) - expected).abs() <= 3, "{:?}", mixed);
        }
    }
}
