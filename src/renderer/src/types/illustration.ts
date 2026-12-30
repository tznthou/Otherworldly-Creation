

/** 插畫歷史項目 */
export interface IllustrationHistoryItem {
  id: string;
  project_id?: string;
  character_id?: string;
  original_prompt: string;
  display_name?: string | null; // 使用者取的名稱
  enhanced_prompt?: string;
  model: string;
  width: number;
  height: number;
  seed?: number;
  enhance: boolean;
  style_applied?: string;
  image_url?: string;
  local_file_path?: string;
  image_path?: string; // 檔名或相對路徑
  full_path?: string; // 🔧 新增：後端提供的完整絕對路徑（用於 convertFileSrc）
  file_size_bytes?: number;
  generation_time_ms?: number;
  status: 'completed' | 'failed' | 'pending' | 'processing';
  error_message?: string;
  created_at: string;
  batch_id?: string;
  user_rating?: number;
  is_favorite: boolean;
  provider: string;
  is_free: boolean;
  is_confirmed: boolean;
  
  // Legacy fields for backward compatibility
  scene_description?: string;
  generated_image_url?: string;
  thumbnail_url?: string;
  translated_prompt?: string;
  seed_value?: number;
  quality_score?: number;
  consistency_score?: number;
  cost?: number;
  style_template_id?: string;
  aspect_ratio?: string;
  safety_level?: string;
}