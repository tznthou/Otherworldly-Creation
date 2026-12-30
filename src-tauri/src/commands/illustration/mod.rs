pub mod free_generation;
pub mod gemini_generation;
pub mod image_deletion;
pub mod image_record;
pub mod image_rename;
pub mod temp_image_manager;
pub mod utils;

pub use free_generation::{generate_free_illustration, get_illustration_history};
pub use gemini_generation::generate_gemini_illustration;
pub use image_deletion::{delete_illustrations, get_deleted_illustrations, restore_illustrations};
pub use image_rename::batch_rename_illustrations;
pub use temp_image_manager::{
    add_to_collection_with_data, cleanup_expired_temp_images, confirm_illustrations,
    confirm_temp_image_save, delete_temp_image, generate_free_illustration_to_temp,
};
