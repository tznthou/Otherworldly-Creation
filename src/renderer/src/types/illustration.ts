export type ImageProvider = 'pollinations' | 'gemini' | 'openrouter';

/** 圖庫裡的一張圖 */
export interface IllustrationHistoryItem {
  id: string;
  project_id?: string | null;
  character_id?: string | null;
  /** 使用者寫的描述 */
  original_prompt: string;
  /** 實際送給服務的內容 */
  enhanced_prompt?: string;
  display_name?: string | null;
  provider: string;
  model: string;
  /** 舊紀錄可能沒有尺寸，這時是 0 */
  width: number;
  height: number;
  seed?: number | null;
  /** 檔名 */
  image_path?: string | null;
  full_path?: string | null;
  file_size_bytes?: number | null;
  generation_time_ms?: number | null;
  /** draft 是還沒採用的草稿，匯出電子書時不會放進去 */
  status: 'draft' | 'completed' | 'failed' | 'pending' | 'processing';
  error_message?: string | null;
  created_at: string;
  user_rating?: number | null;
}

export interface ImageModel {
  id: string;
  name: string;
}

export interface DrawRequest {
  provider: ImageProvider;
  model: string | null;
  description: string;
  prompt: string;
  projectId: string;
  characterId: string | null;
}

export type DrawOutcome =
  | { status: 'drawn'; illustration: IllustrationHistoryItem }
  | { status: 'wait'; seconds: number; reason: string };

export type ExportImageFormat = 'original' | 'png' | 'jpg' | 'webp';

export interface ExportReport {
  saved: string[];
  failed: Array<{ name: string; reason: string }>;
}

export interface RenameRequest {
  id: string;
  new_name: string;
}

export interface BatchRenameResponse {
  results: Array<{ id: string; old_name: string; new_name: string; success: boolean; error?: string }>;
  success_count: number;
  failure_count: number;
}
