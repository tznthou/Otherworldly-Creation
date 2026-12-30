import { createSlice, PayloadAction } from '@reduxjs/toolkit';

// 應用程式設定介面
export interface AppSettings {
  // 一般設定
  language: 'zh-TW' | 'zh-CN' | 'en' | 'ja';
  
  // AI 設定
  ai: {
    defaultModel: string;
    selectedModel?: string;
    temperature: number;
    topP: number;
    maxTokens: number;
    contextLength: number;
    enableAutoComplete: boolean;
    autoCompleteDelay: number; // 毫秒
    // Ollama 服務設定
    ollamaBaseUrl: string;
    ollamaTimeout: number; // 秒
    ollamaRetryAttempts: number;
    ollamaRetryDelay: number; // 毫秒
    
    /** 續寫時把前面章節的內容也交給 AI，越多越連貫，也越慢、越花額度 */
    earlierChapters: {
      enabled: boolean;
      maxChars: number;
    };
  };
  
  // 編輯器設定
  editor: {
    theme: 'cosmic' | 'light' | 'dark' | 'sepia';
    fontFamily: string;
    fontSize: number;
    lineHeight: number;
    showLineNumbers: boolean;
    wordWrap: boolean;
    spellCheck: boolean;
    enableVimMode: boolean;
  };
  
  // 界面設定
  ui: {
    sidebarWidth: number;
    showStatusBar: boolean;
    animationsEnabled: boolean;
    soundEnabled: boolean;
    notificationsEnabled: boolean;
  };
  
  // 備份設定
  backup: {
    autoBackup: boolean;
    backupInterval: number; // 小時
    maxBackupFiles: number;
    backupLocation: string;
  };
  
  // 隱私設定
  privacy: {
    enableTelemetry: boolean;
    enableCrashReporting: boolean;
    enableUsageAnalytics: boolean;
  };
  
  // 快捷鍵設定
  shortcuts: {
    [key: string]: string;
  };
  
  // 電子書功能設定

  // 功能開關設定
  features: {
    // AI 插畫功能
    extendedIllustrationServices: boolean;  // 擴展AI插圖服務 (Gemini、OpenRouter等)
    smartApiDetection: boolean;             // 智能API檢測
  };
}

// 預設設定
export const DEFAULT_SETTINGS: AppSettings = {
  language: 'zh-TW',
  
  ai: {
    defaultModel: '',
    temperature: 0.7,
    topP: 0.9,
    maxTokens: 600, // 🔥 增加到 600 tokens，適合中文小說段落
    contextLength: 4000,
    enableAutoComplete: false,
    autoCompleteDelay: 1000,
    // Ollama 服務預設設定
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaTimeout: 120, // 120 秒
    ollamaRetryAttempts: 3,
    ollamaRetryDelay: 1000, // 1 秒

    earlierChapters: {
      enabled: false,
      maxChars: 6000,
    },
  },
  
  editor: {
    theme: 'cosmic',
    fontFamily: '"Noto Sans TC", sans-serif',
    fontSize: 16,
    lineHeight: 1.6,
    showLineNumbers: false,
    wordWrap: true,
    spellCheck: false,
    enableVimMode: false,
  },
  
  ui: {
    sidebarWidth: 280,
    showStatusBar: true,
    animationsEnabled: true,
    soundEnabled: false,
    notificationsEnabled: false,
  },
  
  backup: {
    autoBackup: true,
    backupInterval: 24, // 24 小時
    maxBackupFiles: 10,
    backupLocation: '',
  },
  
  privacy: {
    enableTelemetry: false,
    enableCrashReporting: true,
    enableUsageAnalytics: false,
  },
  
  shortcuts: {
    'save': 'Ctrl+S',
    'newProject': 'Ctrl+N',
    'openProject': 'Ctrl+O',
    'aiContinue': 'Ctrl+Space',
    'toggleSidebar': 'Ctrl+B',
    'toggleFullscreen': 'F11',
    'find': 'Ctrl+F',
    'replace': 'Ctrl+H',
    'undo': 'Ctrl+Z',
    'redo': 'Ctrl+Y',
  },
  
  // 電子書功能預設值

  features: {
    extendedIllustrationServices: false,  // 🚫 已禁用 - 功能已遷移至AI Provider管理
    smartApiDetection: false,             // 🚫 已禁用 - 功能已遷移至AI Provider管理
  },
};

interface OldContextSettings {
  ai?: { intelligentContext?: { enabled?: boolean; maxTokenBudget?: number } };
  features?: { intelligentContextOptimization?: boolean };
}

/** 「智能上下文」的開關與篇幅換成「帶入前面章節」。讀過一次就拿掉舊欄位，之後不會再蓋掉新設定 */
function moveOldContextSettings(settings: AppSettings): AppSettings {
  const { intelligentContext, ...ai } = settings.ai as AppSettings['ai'] & OldContextSettings['ai'];
  const { intelligentContextOptimization, ...features } =
    (settings.features ?? DEFAULT_SETTINGS.features) as AppSettings['features'] & OldContextSettings['features'];
  const earlierChapters = intelligentContext
    ? {
        enabled: Boolean(intelligentContextOptimization && intelligentContext.enabled),
        maxChars: intelligentContext.maxTokenBudget ?? DEFAULT_SETTINGS.ai.earlierChapters.maxChars,
      }
    : ai.earlierChapters ?? DEFAULT_SETTINGS.ai.earlierChapters;
  return { ...settings, ai: { ...ai, earlierChapters }, features };
}

// 設定狀態介面
interface SettingsState {
  settings: AppSettings;
  isLoading: boolean;
  hasUnsavedChanges: boolean;
  lastSaved: Date | null;
}

// 初始狀態
const initialState: SettingsState = {
  settings: DEFAULT_SETTINGS,
  isLoading: false,
  hasUnsavedChanges: false,
  lastSaved: null,
};

// 設定 slice
const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {
    // 載入設定
    loadSettings: (state, action: PayloadAction<AppSettings>) => {
      const loadedSettings = moveOldContextSettings(action.payload);

      // 🔧 Migration (v1.3.5): 強制重置音效和通知預設值為關閉
      if (loadedSettings.ui) {
        loadedSettings.ui = {
          ...loadedSettings.ui,
          soundEnabled: false,
          notificationsEnabled: false,
        };
      }

      state.settings = { ...DEFAULT_SETTINGS, ...loadedSettings };
      state.isLoading = false;
      state.hasUnsavedChanges = false;
      state.lastSaved = new Date();
    },
    
    // 更新設定
    updateSettings: (state, action: PayloadAction<Partial<AppSettings>>) => {
      state.settings = { ...state.settings, ...action.payload };
      state.hasUnsavedChanges = true;
    },
    
    // 更新特定分類的設定
    updateAISettings: (state, action: PayloadAction<Partial<AppSettings['ai']>>) => {
      state.settings.ai = { ...state.settings.ai, ...action.payload };
      state.hasUnsavedChanges = true;
    },
    
    updateUISettings: (state, action: PayloadAction<Partial<AppSettings['ui']>>) => {
      state.settings.ui = { ...state.settings.ui, ...action.payload };
      state.hasUnsavedChanges = true;
    },
    
    updateBackupSettings: (state, action: PayloadAction<Partial<AppSettings['backup']>>) => {
      state.settings.backup = { ...state.settings.backup, ...action.payload };
      state.hasUnsavedChanges = true;
    },
    
    updatePrivacySettings: (state, action: PayloadAction<Partial<AppSettings['privacy']>>) => {
      state.settings.privacy = { ...state.settings.privacy, ...action.payload };
      state.hasUnsavedChanges = true;
    },
    
    // 重置設定
    resetSettings: (state) => {
      state.settings = DEFAULT_SETTINGS;
      state.hasUnsavedChanges = true;
    },
    
    resetUISettings: (state) => {
      state.settings.ui = DEFAULT_SETTINGS.ui;
      state.hasUnsavedChanges = true;
    },
    
    // 標記設定已儲存
    markSettingsSaved: (state) => {
      state.hasUnsavedChanges = false;
      state.lastSaved = new Date();
    },
    
    // 設定載入狀態
    setLoading: (state, action: PayloadAction<boolean>) => {
      state.isLoading = action.payload;
    },
  },
});

export const {
  loadSettings,
  updateSettings,
  updateAISettings,
  updateUISettings,
  updateBackupSettings,
  updatePrivacySettings,
  resetSettings,
  resetUISettings,
  markSettingsSaved,
  setLoading,
} = settingsSlice.actions;

export default settingsSlice.reducer;