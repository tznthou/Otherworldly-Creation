import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api';
import type { DatabaseProblem } from '../../api/models';
import LibraryProblem from './LibraryProblem';

/** 主程式一掛上就會讀寫資料庫，所以先確認打得開；打不開就停在說明畫面 */
const StartupGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<'checking' | 'ready' | DatabaseProblem>('checking');

  const open = useCallback(async () => {
    const problem = await api.database.open().catch((error: Error): DatabaseProblem => (
      { damaged: false, in_use: false, reason: error.message, detail: '', path: '', backup_dir: '' }
    ));
    setState(problem ?? 'ready');
  }, []);

  useEffect(() => { void open(); }, [open]);

  useEffect(() => {
    if (state !== 'checking') document.getElementById('loading')?.remove();
  }, [state]);

  if (state === 'checking') return null;
  if (state === 'ready') return <>{children}</>;
  return <LibraryProblem problem={state} onRetry={open} />;
};

export default StartupGate;
