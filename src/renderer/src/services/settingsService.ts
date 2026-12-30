import { Store } from '@tauri-apps/plugin-store';
import { AppSettings, DEFAULT_SETTINGS, normalizeSettings } from '../store/slices/settingsSlice';
import { createLogger } from '../utils/logger';

const log = createLogger('settingsService');

// 這是明文 JSON 檔，只放一般設定。金鑰由後端存在系統鑰匙圈，不會經過這裡。
const SETTINGS_STORE_FILE = '.settings.dat';
const SETTINGS_KEY = 'app-settings';
const OLD_HISTORY_KEY = 'settings-history';
const OLD_SETTINGS_KEY = 'genesis-chronicle-settings';

let opened: Store | null = null;
const getStore = async () => (opened ??= await Store.load(SETTINGS_STORE_FILE));

/** 更早的版本把設定放在 localStorage，搬過來一次就清掉 */
async function moveFromLocalStorage(store: Store): Promise<unknown> {
  const old = localStorage.getItem(OLD_SETTINGS_KEY);
  if (!old) return null;
  let settings: AppSettings;
  try {
    settings = normalizeSettings(JSON.parse(old));
  } catch (error) {
    log.warn('舊設定讀不懂，略過:', error);
    return null;
  }
  await store.set(SETTINGS_KEY, settings);
  await store.save();
  localStorage.removeItem(OLD_SETTINGS_KEY);
  localStorage.removeItem(`${OLD_SETTINGS_KEY}-history`);
  return settings;
}

export class SettingsService {
  static async loadSettings(): Promise<AppSettings> {
    try {
      const store = await getStore();
      return normalizeSettings((await moveFromLocalStorage(store)) ?? (await store.get(SETTINGS_KEY)));
    } catch (error) {
      log.error('設定載入失敗，使用預設設定:', error);
      return DEFAULT_SETTINGS;
    }
  }

  static async saveSettings(settings: AppSettings): Promise<void> {
    const store = await getStore();
    await store.set(SETTINGS_KEY, settings);
    await store.delete(OLD_HISTORY_KEY);
    await store.save();
  }
}
