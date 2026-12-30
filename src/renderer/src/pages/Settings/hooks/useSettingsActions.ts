import { useAppDispatch } from '../../../hooks/redux';
import { AutoBackupService } from '../../../services/autoBackupService';
import { SettingsService } from '../../../services/settingsService';
import { AppSettings, DEFAULT_SETTINGS, loadSettings, markSettingsSaved } from '../../../store/slices/settingsSlice';
import { addNotification } from '../../../store/slices/notificationSlice';
import { confirmAction } from '../../../utils/confirmAction';
import { createLogger } from '../../../utils/logger';

const log = createLogger('useSettingsActions');

export const useSettingsActions = () => {
  const dispatch = useAppDispatch();

  const store = async (settings: AppSettings, done: string) => {
    try {
      await SettingsService.saveSettings(settings);
      // 備份排程是照舊設定啟動的，不重新套用的話，新的間隔要重開才算數
      const { autoBackup, backupInterval } = settings.backup;
      await AutoBackupService.updateSettings(autoBackup, backupInterval);
      dispatch(addNotification({ type: 'success', title: done, message: '', duration: 3000 }));
      return true;
    } catch (error) {
      log.error('儲存設定失敗:', error);
      dispatch(addNotification({
        type: 'error',
        title: '設定沒有存進去',
        message: error instanceof Error ? error.message : String(error),
        duration: 5000,
      }));
      return false;
    }
  };

  const saveSettings = async (settings: AppSettings) => {
    if (await store(settings, '設定已儲存')) dispatch(markSettingsSaved());
  };

  const resetAllSettings = async () => {
    if (!(await confirmAction('把所有設定改回預設值？作品和 AI 服務的金鑰不受影響。', '改回預設'))) return;
    if (await store(DEFAULT_SETTINGS, '設定已改回預設值')) dispatch(loadSettings(DEFAULT_SETTINGS));
  };

  return { saveSettings, resetAllSettings };
};
