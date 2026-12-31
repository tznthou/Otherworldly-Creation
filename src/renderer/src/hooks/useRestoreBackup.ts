import { useState } from 'react';
import { useAppDispatch } from './redux';
import api from '../api';
import { SettingsService } from '../services/settingsService';
import { restoreLibrary } from '../store/slices/librarySlice';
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

/** 從備份還原：選檔案、確認、換上去。備份視窗和「打不開作品」的畫面共用，進行中與完成的畫面在 RestoreGate */
export const useRestoreBackup = (say: (message: BackupMessage | null) => void) => {
  const dispatch = useAppDispatch();
  const [chosen, setChosen] = useState<string | null>(null);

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
    say(null);
    try {
      await dispatch(restoreLibrary(chosen));
    } catch (error: unknown) {
      log.error('還原失敗:', error);
      say({ type: 'error', text: (error as Error)?.message || '還原失敗，請稍後再試' });
    }
  };

  return { chosen, choose, restore, cancel: () => setChosen(null) };
};
