import React, { useState } from 'react';
import CosmicButton from './CosmicButton';
import { useNotification } from './NotificationSystem';
import { useAppDispatch } from '../../hooks/redux';
import { flushChapters } from '../../store/chapterSaving';
import { confirmAction } from '../../utils/confirmAction';
import api from '../../api';

const NEW_ISSUE_URL = 'https://github.com/tznthou/Otherworldly-Creation/issues/new';

interface ErrorFallbackProps {
  error: Error;
  resetError: () => void;
  context?: string;
}

const ErrorFallback: React.FC<ErrorFallbackProps> = ({
  error,
  resetError,
  context = '應用程式'
}) => {
  const [showDetails, setShowDetails] = useState(false);
  const dispatch = useAppDispatch();
  const notification = useNotification();

  const restart = async () => {
    const saved = await dispatch(flushChapters());
    if (saved || await confirmAction('有稿子還沒存進去。現在重新啟動畫面，最近打的字會不見。', '還是要重新啟動')) {
      window.location.reload();
    }
  };

  const copyError = async () => {
    try {
      await navigator.clipboard.writeText([
        `位置：${context}`,
        `時間：${new Date().toLocaleString('zh-TW')}`,
        `版本：${__APP_VERSION__}`,
        `環境：${navigator.userAgent}`,
        '',
        error.stack ?? error.message,
      ].join('\n'));
      notification.success('已複製', '錯誤內容在剪貼簿裡了');
    } catch {
      notification.error('沒有複製成功', '請打開「技術詳情」，手動選取內容');
    }
  };

  const openIssue = async () => {
    try {
      await api.system.openExternal(NEW_ISSUE_URL);
    } catch {
      notification.error('打不開瀏覽器', NEW_ISSUE_URL);
    }
  };

  return (
    <div className="h-full min-h-[60vh] flex items-center justify-center p-4 overflow-y-auto" role="alert">
      <div className="max-w-2xl w-full bg-bg-dark/90 rounded-lg border border-red-500/30 p-8 shadow-2xl">
        <h1 className="text-2xl font-serif-tc text-red-400 mb-4">「{context}」出了錯，沒辦法顯示</h1>
        <p className="bg-red-900/30 border border-red-500/50 rounded-lg p-4 mb-6 text-gray-300 text-sm font-mono break-words">
          {error.message}
        </p>

        <div className="flex flex-wrap gap-3 mb-6">
          <CosmicButton variant="primary" onClick={resetError}>再試一次</CosmicButton>
          <CosmicButton variant="secondary" onClick={restart}>存好稿子並重新啟動畫面</CosmicButton>
          <CosmicButton variant="secondary" onClick={copyError}>複製錯誤內容</CosmicButton>
          <CosmicButton variant="secondary" onClick={openIssue}>到 GitHub 回報</CosmicButton>
        </div>
        <p className="text-gray-400 text-sm mb-6">
          這裡不會自動送出任何資料。回報時請先複製，再貼到 GitHub；那是公開的頁面，貼上前看一下有沒有不想公開的內容。
        </p>

        <div className="border-t border-gray-700 pt-4">
          <button
            onClick={() => setShowDetails(!showDetails)}
            aria-expanded={showDetails}
            className="text-gray-400 hover:text-white transition-colors text-sm"
          >
            {showDetails ? '隱藏' : '顯示'}技術詳情
          </button>
          {showDetails && (
            <pre className="mt-4 bg-black/30 rounded-lg p-4 max-h-64 overflow-y-auto text-xs text-gray-400 whitespace-pre-wrap font-mono">
              {error.stack}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};

// 簡化版錯誤組件（用於小區域）
interface MiniErrorFallbackProps {
  error: Error;
  resetError: () => void;
  title?: string;
}

export const MiniErrorFallback: React.FC<MiniErrorFallbackProps> = ({ 
  error, 
  resetError, 
  title = '載入失敗' 
}) => {
  return (
    <div className="bg-red-900/20 border border-red-500/30 rounded-lg p-4 text-center">
      <div className="text-red-400 text-2xl mb-2">⚠️</div>
      <h3 className="text-red-400 font-semibold mb-2">{title}</h3>
      <p className="text-gray-400 text-sm mb-3">{error.message}</p>
      <CosmicButton
        size="small"
        variant="secondary"
        onClick={resetError}
      >
        重試
      </CosmicButton>
    </div>
  );
};

export default ErrorFallback;