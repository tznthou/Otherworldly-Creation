import settingsReducer, {
  AppSettings, DEFAULT_SETTINGS, loadSettings, normalizeSettings, updateBackupSettings,
} from '../../../renderer/src/store/slices/settingsSlice';

const load = (settings: unknown) =>
  settingsReducer(undefined, loadSettings(settings as AppSettings)).settings;

describe('舊版的「智能上下文」設定', () => {
  const old = (feature: boolean, enabled: boolean) => ({
    ...DEFAULT_SETTINGS,
    ai: { ...DEFAULT_SETTINGS.ai, intelligentContext: { enabled, maxTokenBudget: 12000, plotAnalysisWeight: 0.4 } },
    features: { intelligentContextOptimization: feature },
  });

  it('兩個開關都打開過才算開啟，篇幅沿用', () => {
    expect(load(old(true, true)).ai.earlierChapters).toEqual({ enabled: true, maxChars: 12000 });
    expect(load(old(false, true)).ai.earlierChapters.enabled).toBe(false);
    expect(load(old(true, false)).ai.earlierChapters.enabled).toBe(false);
  });

  it('換過一次之後，新的選擇不會再被蓋掉', () => {
    const upgraded = load(old(true, true));
    expect(upgraded.ai).not.toHaveProperty('intelligentContext');
    const changed = { ...upgraded, ai: { earlierChapters: { enabled: false, maxChars: 3000 } } };
    expect(load(changed).ai.earlierChapters).toEqual({ enabled: false, maxChars: 3000 });
  });
});

describe('設定存得住', () => {
  it('打開的音效，下次載入還是開著', () => {
    const saved = JSON.parse(JSON.stringify({ ...DEFAULT_SETTINGS, ui: { ...DEFAULT_SETTINGS.ui, soundEnabled: true } }));
    expect(load(saved).ui.soundEnabled).toBe(true);
  });

  it('舊版預設打開的音效不算使用者的選擇', () => {
    const old = { ...DEFAULT_SETTINGS, ui: { showStatusBar: false, soundEnabled: true, notificationsEnabled: true } };
    expect(load(old).ui).toEqual({ showStatusBar: false, soundEnabled: false });
  });

  it('壞掉或空的設定檔換成預設值，不會連帶改壞預設值', () => {
    const before = JSON.stringify(DEFAULT_SETTINGS);
    for (const broken of [null, 'x', [], { ai: null, ui: 3, backup: [] }, { autoSave: false, autoSaveInterval: 5000 }]) {
      expect(normalizeSettings(broken)).toEqual(DEFAULT_SETTINGS);
    }
    expect(JSON.stringify(DEFAULT_SETTINGS)).toBe(before);
  });
});

describe('備份間隔與保留份數', () => {
  it.each([
    [NaN, 24], [null, 24], ['abc', 24], [0, 1], [-5, 1], [0.4, 1], [9999, 168], [Infinity, 24], [48, 48],
  ])('間隔 %p 小時會當成 %p', (stored, used) => {
    expect(load({ ...DEFAULT_SETTINGS, backup: { ...DEFAULT_SETTINGS.backup, backupInterval: stored } }).backup.backupInterval).toBe(used);
  });

  it('從畫面改的值也一樣，份數至少留一份', () => {
    const state = settingsReducer(undefined, updateBackupSettings({ backupInterval: NaN, maxBackupFiles: 0 }));
    expect(state.settings.backup).toMatchObject({ backupInterval: 24, maxBackupFiles: 1 });
  });
});
