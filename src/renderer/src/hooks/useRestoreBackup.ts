import { useState } from 'react';
import { useAppDispatch } from './redux';
import api from '../api';
import type { RestoreResult } from '../api/models';
import { SettingsService } from '../services/settingsService';
import { restoreLibrary } from '../store/chapterSaving';
import { createLogger } from '../utils/logger';

const log = createLogger('useRestoreBackup');

export interface BackupMessage {
  type: 'success' | 'error' | 'info';
  text: string;
}

/** 預設的備份資料夾在系統的隱藏位置，不帶過去的話使用者很難自己找到 */
const backupFolder = async (): Promise<string | undefined> => {
  const { backup } = await SettingsService.loadSettings();
  return backup.backupLocation || api.database.getDefaultBackupDir().catch(() => undefined);
};

/** 從備份還原：選檔案、確認、換上去。備份視窗和「打不開作品」的畫面共用 */
export const useRestoreBackup = (say: (message: BackupMessage | null) => void) => {
  const dispatch = useAppDispatch();
  const [chosen, setChosen] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [result, setResult] = useState<RestoreResult | null>(null);

  const choose = async () => {
    try {
      say({ type: 'info', text: '正在選擇備份檔案...' });
      const { filePaths } = await api.system.showOpenDialog({
        title: '選擇要還原的備份檔案',
        defaultPath: await backupFolder(),
        filters: [
          { name: '資料庫檔案', extensions: ['db'] },
          { name: '所有檔案', extensions: ['*'] }
        ],
        properties: ['openFile']
      });
      say(null);
      if (filePaths?.[0]) setChosen(filePaths[0]);
    } catch (error: unknown) {
      log.error('選擇備份檔案失敗:', error);
      say({ type: 'error', text: (error as Error)?.message || '無法選擇檔案，請稍後再試' });
    }
  };

  const restore = async () => {
    if (!chosen) return;
    setChosen(null);
    setIsRestoring(true);
    say({ type: 'info', text: '正在還原備份...' });
    try {
      setResult(await dispatch(restoreLibrary(chosen)));
      say(null);
    } catch (error: unknown) {
      log.error('還原失敗:', error);
      say({ type: 'error', text: (error as Error)?.message || '還原失敗，請稍後再試' });
    } finally {
      setIsRestoring(false);
    }
  };

  return { chosen, isRestoring, result, choose, restore, cancel: () => setChosen(null) };
};
