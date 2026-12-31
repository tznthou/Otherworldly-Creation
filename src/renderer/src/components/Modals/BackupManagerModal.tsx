import React, { useState } from 'react';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { closeModal } from '../../store/slices/uiSlice';
import api from '../../api';
import { useRestoreBackup, type BackupMessage } from '../../hooks/useRestoreBackup';
import ConfirmDialog from '../UI/ConfirmDialog';
import RestoreCompleteDialog from '../UI/RestoreCompleteDialog';
import { createLogger } from '../../utils/logger';

// 創建模組專用 logger
const log = createLogger('BackupManagerModal');

const BackupManagerModal: React.FC = () => {
  const dispatch = useAppDispatch();
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [message, setMessage] = useState<BackupMessage | null>(null);
  const { chosen, isRestoring, result, choose, restore, cancel } = useRestoreBackup(setMessage);
  const unsaved = useAppSelector(state => state.chapters.unsaved);
  const unsavedTitles = Object.values(unsaved).map(({ title }) => `〈${title}〉`).join('、');

  const handleClose = () => {
    dispatch(closeModal('backupManager'));
  };

  const handleBackup = async () => {
    try {
      setIsBackingUp(true);
      setMessage({ type: 'info', text: '正在選擇備份位置...' });
      
      // 顯示儲存對話框
      const saveResult = await api.system.showSaveDialog({
        title: '選擇備份檔案位置',
        defaultPath: `創世紀元備份_${new Date().toISOString().split('T')[0]}.db`,
        filters: [
          { name: '資料庫檔案', extensions: ['db'] },
          { name: '所有檔案', extensions: ['*'] }
        ]
      });
      
      if (saveResult.canceled) {
        setMessage(null);
        return;
      }
      
      setMessage({ type: 'info', text: '正在建立備份...' });
      
      // 調用統一 API 進行備份
      if (saveResult.filePath) {
        await api.database.backup(saveResult.filePath);
      } else {
        throw new Error('未選擇儲存路徑');
      }
      
      setMessage({ type: 'success', text: `備份已成功建立至：${saveResult.filePath || saveResult.filePath}` });
    } catch (error: unknown) {
      log.error('備份失敗:', error);
      setMessage({ type: 'error', text: (error as Error)?.message || '備份建立失敗，請稍後再試' });
    } finally {
      setIsBackingUp(false);
    }
  };

  if (result) return <RestoreCompleteDialog result={result} />;

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="bg-bg-dark border border-warm-gold/10 rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
        {/* 標題 */}
        <div className="p-6 border-b border-warm-gold/10 flex items-center justify-between">
          <h2 className="text-xl font-serif-tc text-warm-gold">💿 備份還原管理</h2>
          <button
            onClick={handleClose}
            disabled={isRestoring}
            aria-label="關閉視窗"
            className="text-gray-400 hover:text-white disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        {/* 內容 */}
        <div className="p-6">
          {/* 訊息顯示區域 */}
          {message && (
            <div className={`mb-6 p-4 rounded-lg border-l-4 ${
              message.type === 'success' ? 'bg-green-500/10 border-green-500 text-green-400' :
              message.type === 'error' ? 'bg-red-500/10 border-red-500 text-red-400' :
              'bg-warm-gold/10 border-warm-gold text-warm-gold'
            }`}>
              <p className="text-sm">{message.text}</p>
            </div>
          )}

          <div className="text-center py-8">
            <div className="text-6xl mb-4">💾</div>
            <h3 className="text-xl font-serif-tc text-warm-gold mb-4">備份還原功能</h3>
            <p className="text-gray-300 mb-6">
              管理您的專案備份，確保創作成果永不丟失。
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-xl mx-auto">
              <div className="card text-center p-4">
                <div className="text-3xl mb-2">📦</div>
                <h4 className="font-medium text-warm-gold mb-2">建立備份</h4>
                <p className="text-sm text-gray-400 mb-3">
                  備份當前所有專案資料
                </p>
                <button 
                  onClick={handleBackup}
                  disabled={isBackingUp || isRestoring}
                  className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isBackingUp ? (
                    <span className="flex items-center justify-center">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      備份中...
                    </span>
                  ) : (
                    '立即備份'
                  )}
                </button>
              </div>
              <div className="card text-center p-4">
                <div className="text-3xl mb-2">📂</div>
                <h4 className="font-medium text-warm-gold mb-2">還原備份</h4>
                <p className="text-sm text-gray-400 mb-3">
                  從備份檔案還原專案
                </p>
                <button 
                  onClick={choose}
                  disabled={isBackingUp || isRestoring}
                  className="btn-secondary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isRestoring ? (
                    <span className="flex items-center justify-center">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current mr-2"></div>
                      還原中...
                    </span>
                  ) : (
                    '選擇備份檔案'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 底部按鈕 */}
        <div className="p-6 border-t border-warm-gold/10 flex justify-end">
          <button
            onClick={handleClose}
            disabled={isRestoring}
            className="btn-secondary disabled:opacity-50"
          >
            關閉
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={chosen !== null}
        title="用備份取代目前的資料"
        message={`目前所有作品會換成這份備份的內容：${chosen}。還原前會先自動另存一份目前的資料。${unsavedTitles
          && `但${unsavedTitles}最後寫的字還沒存進去，不在那一份裡，還原後會不見。要留著的話先按「取消」，回到那一章把字複製出來。`}`}
        confirmText="還原"
        onCancel={cancel}
        onConfirm={restore}
      />
    </div>
  );
};

export default BackupManagerModal;