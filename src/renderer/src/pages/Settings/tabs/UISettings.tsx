import React from 'react';
import { updateUISettings } from '../../../store/slices/settingsSlice';
import { SettingsComponentProps } from '../types';

const OPTIONS = [
  { key: 'showStatusBar', label: '顯示狀態列', hint: '寫作時在視窗底部顯示字數、行數和游標位置' },
  { key: 'soundEnabled', label: '啟用音效', hint: '手動存檔和跳出通知時播放提示音' },
] as const;

const UISettings: React.FC<SettingsComponentProps> = ({ settings, dispatch }) => (
  <div className="max-w-4xl space-y-6">
    <h2 className="text-2xl font-serif-tc font-bold text-warm-gold">界面設定</h2>

    <div className="bg-bg-light/50 border border-warm-gold/10 rounded-3xl p-6 space-y-4">
      {OPTIONS.map(({ key, label, hint }) => (
        <div key={key} className="flex items-center">
          <input
            type="checkbox"
            id={key}
            checked={settings.ui[key]}
            onChange={(e) => dispatch(updateUISettings({ [key]: e.target.checked }))}
            className="mr-3 w-4 h-4"
            aria-describedby={`${key}-hint`}
          />
          <div className="flex-1">
            <label htmlFor={key} className="text-text-primary font-sans-tc cursor-pointer">{label}</label>
            <p id={`${key}-hint`} className="text-xs text-gray-400 mt-1">{hint}</p>
          </div>
        </div>
      ))}
    </div>
  </div>
);

export default UISettings;
