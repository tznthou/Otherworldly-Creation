import settingsReducer, { DEFAULT_SETTINGS, loadSettings } from '../../../renderer/src/store/slices/settingsSlice';

const load = (settings: unknown) =>
  settingsReducer(undefined, loadSettings(settings as typeof DEFAULT_SETTINGS)).settings;

describe('舊版的「智能上下文」設定', () => {
  const old = (feature: boolean, enabled: boolean) => ({
    ...DEFAULT_SETTINGS,
    ai: { ...DEFAULT_SETTINGS.ai, intelligentContext: { enabled, maxTokenBudget: 12000, plotAnalysisWeight: 0.4 } },
    features: { ...DEFAULT_SETTINGS.features, intelligentContextOptimization: feature },
  });

  it('兩個開關都打開過才算開啟，篇幅沿用', () => {
    expect(load(old(true, true)).ai.earlierChapters).toEqual({ enabled: true, maxChars: 12000 });
    expect(load(old(false, true)).ai.earlierChapters.enabled).toBe(false);
    expect(load(old(true, false)).ai.earlierChapters.enabled).toBe(false);
  });

  it('換過一次之後，新的選擇不會再被蓋掉', () => {
    const upgraded = load(old(true, true));
    expect(upgraded.ai).not.toHaveProperty('intelligentContext');
    expect(upgraded.features).not.toHaveProperty('intelligentContextOptimization');
    const changed = { ...upgraded, ai: { ...upgraded.ai, earlierChapters: { enabled: false, maxChars: 3000 } } };
    expect(load(changed).ai.earlierChapters).toEqual({ enabled: false, maxChars: 3000 });
  });
});
