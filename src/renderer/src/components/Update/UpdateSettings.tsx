import React, { useEffect, useState } from 'react';
import api from '../../api';
import { createLogger } from '../../utils/logger';

const log = createLogger('UpdateSettings');

const RELEASES_URL = 'https://github.com/tznthou/Otherworldly-Creation/releases/latest';

type Result =
  | { kind: 'idle' | 'checking' | 'latest' }
  | { kind: 'found'; version: string }
  | { kind: 'failed'; reason: string };

const UpdateSettings: React.FC = () => {
  const [currentVersion, setCurrentVersion] = useState('');
  const [result, setResult] = useState<Result>({ kind: 'idle' });

  useEffect(() => {
    api.system.getAppVersion().then(setCurrentVersion).catch(error => log.error('讀不到版本:', error));
  }, []);

  const check = async () => {
    setResult({ kind: 'checking' });
    try {
      const { hasUpdate, latestVersion, error } = await api.updates.checkForUpdates();
      if (error) setResult({ kind: 'failed', reason: error });
      else if (hasUpdate && latestVersion) setResult({ kind: 'found', version: latestVersion });
      else setResult({ kind: 'latest' });
    } catch (error) {
      setResult({ kind: 'failed', reason: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-serif-tc font-bold text-warm-gold">更新</h2>
      <div className="bg-bg-light/50 border border-warm-gold/10 rounded-3xl p-6">
        <div className="flex items-center justify-between">
          <p className="text-text-primary">目前版本 {currentVersion && `v${currentVersion}`}</p>
          <button onClick={check} disabled={result.kind === 'checking'} className="btn-primary text-sm disabled:opacity-50">
            {result.kind === 'checking' ? '檢查中…' : '檢查更新'}
          </button>
        </div>
        <div role="status" className="mt-4 text-sm">
          {result.kind === 'latest' && <p className="text-green-400">已經是最新版本</p>}
          {result.kind === 'failed' && <p className="text-red-400">沒有查到：{result.reason}</p>}
          {result.kind === 'found' && (
            <div className="flex items-center justify-between">
              <p className="text-warm-gold">有新版本 v{result.version}</p>
              <button onClick={() => api.system.openExternal(RELEASES_URL)} className="btn-secondary text-sm">
                到下載頁
              </button>
            </div>
          )}
        </div>
        <p className="mt-4 text-xs text-gray-400">只有按下按鈕時才會連到 GitHub 查詢，不會自動檢查或下載。</p>
      </div>
    </div>
  );
};

export default UpdateSettings;
