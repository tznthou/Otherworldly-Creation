import React, { useState, useEffect } from 'react';
import { useAppDispatch } from '../../../hooks/redux';
import { openModal } from '../../../store/slices/uiSlice';
import { confirmAction } from '../../../utils/confirmAction';
import { addNotification } from '../../../store/slices/notificationSlice';
import { updateAISettings } from '../../../store/slices/settingsSlice';
import { SettingsComponentProps } from '../types';
import { useI18n } from '../../../hooks/useI18n';
import { logsApi } from '../../../api/logs';
import { logger } from '../../../services/logService';
import { createLogger } from '../../../utils/logger';
import { Icon } from '../../../components/UI/Icon';

// 創建模組專用 logger
const log = createLogger('GeneralSettings');

const GeneralSettings: React.FC<SettingsComponentProps> = ({ settings, dispatch }) => {
  const { t } = useI18n();
  const appDispatch = useAppDispatch();

  // 日誌管理狀態 (v1.3.3)
  const [logDirectory, setLogDirectory] = useState<string>('');
  const [isExportingLogs, setIsExportingLogs] = useState(false);
  const [isDeletingLogs, setIsDeletingLogs] = useState(false);

  // 載入日誌目錄
  useEffect(() => {
    logsApi.getLogDirectory()
      .then(setLogDirectory)
      .catch(err => {
        log.error('獲取日誌目錄失敗:', err);
        logger.error('Settings', '獲取日誌目錄失敗', err);
      });
  }, []);

  // 處理打開日誌目錄
  const handleOpenLogDirectory = async () => {
    try {
      await logsApi.openLogDirectory();
      logger.info('Settings', '打開日誌目錄');
    } catch (error) {
      logger.error('Settings', '打開日誌目錄失敗', error);
      appDispatch(addNotification({ type: 'error', title: '無法打開日誌目錄', message: error instanceof Error ? error.message : String(error) }));
    }
  };

  // 處理複製日誌
  const handleCopyLogs = async () => {
    setIsExportingLogs(true);
    try {
      const success = await logsApi.copyLogsToClipboard(2000);
      if (success) {
        appDispatch(addNotification({ type: 'success', title: '日誌已複製', message: '可以貼到 GitHub Issue 或提供給開發者' }));
        logger.info('Settings', '日誌已複製到剪貼板');
      } else {
        throw new Error('複製失敗');
      }
    } catch (error) {
      logger.error('Settings', '複製日誌失敗', error);
      appDispatch(addNotification({ type: 'error', title: '複製日誌失敗', message: '請改用「打開日誌目錄」' }));
    } finally {
      setIsExportingLogs(false);
    }
  };

  // 處理刪除舊日誌
  const handleDeleteOldLogs = async () => {
    const confirmed = await confirmAction(
      '確定要刪除舊日誌嗎？\n\n' +
      '此操作將刪除 2 天前的所有日誌檔案，\n' +
      '保留最近兩天的日誌。\n\n' +
      '刪除後無法恢復！',
      '刪除'
    );

    if (!confirmed) {
      return;
    }

    setIsDeletingLogs(true);
    try {
      const result = await logsApi.deleteOldLogs();
      appDispatch(addNotification({
        type: 'success',
        title: '日誌清理完成',
        message: result
      }));
      logger.info('Settings', result);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      appDispatch(addNotification({
        type: 'error',
        title: '刪除失敗',
        message: errorMsg
      }));
      logger.error('Settings', '刪除舊日誌失敗', error);
    } finally {
      setIsDeletingLogs(false);
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="font-serif-tc text-2xl font-bold text-warm-gold mb-6">{t('settings.general.title')}</h2>

      <button
        type="button"
        onClick={() => appDispatch(openModal('aiSettings'))}
        className="w-full text-left bg-bg-light/50 border border-warm-gold/30 rounded-3xl p-6 hover:border-warm-gold/60 transition-colors flex items-center gap-4"
      >
        <Icon name="CpuChip" variant="solid" className="w-6 h-6 text-warm-gold flex-shrink-0" />
        <span className="flex-1">
          <span className="block text-lg font-medium text-warm-gold">AI 服務與金鑰</span>
          <span className="block text-sm text-text-secondary mt-1">
            設定 Ollama、OpenAI、Gemini、Claude 或 OpenRouter
          </span>
        </span>
        <Icon name="ArrowRight" variant="outline" className="w-5 h-5 text-warm-gold" />
      </button>

      <div className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-3xl p-6">
        <h3 className="text-lg font-medium text-warm-gold mb-4">AI 續寫</h3>
        <div className="flex items-start justify-between">
          <div className="flex-1 mr-4">
            <label htmlFor="earlier-chapters" className="text-text-primary font-medium cursor-pointer">帶入前面的章節</label>
            <p className="text-sm text-gray-400 mt-1">
              續寫時把前面章節的內容一起交給 AI，劇情比較連貫，但會比較慢，也比較花額度。
              關閉時只帶前一章的結尾。
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              id="earlier-chapters"
              checked={settings.ai.earlierChapters.enabled}
              onChange={(e) => dispatch(updateAISettings({
                earlierChapters: { ...settings.ai.earlierChapters, enabled: e.target.checked }
              }))}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-gray-700 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-warm-gold/50 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-warm-gold"></div>
          </label>
        </div>

        {settings.ai.earlierChapters.enabled && (
          <div className="mt-4 pt-4 border-t border-warm-gold/20">
            <label htmlFor="earlier-chapters-chars" className="block text-text-primary text-sm mb-2">
              最多帶入 {settings.ai.earlierChapters.maxChars.toLocaleString()} 字，從最近的章節開始
            </label>
            <input
              id="earlier-chapters-chars"
              type="range"
              min={2000}
              max={16000}
              step={1000}
              value={settings.ai.earlierChapters.maxChars}
              onChange={(e) => dispatch(updateAISettings({
                earlierChapters: { ...settings.ai.earlierChapters, maxChars: Number(e.target.value) }
              }))}
              className="w-full h-2 bg-bg-dark rounded-lg appearance-none cursor-pointer"
            />
            <div className="flex justify-between text-xs text-gray-500 mt-1">
              <span>2,000 字</span>
              <span>16,000 字</span>
            </div>
          </div>
        )}
      </div>

      {/* 日誌管理區塊 (v1.3.3) */}
      <div className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-3xl p-6">
        <h3 className="text-lg font-medium text-warm-gold mb-4 flex items-center gap-2">
          <Icon name="FolderOpen" variant="solid" className="w-5 h-5" />
          日誌管理
        </h3>
        <div className="space-y-4">
          <div>
            <p className="text-text-primary mb-2">
              當應用出現問題時，日誌檔案可以幫助開發者診斷問題。
            </p>
            <div className="bg-bg-dark rounded px-3 py-2 mb-3">
              <p className="text-xs text-gray-400">日誌位置：</p>
              <code className="text-sm text-warm-gold break-all">{logDirectory || '載入中...'}</code>
            </div>
          </div>

          <div className="flex gap-3">
            <button
              onClick={handleOpenLogDirectory}
              className="flex-1 bg-bg-dark hover:bg-bg-light border border-warm-gold/20 hover:border-warm-gold text-white px-4 py-2 rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <Icon name="Folder" variant="outline" className="w-4 h-4" />
              打開日誌目錄
            </button>
            <button
              onClick={handleCopyLogs}
              disabled={isExportingLogs}
              className="flex-1 bg-warm-gold hover:bg-clay-orange text-white px-4 py-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isExportingLogs ? (
                <>
                  <Icon name="Clock" variant="outline" className="w-4 h-4 animate-spin" />
                  複製中...
                </>
              ) : (
                <>
                  <Icon name="ClipboardDocument" variant="outline" className="w-4 h-4" />
                  複製最新日誌
                </>
              )}
            </button>
          </div>

          <button
            onClick={handleDeleteOldLogs}
            disabled={isDeletingLogs}
            className="w-full bg-red-500/10 hover:bg-red-500/20 border-2 border-red-500/30 hover:border-red-500/50 text-red-400 hover:text-red-300 px-4 py-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isDeletingLogs ? (
              <>
                <Icon name="Clock" variant="outline" className="w-4 h-4 animate-spin" />
                刪除中...
              </>
            ) : (
              <>
                <Icon name="Trash" variant="outline" className="w-4 h-4" />
                刪除舊日誌（保留最近 2 天）
              </>
            )}
          </button>

          <div className="bg-bg-dark/50 border border-warm-gold/20 rounded-lg p-3">
            <p className="text-sm text-text-primary mb-2 flex items-center gap-2">
              <Icon name="LightBulb" variant="solid" className="w-4 h-4 text-warm-gold" />
              如何使用日誌：
            </p>
            <ul className="text-xs text-gray-400 space-y-1 list-disc list-inside ml-2">
              <li>點擊「複製最新日誌」複製最近 2000 行日誌</li>
              <li>將日誌貼到 GitHub Issue 或郵件中發給開發者</li>
              <li>日誌包含錯誤資訊、操作記錄等診斷資料</li>
              <li>不包含任何 API keys 或密碼等敏感資訊</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GeneralSettings;