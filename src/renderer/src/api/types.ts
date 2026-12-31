// 統一的 API 接口定義
import type {
  Project,
  Chapter,
  ChapterUpdate,
  Character,
  CreateRelationshipRequest,
  AIGenerationHistory,
  DatabaseStats,
  DatabaseHealth,
  SaveDialogOptions,
  OpenDialogOptions,
  DialogResult,
  UpdateInfo,
  AIHistoryQueryParams,
  CreateAIProviderRequest,
  UpdateAIProviderRequest,
  AIModelSearchRequest,
  RestoreResult,
  AIProviderResponse,
  AIProviderTestResult,
  AIGenerationResult,
  AIGenerationRequestData,
  EPubGenerationOptions,
  ExportedBook,
  PDFGenerationOptions,
} from './models';

// 小說分析相關類型
import type { NovelParseResult } from '../services/novelParserService';
import type {
  AnalysisOptions,
  AnalysisProgress
} from '../services/novelAnalysisService';
import type { NovelTemplate, SavedTemplates } from '../types/template';
import type {
  BatchRenameResponse,
  DrawOutcome,
  DrawRequest,
  ExportImageFormat,
  ExportReport,
  IllustrationHistoryItem,
  ImageModel,
  ImageProvider,
  RenameRequest,
} from '../types/illustration';

export interface API {
  // 專案管理
  projects: {
    getAll: () => Promise<Project[]>;
    create: (project: Omit<Project, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
    update: (project: Project) => Promise<void>;
    delete: (id: string) => Promise<void>;
    getById: (id: string) => Promise<Project>;
  };

  // 自己的模板與停用狀態，跟作品存在同一個資料庫
  templates: {
    getSaved: () => Promise<SavedTemplates | null>;
    save: (templates: SavedTemplates) => Promise<void>;
  };
  
  // 章節管理
  chapters: {
    getByProjectId: (projectId: string) => Promise<Chapter[]>;
    create: (chapter: Omit<Chapter, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
    /** 只更新有給的欄位 */
    update: (chapter: ChapterUpdate) => Promise<void>;
    delete: (id: string) => Promise<void>;
    getById: (id: string) => Promise<Chapter>;
  };

  // 角色管理
  characters: {
    getByProjectId: (projectId: string) => Promise<Character[]>;
    create: (character: Omit<Character, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
    /** 有給 relationships 就換成這一份，沒給就不動 */
    update: (character: Omit<Character, 'projectId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
    delete: (id: string) => Promise<void>;
    createRelationship: (request: CreateRelationshipRequest) => Promise<string>;
  };

  // AI 功能 (傳統 Ollama)
  ai: {
    checkOllamaService: () => Promise<boolean>;
  };

  // AI 提供者管理 (新多提供者系統)
  aiProviders: {
    getAll: () => Promise<AIProviderResponse>;
    create: (request: CreateAIProviderRequest) => Promise<AIProviderResponse>;
    update: (request: UpdateAIProviderRequest) => Promise<AIProviderResponse>;
    delete: (id: string) => Promise<AIProviderResponse>;
    test: (id: string) => Promise<AIProviderTestResult>;
    generateText: (request: AIGenerationRequestData) => Promise<AIGenerationResult>;
    /** 問一個和稿子無關的問題，不留生成紀錄 */
    ask: (providerId: string, model: string, prompt: string) => Promise<string>;
    getSupportedTypes: () => Promise<string[]>;
    getAvailableModels: (providerId: string) => Promise<AIProviderTestResult>;
    /** 用表單上還沒儲存的設定查模型。編輯既有服務時可以不填金鑰，後端會用存好的那組 */
    searchModels: (request: AIModelSearchRequest) => Promise<AIProviderTestResult>;
  };

  // 資料庫維護
  database: {
    backup: (path: string) => Promise<void>;
    /** 回傳還原前自動保留的副本路徑 */
    restore: (path: string) => Promise<RestoreResult>;
    /** 執行一次自動備份，回傳備份檔完整路徑；location 留空時落到預設目錄 */
    createAutoBackup: (location?: string, maxFiles?: number) => Promise<string>;
    getDefaultBackupDir: () => Promise<string>;
    runMaintenance: () => Promise<string>;
    getStats: () => Promise<DatabaseStats>;
    healthCheck: () => Promise<DatabaseHealth>;
    reindex: () => Promise<string>;
    incrementalVacuum: (pages?: number) => Promise<string>;
    getWalModeStatus: () => Promise<{ journal_mode: string; is_wal_mode: boolean; synchronous: number; wal_autocheckpoint: number; wal_info: Record<string, unknown>; benefits: Record<string, string[]>; recommendations: string }>;
    setWalMode: (enable: boolean) => Promise<string>;
  };

  // 系統功能
  system: {
    getAppVersion: () => Promise<string>;
    openExternal: (url: string) => Promise<void>;
    /** 在 Finder 或檔案總管裡標出檔案 */
    showInFolder: (path: string) => Promise<void>;
    showSaveDialog: (options: SaveDialogOptions) => Promise<DialogResult>;
    showOpenDialog: (options: OpenDialogOptions) => Promise<DialogResult>;
    selectDirectory: (title?: string) => Promise<string>;
    reloadApp: () => Promise<void>;
    getImagePath: (filename: string) => Promise<string>;
    getImageDataUrl: (filename: string) => Promise<string>;
  };

  // 更新管理
  updates: {
    checkForUpdates: () => Promise<UpdateInfo>;
  };

  // AI 歷史記錄管理
  aiHistory: {
    create: (history: Omit<AIGenerationHistory, 'id' | 'createdAt'>) => Promise<AIGenerationHistory>;
    query: (params: AIHistoryQueryParams) => Promise<AIGenerationHistory[]>;
    markSelected: (historyId: string, projectId: string) => Promise<void>;
    delete: (historyId: string) => Promise<void>;
    cleanup: (projectId: string, keepCount: number) => Promise<number>;
  };

  // 小說分析功能
  novelAnalysis: {
    parseNovel: (text: string, filename?: string) => Promise<NovelParseResult>;
    analyzeNovel: (parseResult: NovelParseResult, options: AnalysisOptions, onProgress?: (progress: AnalysisProgress) => void) => Promise<NovelTemplate>;
  };

  // EPUB 電子書生成
  epub: {
    generate: (projectId: string, options: EPubGenerationOptions) => Promise<ExportedBook>;
  };

  // PDF 文檔生成
  pdf: {
    generate: (projectId: string, options: PDFGenerationOptions) => Promise<ExportedBook>;
  };

  // AI 插畫
  illustration: {
    /** 這個服務現在能畫圖的模型，空清單代表由服務決定 */
    listModels: (provider: ImageProvider) => Promise<ImageModel[]>;
    generate: (request: DrawRequest) => Promise<DrawOutcome>;
    /** 採用草稿，回傳真的改到的圖片 */
    adopt: (imageIds: string[]) => Promise<string[]>;
    getIllustrationHistory: (projectId: string) => Promise<IllustrationHistoryItem[]>;
    exportImages: (imageIds: string[], folder: string, format: ExportImageFormat, quality: number) => Promise<ExportReport>;
    batchRename: (operations: RenameRequest[]) => Promise<BatchRenameResponse>;
    deleteIllustrations: (request: DeleteIllustrationRequest) => Promise<DeleteIllustrationResponse>;
    restoreIllustrations: (imageIds: string[]) => Promise<DeleteIllustrationResponse>;
    getDeletedIllustrations: (projectId: string) => Promise<DeletedImageInfo[]>;
  };

  // 通用 Tauri 調用方法
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

// 圖片刪除管理相關類型
export interface DeleteIllustrationRequest {
  imageIds: string[];
  deleteType: 'soft' | 'permanent';
  preserveMetadata?: boolean;
  reason?: string;
}

export interface DeleteIllustrationResponse {
  success: boolean;
  deletedCount: number;
  failedCount: number;
  totalRequested: number;
  deletedImageIds: string[];
  failedImageIds: string[];
  errors?: string[];
  message?: string;
}

export interface DeletedImageInfo {
  id: string;
  name: string;
  file_path: string | null;
  deleted_at: string;
  deleted_reason: string | null;
  can_restore: boolean;
}
