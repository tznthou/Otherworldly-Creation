import React, { useState } from 'react';
import { Chapter } from '../../api/models';

interface ChapterBatchActionsProps {
  /** 照現在的順序 */
  chapters: Chapter[];
  onReorder: (ids: string[]) => void;
  /** 有得復原時才給 */
  onUndo?: () => void;
}

const SORTS: Array<{ icon: string; label: string; sort: (chapters: Chapter[]) => Chapter[] }> = [
  {
    icon: '🔤',
    label: '按標題排序',
    sort: chapters => [...chapters].sort((a, b) => a.title.localeCompare(b.title, 'zh-TW', { numeric: true })),
  },
  {
    icon: '📅',
    label: '按創建日期排序',
    sort: chapters => [...chapters].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
  },
  { icon: '🔄', label: '反轉章節順序', sort: chapters => [...chapters].reverse() },
];

const ChapterBatchActions: React.FC<ChapterBatchActionsProps> = ({ chapters, onReorder, onUndo }) => {
  const [isOpen, setIsOpen] = useState(false);

  const item = (icon: string, label: string, act: () => void) => (
    <button
      key={label}
      onClick={() => {
        setIsOpen(false);
        act();
      }}
      className="w-full text-left px-3 py-2 hover:bg-bg-dark/80 rounded text-sm flex items-center"
    >
      <span className="mr-2">{icon}</span>
      {label}
    </button>
  );

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="btn-secondary text-sm px-3 py-1 flex items-center"
        title="批次操作"
      >
        <span>⚙️</span>
        <span className="ml-1">批次</span>
      </button>

      {isOpen && (
        <div className="absolute right-0 top-full mt-2 bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg shadow-lg z-10 w-48">
          <div className="p-2">
            {SORTS.map(({ icon, label, sort }) => item(icon, label, () => onReorder(sort(chapters).map(c => c.id))))}
            {onUndo && item('↩️', '復原剛才的排序', onUndo)}
          </div>
        </div>
      )}
    </div>
  );
};

export default ChapterBatchActions;
