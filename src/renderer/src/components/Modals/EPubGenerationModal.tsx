import React, { useState } from 'react';
import { api } from '../../api';
import type { EPubGenerationOptions } from '../../api/models';
import ExportBookDialog, { fieldClass } from './ExportBookDialog';

const FONTS = {
  embedded: { label: '思源宋體，附在書裡（多約 4 MB，每台裝置都一樣）', embed_font: true, font_family: 'Noto Serif TC' },
  jhenghei: { label: '微軟正黑體（讀者用 Windows 才有）', embed_font: false, font_family: 'Microsoft JhengHei' },
  pingfang: { label: '蘋方體（讀者用 Apple 裝置才有）', embed_font: false, font_family: 'PingFang TC' },
};

const EPubGenerationModal: React.FC = () => {
  const [font, setFont] = useState<keyof typeof FONTS>('embedded');
  const [options, setOptions] = useState<Omit<EPubGenerationOptions, 'embed_font' | 'font_family'>>({
    include_cover: true,
    author: '',
    include_illustrations: true,
  });
  const change = (changes: Partial<typeof options>) => setOptions(previous => ({ ...previous, ...changes }));

  const exportBook = (projectId: string) => {
    const { embed_font, font_family } = FONTS[font];
    return api.epub.generate(projectId, { ...options, embed_font, font_family });
  };

  return (
    <ExportBookDialog
      modal="epubGeneration"
      format="EPUB"
      title="次元物語・零式記錄"
      icon="Sparkles"
      action="展開虛數空間"
      exportBook={exportBook}
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-gray-300">
        <label className="md:col-span-2">
          字型
          <select value={font} onChange={e => setFont(e.target.value as keyof typeof FONTS)} className={`${fieldClass} mt-1`}>
            {Object.entries(FONTS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="md:col-span-2">
          作者名稱（可選）
          <input
            type="text"
            value={options.author}
            onChange={e => change({ author: e.target.value })}
            placeholder="留空將使用「創世紀元用戶」"
            className={`${fieldClass} mt-1`}
          />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={options.include_cover} onChange={e => change({ include_cover: e.target.checked })} />
          加上封面頁
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={options.include_illustrations}
            onChange={e => change({ include_illustrations: e.target.checked })}
          />
          放入這本作品的插畫（集中放在第一章前面）
        </label>
      </div>
    </ExportBookDialog>
  );
};

export default EPubGenerationModal;
