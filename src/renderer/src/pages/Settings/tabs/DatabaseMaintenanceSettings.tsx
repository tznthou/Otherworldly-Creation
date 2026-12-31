import React, { useCallback, useEffect, useState } from 'react';
import api from '../../../api';
import type { DatabaseHealth } from '../../../api/models';
import { useAppDispatch } from '../../../hooks/redux';
import { openModal } from '../../../store/slices/uiSlice';
import { formatFileSize } from '../../../utils/format';

type Task = 'checking' | 'tidying';

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const headingFor = (health: DatabaseHealth | null, busy: Task | null) => {
  if (!health) return busy ? '檢查中…' : '檢查失敗';
  return health.issues.length === 0 ? '資料庫正常' : `有 ${health.issues.length} 個地方要處理`;
};

const DatabaseMaintenanceSettings: React.FC = () => {
  const dispatch = useAppDispatch();
  const [health, setHealth] = useState<DatabaseHealth | null>(null);
  const [busy, setBusy] = useState<Task | null>('checking');
  const [failure, setFailure] = useState<string | null>(null);
  const [tidied, setTidied] = useState<string | null>(null);

  const check = useCallback(async () => {
    setBusy('checking');
    setFailure(null);
    try {
      setHealth(await api.database.healthCheck());
    } catch (error) {
      setHealth(null);
      setFailure(reasonOf(error));
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const recheck = () => {
    setTidied(null);
    void check();
  };

  const tidy = async () => {
    setBusy('tidying');
    setFailure(null);
    setTidied(null);
    try {
      const freed = await api.database.runMaintenance();
      setTidied(freed > 0 ? `整理好了，收回 ${formatFileSize(freed)}` : '整理好了，沒有多餘的空間可以收回');
      await check();
    } catch (error) {
      setFailure(reasonOf(error));
      setBusy(null);
    }
  };

  const count = (value: number | null) => (value === null ? '讀不到' : String(value));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-serif-tc text-warm-gold">資料庫維護</h2>
        <button onClick={() => dispatch(openModal('backupManager'))} className="btn-primary text-sm">
          另存備份或還原
        </button>
      </div>

      <section className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-lg font-medium text-text-primary">{headingFor(health, busy)}</h3>
          <button onClick={recheck} disabled={busy !== null} className="btn-secondary text-sm disabled:opacity-50 disabled:cursor-not-allowed">
            重新檢查
          </button>
        </div>

        {failure && <p role="alert" className="text-sm text-red-400 whitespace-pre-line">{failure}</p>}
        {tidied && <p role="status" className="text-sm text-green-400">{tidied}</p>}

        {health && (
          <>
            {health.issues.length > 0 && (
              <ul className="space-y-3">
                {health.issues.map(({ description, suggestion }) => (
                  <li key={description} className="rounded-lg border border-orange-400/40 bg-orange-400/10 p-4">
                    <p className="text-text-primary whitespace-pre-line">{description}</p>
                    <p className="mt-1 text-sm text-text-secondary">{suggestion}</p>
                  </li>
                ))}
              </ul>
            )}

            <dl className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                ['作品', count(health.projects)],
                ['章節', count(health.chapters)],
                ['角色', count(health.characters)],
                ['佔用空間', formatFileSize(health.size)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-bg-light/40 p-3">
                  <dt className="text-sm text-text-secondary">{label}</dt>
                  <dd className="text-xl font-semibold text-text-primary">{value}</dd>
                </div>
              ))}
            </dl>

            <p className="text-sm text-text-secondary">
              檔案位置：<span className="font-mono break-all">{health.path}</span>
            </p>
          </>
        )}
      </section>

      <section className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg p-6 space-y-4">
        <h3 className="text-lg font-medium text-text-primary">整理</h3>
        <p className="text-sm text-text-secondary">
          重建索引，收回刪掉的內容佔用的空間。作品內容不會變動。
          {health && health.reclaimable > 0 && `目前刪掉的內容還佔著 ${formatFileSize(health.reclaimable)}。`}
        </p>
        <button onClick={tidy} disabled={busy !== null} className="btn-secondary disabled:opacity-50 disabled:cursor-not-allowed">
          {busy === 'tidying' ? '整理中…' : '整理資料庫'}
        </button>
      </section>
    </div>
  );
};

export default DatabaseMaintenanceSettings;
