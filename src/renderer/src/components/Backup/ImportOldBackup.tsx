import React, { useState } from 'react';
import { useAppDispatch } from '../../hooks/redux';
import { fetchProjects } from '../../store/slices/projectsSlice';
import { importOldBackup, ImportResult, readOldBackup } from '../../services/oldBackup';

type State = { kind: 'idle' | 'running' | 'unreadable' } | { kind: 'done'; result: ImportResult };

const ImportOldBackup: React.FC = () => {
  const dispatch = useAppDispatch();
  const [state, setState] = useState<State>({ kind: 'idle' });

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setState({ kind: 'running' });
    const backup = readOldBackup(await file.text().catch(() => ''));
    input.value = '';
    if (!backup) {
      setState({ kind: 'unreadable' });
      return;
    }
    const result = await importOldBackup(backup);
    setState({ kind: 'done', result });
    if (result.added.length > 0) dispatch(fetchProjects());
  };

  return (
    <div className="bg-bg-light/50 border border-warm-gold/10 rounded-lg p-6">
      <h3 className="text-lg font-medium text-warm-gold mb-2">匯入舊版備份</h3>
      <p className="text-sm text-gray-400 mb-4">
        舊版存下的 .gcbackup 檔可以從這裡加回來。每本書都會當成新書加入，不會動到現有的作品。
      </p>
      <label className={`btn-secondary text-sm inline-block ${state.kind === 'running' ? 'opacity-50' : 'cursor-pointer'}`}>
        {state.kind === 'running' ? '匯入中…' : '選擇舊備份檔'}
        <input
          type="file"
          accept=".gcbackup,.json"
          onChange={handleFile}
          disabled={state.kind === 'running'}
          className="sr-only"
        />
      </label>
      <div role="status" className="mt-3 text-sm space-y-1">
        {state.kind === 'unreadable' && <p className="text-red-400">這不是舊版備份檔，沒有匯入任何東西</p>}
        {state.kind === 'done' && state.result.added.length > 0 && (
          <p className="text-green-400">已加入 {state.result.added.length} 本書：{state.result.added.join('、')}</p>
        )}
        {state.kind === 'done' && state.result.failed.map(({ name, reason }) => (
          <p key={name} className="text-red-400">「{name}」沒有加入：{reason}</p>
        ))}
      </div>
    </div>
  );
};

export default ImportOldBackup;
