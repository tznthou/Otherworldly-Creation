import React, { useState } from 'react';
import { api } from '../../api';
import type { PDFGenerationOptions } from '../../api/models';
import ExportBookDialog, { fieldClass } from './ExportBookDialog';

const PDFGenerationModal: React.FC = () => {
  const [options, setOptions] = useState<PDFGenerationOptions>({
    page_size: 'A4',
    font_size: 12,
    include_cover: true,
    author: '',
    chapter_break: 'new_page',
    illustrations: 'chapter_start',
  });
  const change = (changes: Partial<PDFGenerationOptions>) => setOptions(previous => ({ ...previous, ...changes }));

  return (
    <ExportBookDialog
      modal="pdfGeneration"
      format="PDF"
      title="絕對文書・完全具現化"
      icon="DocumentText"
      action="真理銘刻"
      exportBook={projectId => api.pdf.generate(projectId, options)}
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-gray-300">
        <label>
          頁面大小
          <select
            value={options.page_size}
            onChange={e => change({ page_size: e.target.value as PDFGenerationOptions['page_size'] })}
            className={`${fieldClass} mt-1`}
          >
            <option value="A4">A4 (210×297mm)</option>
            <option value="Letter">Letter (8.5×11in)</option>
            <option value="Legal">Legal (8.5×14in)</option>
          </select>
        </label>
        <label>
          字體大小（8 到 24）
          <input
            type="number"
            min="8"
            max="24"
            value={options.font_size || ''}
            onChange={e => change({ font_size: Number(e.target.value) })}
            className={`${fieldClass} mt-1`}
          />
        </label>
        <label>
          章節分頁
          <select
            value={options.chapter_break}
            onChange={e => change({ chapter_break: e.target.value as PDFGenerationOptions['chapter_break'] })}
            className={`${fieldClass} mt-1`}
          >
            <option value="new_page">每章從新的一頁開始</option>
            <option value="spaced">不換頁，章節之間留空</option>
            <option value="continuous">不換頁，緊接著排</option>
          </select>
        </label>
        <label>
          插畫位置
          <select
            value={options.illustrations}
            onChange={e => change({ illustrations: e.target.value as PDFGenerationOptions['illustrations'] })}
            className={`${fieldClass} mt-1`}
          >
            <option value="chapter_start">每章開頭放一張，其餘放書末</option>
            <option value="chapter_end">每章結尾放一張，其餘放書末</option>
            <option value="gallery">全部放在書末</option>
            <option value="none">不放插畫</option>
          </select>
        </label>
        <label className="md:col-span-2">
          作者名稱（可選）
          <input
            type="text"
            value={options.author}
            onChange={e => change({ author: e.target.value })}
            placeholder="會印在封面，留空就不印"
            className={`${fieldClass} mt-1`}
          />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={options.include_cover} onChange={e => change({ include_cover: e.target.checked })} />
          加上封面頁
        </label>
      </div>
      <p className="mt-4 text-xs text-gray-400">需要這台電腦裝有 Google Chrome 或 Microsoft Edge。</p>
    </ExportBookDialog>
  );
};

export default PDFGenerationModal;
