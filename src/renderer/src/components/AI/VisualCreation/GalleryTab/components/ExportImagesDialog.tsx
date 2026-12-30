import React, { useState } from 'react';
import { api } from '../../../../../api';
import type { ExportImageFormat, ExportReport } from '../../../../../types/illustration';

const FORMATS: Array<{ id: ExportImageFormat; label: string }> = [
  { id: 'original', label: '原本的格式（內容不動）' },
  { id: 'png', label: 'PNG（不失真，檔案較大）' },
  { id: 'jpg', label: 'JPG（檔案較小，透明的地方會變白）' },
  { id: 'webp', label: 'WebP（不失真）' },
];

interface ExportImagesDialogProps {
  imageIds: string[];
  onClose: () => void;
}

const ExportImagesDialog: React.FC<ExportImagesDialogProps> = ({ imageIds, onClose }) => {
  const [format, setFormat] = useState<ExportImageFormat>('original');
  const [quality, setQuality] = useState(90);
  const [isBusy, setIsBusy] = useState(false);
  const [report, setReport] = useState<ExportReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setError(null);
    setReport(null);
    setIsBusy(true);
    try {
      const folder = await api.system.selectDirectory('選擇要存圖片的資料夾');
      if (folder) setReport(await api.illustration.exportImages(imageIds, folder, format, quality));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={isBusy ? undefined : onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="匯出圖片"
        onClick={event => event.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-lg border border-warm-gold/10 bg-bg-dark p-6 shadow-2xl"
      >
        <div>
          <h2 className="text-xl font-serif-tc text-warm-gold">匯出 {imageIds.length} 張圖片</h2>
          <p className="text-sm text-text-secondary">檔名用圖片的名稱。資料夾裡有同名的檔案時會加編號，不會蓋掉。</p>
        </div>

        <div>
          <label htmlFor="export-format" className="mb-1 block text-sm text-text-secondary">格式</label>
          <select
            id="export-format"
            value={format}
            disabled={isBusy}
            onChange={event => setFormat(event.target.value as ExportImageFormat)}
            className="w-full rounded border border-warm-gold/20 bg-bg-dark/80 p-2 text-white"
          >
            {FORMATS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>

        {format === 'jpg' && (
          <div>
            <label htmlFor="export-quality" className="mb-1 block text-sm text-text-secondary">品質 {quality}</label>
            <input
              id="export-quality"
              type="range"
              min={50}
              max={100}
              value={quality}
              disabled={isBusy}
              onChange={event => setQuality(Number(event.target.value))}
              className="w-full"
            />
          </div>
        )}

        {error && <p role="alert" className="text-sm text-red-400">沒有匯出：{error}</p>}
        {report && (
          <div role="status" className="space-y-2 text-sm">
            <p className={report.failed.length > 0 ? 'text-yellow-400' : 'text-green-400'}>
              存好 {report.saved.length} 張{report.failed.length > 0 && `，${report.failed.length} 張沒有存成`}
            </p>
            {report.failed.length > 0 && (
              <ul className="max-h-40 space-y-1 overflow-y-auto text-red-300">
                {report.failed.map(({ name, reason }, index) => <li key={index}>{name}：{reason}</li>)}
              </ul>
            )}
            {report.saved.length > 0 && (
              <button type="button" onClick={() => api.system.showInFolder(report.saved[0]).catch(reason => setError(String(reason)))} className="text-warm-gold underline">
                在資料夾裡看
              </button>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isBusy} className="rounded bg-bg-light px-4 py-2 text-white disabled:opacity-50">
            {report ? '完成' : '取消'}
          </button>
          <button type="button" onClick={start} disabled={isBusy} className="rounded bg-gold-600 px-4 py-2 text-bg-dark hover:bg-gold-700 disabled:opacity-50">
            {isBusy ? '匯出中…' : '選資料夾並匯出'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ExportImagesDialog;
