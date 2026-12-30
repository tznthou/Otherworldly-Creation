import React, { useCallback, useEffect, useState } from 'react';
import { BACKUP_LIMITS, updateBackupSettings } from '../../../store/slices/settingsSlice';
import { openModal } from '../../../store/slices/uiSlice';
import { SettingsComponentProps } from '../types';
import ImportOldBackup from '../../../components/Backup/ImportOldBackup';
import AutoBackupIndicator from '../../../components/UI/AutoBackupIndicator';
import { AutoBackupService } from '../../../services/autoBackupService';
import api from '../../../api';
import { createLogger } from '../../../utils/logger';

const log = createLogger('BackupSettings');

type ManualBackupState =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'done'; path: string }
  | { kind: 'failed'; message: string };

interface NumberFieldProps {
  id: string;
  label: string;
  unit: string;
  value: number;
  limits: { min: number; max: number };
  onChange: (value: number) => void;
}

/** 打字途中會經過空白和不合範圍的數字，那些不能存進設定 */
const NumberField: React.FC<NumberFieldProps> = ({ id, label, unit, value, limits: { min, max }, onChange }) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div>
      <label htmlFor={id} className="block text-gray-300 mb-2">{label}（{min}–{max} {unit}）</label>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        value={draft ?? value}
        onChange={(e) => {
          setDraft(e.target.value);
          const typed = Number(e.target.value);
          if (Number.isInteger(typed) && typed >= min && typed <= max) onChange(typed);
        }}
        onBlur={() => setDraft(null)}
        className="w-32 bg-bg-dark/80 border border-warm-gold/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-gold-500"
      />
    </div>
  );
};

const BackupSettings: React.FC<SettingsComponentProps> = ({ settings, dispatch }) => {
  const [defaultBackupDir, setDefaultBackupDir] = useState('');
  const [manualBackup, setManualBackup] = useState<ManualBackupState>({ kind: 'idle' });

  // 沒有自訂位置時，讓使用者看得到備份實際會落在哪
  useEffect(() => {
    api.database
      .getDefaultBackupDir()
      .then(setDefaultBackupDir)
      .catch(error => log.error('無法取得預設備份目錄:', error));
  }, []);

  const handleBrowseBackupLocation = useCallback(async () => {
    try {
      const selected = await api.system.selectDirectory('選擇備份資料夾');
      if (selected) {
        dispatch(updateBackupSettings({ backupLocation: selected }));
      }
    } catch (error) {
      log.error('選擇備份資料夾失敗:', error);
    }
  }, [dispatch]);

  const handleBackupNow = useCallback(async () => {
    setManualBackup({ kind: 'running' });
    try {
      const path = await AutoBackupService.triggerManualBackup();
      setManualBackup({ kind: 'done', path });
    } catch (error) {
      const message = error instanceof Error ? error.message : '備份失敗';
      log.error('立即備份失敗:', error);
      setManualBackup({ kind: 'failed', message });
    }
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-serif-tc text-warm-gold">備份設定</h2>
        <button onClick={() => dispatch(openModal('backupManager'))} className="btn-primary text-sm">
          另存備份或還原
        </button>
      </div>
      
      <div className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg p-6">
        <h3 className="text-lg font-medium text-warm-gold mb-4">自動備份</h3>
        <div className="space-y-4">
          <div className="flex items-center">
            <input
              type="checkbox"
              id="autoBackup"
              checked={settings.backup.autoBackup}
              onChange={(e) => dispatch(updateBackupSettings({ autoBackup: e.target.checked }))}
              className="mr-3 w-4 h-4 text-warm-gold bg-bg-dark/80 border-warm-gold/10 rounded focus:ring-gold-500"
            />
            <label htmlFor="autoBackup" className="text-gray-300">啟用自動備份</label>
          </div>
          
          {settings.backup.autoBackup && (
            <>
              <NumberField
                id="backupInterval"
                label="備份間隔"
                unit="小時"
                value={settings.backup.backupInterval}
                limits={BACKUP_LIMITS.backupInterval}
                onChange={(backupInterval) => dispatch(updateBackupSettings({ backupInterval }))}
              />

              <NumberField
                id="maxBackupFiles"
                label="最多保留"
                unit="份"
                value={settings.backup.maxBackupFiles}
                limits={BACKUP_LIMITS.maxBackupFiles}
                onChange={(maxBackupFiles) => dispatch(updateBackupSettings({ maxBackupFiles }))}
              />

              <div>
                <label className="block text-gray-300 mb-2">備份位置</label>
                <div className="flex space-x-2">
                  <input
                    type="text"
                    value={settings.backup.backupLocation}
                    placeholder={defaultBackupDir ? `預設：${defaultBackupDir}` : '使用預設資料夾'}
                    className="flex-1 bg-bg-dark/80 border border-warm-gold/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-gold-500"
                    readOnly
                  />
                  <button className="btn-secondary" onClick={handleBrowseBackupLocation}>
                    瀏覽
                  </button>
                  {settings.backup.backupLocation && (
                    <button
                      className="btn-secondary"
                      onClick={() => dispatch(updateBackupSettings({ backupLocation: '' }))}
                    >
                      改回預設
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      
      <div className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-medium text-warm-gold">備份狀態</h3>
          <button
            onClick={handleBackupNow}
            disabled={manualBackup.kind === 'running'}
            className="btn-secondary text-sm disabled:opacity-50"
          >
            {manualBackup.kind === 'running' ? '備份中…' : '立即備份'}
          </button>
        </div>
        <AutoBackupIndicator size="medium" />
        {manualBackup.kind === 'done' && (
          <p className="mt-3 text-sm text-green-400 break-all">
            已備份至 {manualBackup.path}
          </p>
        )}
        {manualBackup.kind === 'failed' && (
          <p className="mt-3 text-sm text-red-400">備份失敗：{manualBackup.message}</p>
        )}
      </div>
      
      <ImportOldBackup />
    </div>
  );
};

export default BackupSettings;
