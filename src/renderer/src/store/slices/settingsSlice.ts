import { createSlice, PayloadAction } from '@reduxjs/toolkit';

export interface AppSettings {
  language: 'zh-TW' | 'zh-CN' | 'en' | 'ja';
  ai: {
    /** 續寫時把前面章節的內容也交給 AI，越多越連貫，也越慢、越花額度 */
    earlierChapters: {
      enabled: boolean;
      maxChars: number;
    };
  };
  ui: {
    showStatusBar: boolean;
    soundEnabled: boolean;
  };
  backup: {
    autoBackup: boolean;
    backupInterval: number; // 小時
    maxBackupFiles: number;
    backupLocation: string;
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'zh-TW',
  ai: { earlierChapters: { enabled: false, maxChars: 6000 } },
  ui: { showStatusBar: true, soundEnabled: false },
  backup: { autoBackup: true, backupInterval: 24, maxBackupFiles: 10, backupLocation: '' },
};

export const BACKUP_LIMITS = {
  backupInterval: { min: 1, max: 168 },
  maxBackupFiles: { min: 1, max: 100 },
} as const;

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {};

const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

const wholeNumber = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

// 間隔若是空值或太大，計時器會變成一直觸發，舊備份幾秒內就被新的擠光
const normalizeBackup = (value: unknown): AppSettings['backup'] => {
  const stored = fields(value);
  const preset = DEFAULT_SETTINGS.backup;
  return {
    autoBackup: flag(stored.autoBackup, preset.autoBackup),
    backupInterval: wholeNumber(stored.backupInterval, BACKUP_LIMITS.backupInterval, preset.backupInterval),
    maxBackupFiles: wholeNumber(stored.maxBackupFiles, BACKUP_LIMITS.maxBackupFiles, preset.maxBackupFiles),
    backupLocation: typeof stored.backupLocation === 'string' ? stored.backupLocation : preset.backupLocation,
  };
};

const normalizeEarlierChapters = (settings: Fields): AppSettings['ai']['earlierChapters'] => {
  const ai = fields(settings.ai);
  const preset = DEFAULT_SETTINGS.ai.earlierChapters;
  const range = { min: 2000, max: 16000 };
  // 舊版的「智能上下文」有兩個開關，都打開才算開啟
  if (ai.intelligentContext) {
    const old = fields(ai.intelligentContext);
    return {
      enabled: Boolean(fields(settings.features).intelligentContextOptimization && old.enabled),
      maxChars: wholeNumber(old.maxTokenBudget, range, preset.maxChars),
    };
  }
  const stored = fields(ai.earlierChapters);
  return {
    enabled: flag(stored.enabled, preset.enabled),
    maxChars: wholeNumber(stored.maxChars, range, preset.maxChars),
  };
};

/** 設定檔可能來自任何舊版本，也可能壞掉。只留認得的欄位，其餘用預設值 */
export function normalizeSettings(raw: unknown): AppSettings {
  const stored = fields(raw);
  const ui = fields(stored.ui);
  const languages: unknown[] = ['zh-TW', 'zh-CN', 'en', 'ja'];
  // 有 notificationsEnabled 的是舊格式。那時音效預設開啟，不代表使用者想要
  const soundChosen = !('notificationsEnabled' in ui);
  return {
    language: languages.includes(stored.language) ? (stored.language as AppSettings['language']) : DEFAULT_SETTINGS.language,
    ai: { earlierChapters: normalizeEarlierChapters(stored) },
    ui: {
      showStatusBar: flag(ui.showStatusBar, DEFAULT_SETTINGS.ui.showStatusBar),
      soundEnabled: soundChosen && flag(ui.soundEnabled, DEFAULT_SETTINGS.ui.soundEnabled),
    },
    backup: normalizeBackup(stored.backup),
  };
}

interface SettingsState {
  settings: AppSettings;
  hasUnsavedChanges: boolean;
}

const initialState: SettingsState = {
  settings: DEFAULT_SETTINGS,
  hasUnsavedChanges: false,
};

const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {
    loadSettings: (state, action: PayloadAction<AppSettings>) => {
      state.settings = normalizeSettings(action.payload);
      state.hasUnsavedChanges = false;
    },
    updateAISettings: (state, action: PayloadAction<Partial<AppSettings['ai']>>) => {
      state.settings.ai = { ...state.settings.ai, ...action.payload };
      state.hasUnsavedChanges = true;
    },
    updateUISettings: (state, action: PayloadAction<Partial<AppSettings['ui']>>) => {
      state.settings.ui = { ...state.settings.ui, ...action.payload };
      state.hasUnsavedChanges = true;
    },
    updateBackupSettings: (state, action: PayloadAction<Partial<AppSettings['backup']>>) => {
      state.settings.backup = normalizeBackup({ ...state.settings.backup, ...action.payload });
      state.hasUnsavedChanges = true;
    },
    markSettingsSaved: (state) => {
      state.hasUnsavedChanges = false;
    },
  },
});

export const {
  loadSettings,
  updateAISettings,
  updateUISettings,
  updateBackupSettings,
  markSettingsSaved,
} = settingsSlice.actions;

export default settingsSlice.reducer;
