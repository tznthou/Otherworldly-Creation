import type { ImageProvider } from '../types/illustration';

const KEY = 'illustration_service';

export const IMAGE_PROVIDERS: ImageProvider[] = ['pollinations', 'gemini', 'openrouter'];

export interface DrawingPreferences {
  provider: ImageProvider;
  models: Partial<Record<ImageProvider, string>>;
}

/** 上次選的服務與模型。讀不到就用不需要金鑰的那個 */
export function loadDrawingPreferences(): DrawingPreferences {
  const fallback: DrawingPreferences = { provider: 'pollinations', models: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!saved || !IMAGE_PROVIDERS.includes(saved.provider)) return fallback;
    const models = IMAGE_PROVIDERS
      .filter(provider => typeof saved.models?.[provider] === 'string')
      .map(provider => [provider, saved.models[provider]]);
    return { provider: saved.provider, models: Object.fromEntries(models) };
  } catch {
    return fallback;
  }
}

export function saveDrawingPreferences(preferences: DrawingPreferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(preferences));
  } catch {
    // 記不住只是下次要重選
  }
}
