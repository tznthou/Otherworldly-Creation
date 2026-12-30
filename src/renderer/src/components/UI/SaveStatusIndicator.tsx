import React from 'react';
import { useAppSelector } from '../../hooks/redux';

const ICONS = {
  saving: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
  unsaved: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
  saved: 'M5 13l4 4L19 7',
  error: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z',
};

const COLORS = {
  saving: 'text-warm-gold',
  unsaved: 'text-yellow-500',
  saved: 'text-green-500',
  error: 'text-red-500',
};

const SaveStatusIndicator: React.FC = () => {
  const { saving, saveError, lastSaved, unsaved } = useAppSelector(state => state.chapters);
  const status = saveError ? 'error'
    : saving ? 'saving'
    : Object.keys(unsaved).length > 0 ? 'unsaved'
    : lastSaved ? 'saved' : null;
  if (!status) return null;

  const text = {
    error: `還沒存進去：${saveError}`,
    saving: '儲存中...',
    unsaved: '有未儲存的變更',
    saved: `已儲存 ${lastSaved && new Date(lastSaved).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`,
  }[status];

  return (
    <div role="status" title={text} className={`flex items-center space-x-2 text-xs ${COLORS[status]}`}>
      <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={ICONS[status]} />
      </svg>
      <span className="truncate">{text}</span>
    </div>
  );
};

export default SaveStatusIndicator;
