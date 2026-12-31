// API 模型定義
import { Descendant } from 'slate';

// 專案相關
export interface Project {
  id: string;
  name: string;
  type: 'blank' | 'isekai' | 'school' | 'scifi' | 'fantasy';
  description: string;
  novelLength?: 'short' | 'medium' | 'long'; // 空白專案可能不選擇篇幅
  createdAt: string;
  updatedAt: string;
  cover_image?: string; // 電子書封面圖片路徑
  settings: {
    aiModel?: string;
    aiParams?: {
      temperature: number;
      topP: number;
      maxTokens: number;
    };
  };
}

// 章節相關
export interface Chapter {
  id: string;
  projectId: string;
  title: string;
  content: Descendant[];
  order: number;
  chapterNumber?: number;
  createdAt: string;
  updatedAt: string;
  wordCount?: number;
  metadata?: string; // JSON 字符串格式的元數據
  status?: 'draft' | 'writing' | 'reviewing' | 'completed'; // 章節狀態
}

export type ChapterUpdate = Pick<Chapter, 'id'> &
  Partial<Pick<Chapter, 'title' | 'content' | 'order' | 'chapterNumber' | 'metadata'>>;

// 角色相關
export interface Relationship {
  id?: string;
  targetId: string;
  type: string;
  description: string;
}

// API 創建關係請求的參數類型
export interface CreateRelationshipRequest {
  fromCharacterId: string;
  toCharacterId: string;
  relationshipType: string;
  description: string;
}

export interface Character {
  id: string;
  projectId: string;
  name: string;
  archetype?: string;
  age?: number;
  gender?: string;
  appearance?: string;
  personality?: string;
  background?: string;
  relationships?: Relationship[];
  createdAt: string;
  updatedAt: string;
}

// AI 歷史記錄
export interface AIGenerationHistory {
  id: string;
  projectId: string;
  chapterId: string;
  providerId?: string; // 新增 AI 提供者 ID
  model: string;
  prompt: string;
  generatedText: string;
  parameters?: AIGenerationParams;
  languagePurity?: number;
  tokenCount?: number;
  generationTimeMs?: number;
  selected: boolean;
  position?: number;
  createdAt: string;
}

// AI 相關
export interface AIGenerationParams {
  temperature: number;
  topP: number;
  maxTokens: number;
  repeatPenalty?: number;
  seed?: number;
}

// 設定相關
// 資料庫相關
export interface DatabaseStats {
  projectCount: number;
  chapterCount: number;
  characterCount: number;
  totalSize: number;
  lastBackup?: string;
}

export interface DatabaseHealth {
  isHealthy: boolean;
  issues: Array<{
    type: 'integrity' | 'orphan' | 'corruption' | 'constraint' | 'performance';
    severity: 'low' | 'medium' | 'high' | 'critical';
    table: string;
    description: string;
    suggestion: string;
    autoFixable: boolean;
  }>;
  statistics: {
    totalProjects: number;
    totalChapters: number;
    totalCharacters: number;
    totalTemplates: number;
    databaseSize: number;
    lastVacuum: string | null;
    fragmentationLevel: number;
  };
  timestamp: string;
}

// 系統相關
export interface SaveDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: Array<{
    name: string;
    extensions: string[];
  }>;
}

export interface OpenDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: Array<{
    name: string;
    extensions: string[];
  }>;
  properties?: Array<'openFile' | 'openDirectory' | 'multiSelections'>;
}

export interface DialogResult {
  filePath?: string;
  filePaths?: string[];
  canceled: boolean;
}

// 更新相關
export interface UpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  version: string;
  releaseDate: string;
  releaseNotes: string;
  downloadUrl?: string;
  isAvailable: boolean;
  error?: string;
}

// AI 歷史查詢參數
export interface AIHistoryQueryParams {
  projectId?: string;
  chapterId?: string;
  model?: string;
  limit?: number;
  offset?: number;
  orderBy?: 'createdAt' | 'tokenCount' | 'generationTimeMs';
  orderDirection?: 'asc' | 'desc';
}

// AI 提供者相關
export interface AIProvider {
  id: string;
  name: string;
  provider_type: 'ollama' | 'openai' | 'gemini' | 'claude' | 'openrouter';
  has_api_key: boolean;
  /** 舊版留在資料庫裡、還沒能搬進系統鑰匙圈 */
  key_needs_move: boolean;
  endpoint?: string;
  model: string;
  is_enabled: boolean;
  settings_json?: string;
  created_at: string;
  updated_at: string;
}

export interface CreateAIProviderRequest {
  name: string;
  provider_type: string;
  api_key?: string;
  endpoint?: string;
  model: string;
  is_enabled?: boolean;
  settings_json?: string;
}

export interface AIModelSearchRequest {
  provider_id?: string;
  provider_type: string;
  api_key?: string;
  endpoint?: string;
}

/** 資料庫打不開時，後端回報的原因 */
export interface DatabaseProblem {
  /** 檔案內容壞了，要從備份還原。不是的話，排除原因再試一次就好 */
  damaged: boolean;
  /** 別的程式正開著它，這時不能換掉檔案 */
  in_use: boolean;
  reason: string;
  /** 原始的錯誤訊息 */
  detail: string;
  /** 連存放的資料夾都準備不好時是空的 */
  path: string;
  backup_dir: string;
}

export interface RestoreResult {
  /** 還原前的資料存放位置 */
  safety_copy: string;
  /** 那一份檢查過，可以拿來再還原。原本的資料庫壞掉或打不開時沒辦法保證 */
  can_restore_again: boolean;
  /** 這台電腦的鑰匙圈裡沒有金鑰的服務 */
  keys_to_reenter: string[];
  /** 同上，而且連到自訂的位址，要先請使用者確認位址 */
  addresses_to_check: string[];
}

export interface UpdateAIProviderRequest {
  id: string;
  name?: string;
  provider_type?: string;
  api_key?: string;
  endpoint?: string;
  model?: string;
  is_enabled?: boolean;
  settings_json?: string;
}

export interface AIProviderResponse {
  success: boolean;
  data?: AIProvider;
  providers?: AIProvider[];
  error?: string;
}

export interface AIProviderTestResult {
  success: boolean;
  provider_type: string;
  models?: unknown[];
  error?: string;
}

export interface AIGenerationResult {
  success: boolean;
  generated_text?: string;
  model?: string;
  usage?: unknown;
  provider_id?: string;
  error?: string;
}

export interface AIGenerationRequestData {
  provider_id: string;
  model: string;
  project_id: string;
  chapter_id: string;
  /** 游標之前、之後的文字，段落之間以換行分開 */
  text_before: string;
  text_after: string;
  /** 前面章節最多帶入幾個字，0 代表只帶前一章的結尾 */
  earlier_chapters_chars: number;
  temperature: number;
  max_tokens: number;
  top_p: number;
  presence_penalty: number;
}

// 字符屬性類型
export interface CharacterAttributes {
  archetype?: string;
  age?: number | null;
  gender?: string;
  appearance?: string;
  personality?: string;
  background?: string;
}

export interface EPubGenerationOptions {
  include_cover: boolean;
  /** 附上思源宋體，每台裝置看起來都一樣 */
  embed_font: boolean;
  /** 沒有附字型時使用，讀者的裝置要有才會生效 */
  font_family: string;
  author?: string;
  include_illustrations: boolean;
}

export interface ExportedBook {
  file_path: string;
  file_size: number;
  chapter_count: number;
  title: string;
  /** 只有 PDF 有頁數，數不出來時是 null */
  page_count?: number | null;
}

export interface PDFGenerationOptions {
  page_size: 'A4' | 'Letter' | 'Legal';
  font_size: number;
  include_cover: boolean;
  author: string;
  chapter_break: 'new_page' | 'spaced' | 'continuous';
  illustrations: 'none' | 'gallery' | 'chapter_start' | 'chapter_end';
}
