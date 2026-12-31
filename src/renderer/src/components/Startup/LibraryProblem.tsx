import React, { useState } from 'react';
import api from '../../api';
import type { DatabaseProblem } from '../../api/models';
import { useRestoreBackup, type BackupMessage } from '../../hooks/useRestoreBackup';
import ConfirmDialog from '../UI/ConfirmDialog';
import RestoreCompleteDialog from '../UI/RestoreCompleteDialog';

interface LibraryProblemProps {
  problem: DatabaseProblem;
  onRetry: () => Promise<void>;
}

const LibraryProblem: React.FC<LibraryProblemProps> = ({ problem, onRetry }) => {
  const [message, setMessage] = useState<BackupMessage | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const { chosen, isRestoring, result, choose, restore, cancel } = useRestoreBackup(setMessage);
  const isBusy = isRetrying || isRestoring;
  const { damaged, in_use, reason, detail, path, backup_dir } = problem;

  const retry = async () => {
    setIsRetrying(true);
    setMessage(null);
    await onRetry();
    setIsRetrying(false);
    setMessage({ type: 'error', text: '又試了一次，還是打不開。' });
  };

  const showFile = () => {
    api.system.showInFolder(path).catch((error: Error) => setMessage({ type: 'error', text: error.message }));
  };

  if (result) return <RestoreCompleteDialog result={result} />;

  return (
    <main className="h-screen overflow-y-auto bg-bg-dark p-8 text-white">
      <div className="mx-auto max-w-2xl space-y-6">
        <h1 className="text-2xl font-serif-tc text-warm-gold">打不開你的作品</h1>

        <p className="leading-relaxed text-gray-200">
          {reason}。程式停在這裡，沒有刪除任何東西。
          {damaged
            ? '請選一份最近的備份還原，壞掉的那份會另外收好，不會刪除。'
            : '處理好之後按「再試一次」。'}
        </p>

        {path && (
          <dl className="space-y-4 rounded-xl border border-warm-gold/20 bg-bg-light/50 p-6 text-sm">
            <div>
              <dt className="mb-1 text-gray-400">作品存放的檔案</dt>
              <dd className="select-text break-all text-gray-200">{path}</dd>
              <button onClick={showFile} className="mt-2 text-warm-gold underline">打開所在的資料夾</button>
            </div>
            <div>
              <dt className="mb-1 text-gray-400">自動備份的預設資料夾</dt>
              <dd className="select-text break-all text-gray-200">{backup_dir}</dd>
            </div>
          </dl>
        )}

        {damaged && (
          <p className="text-sm leading-relaxed text-gray-300">
            沒有備份的話，請把這個檔案留著，裡面可能還有救得回來的章節。把它和旁邊同名、結尾是 -wal 的檔案（有的話）一起移到別的資料夾，再開一次，程式會從空的書庫開始。
          </p>
        )}

        {message && (
          <p role="status" className={`text-sm ${message.type === 'error' ? 'text-red-400' : 'text-warm-gold'}`}>
            {message.text}
          </p>
        )}

        <div className="flex gap-3">
          {!in_use && (
            <button
              onClick={choose}
              disabled={isBusy}
              className={`${damaged ? 'btn-primary' : 'btn-secondary'} disabled:opacity-50`}
            >
              從備份還原
            </button>
          )}
          <button
            onClick={retry}
            disabled={isBusy}
            className={`${damaged ? 'btn-secondary' : 'btn-primary'} disabled:opacity-50`}
          >
            再試一次
          </button>
        </div>

        {detail && (
          <p className="select-text break-words text-xs text-gray-400">錯誤訊息，回報問題時請附上：{detail}</p>
        )}
      </div>

      <ConfirmDialog
        isOpen={chosen !== null}
        title="用備份取代打不開的資料"
        message={`作品會換成這份備份的內容：${chosen}。打不開的那份會另外收好，不會刪除。`}
        confirmText="還原"
        onCancel={cancel}
        onConfirm={restore}
      />
    </main>
  );
};

export default LibraryProblem;
