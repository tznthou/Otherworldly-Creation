import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../../api';
import type { DeletedImageInfo, DeleteIllustrationResponse } from '../../../../../api/types';
import { formatDateTime } from '../../../../../utils/dateUtils';
import { SafeImage } from '../../../../UI/SafeImage';
import ConfirmDialog from '../../../../UI/ConfirmDialog';

interface TrashPanelProps {
  projectId: string;
  onClose: () => void;
  onChanged: () => void;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const TrashPanel: React.FC<TrashPanelProps> = ({ projectId, onClose, onChanged }) => {
  const [items, setItems] = useState<DeletedImageInfo[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await api.illustration.getDeletedIllustrations(projectId));
    } catch (error) {
      setMessage({ ok: false, text: `讀取垃圾桶失敗：${errorText(error)}` });
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (action: () => Promise<DeleteIllustrationResponse>) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await action();
      setMessage({ ok: result.failedCount === 0, text: result.message ?? '' });
      setSelected(new Set(result.failedImageIds));
      if (result.deletedCount > 0) onChanged();
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) });
    } finally {
      await load();
      setBusy(false);
    }
  };

  const toggle = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const ids = Array.from(selected);
  const allSelected = !!items?.length && selected.size === items.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label="垃圾桶"
        className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-lg border border-warm-gold/10 bg-bg-dark shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-warm-gold/10 p-4">
          <h2 className="text-xl font-serif-tc text-warm-gold">垃圾桶</h2>
          <button onClick={onClose} aria-label="關閉" className="px-2 text-text-secondary hover:text-white">
            ✕
          </button>
        </div>

        {message && (
          <p role="status" className={`px-4 pt-4 text-sm ${message.ok ? 'text-green-400' : 'text-red-400'}`}>
            {message.text}
          </p>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          {items === null && !message && <p className="text-text-secondary">載入中...</p>}
          {items?.length === 0 && <p className="py-12 text-center text-text-secondary">垃圾桶是空的</p>}
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {items?.map(item => (
              <li key={item.id}>
                <label
                  className={`block cursor-pointer overflow-hidden rounded-lg border ${
                    selected.has(item.id) ? 'border-warm-gold' : 'border-warm-gold/10'
                  }`}
                >
                  <div className="h-32 bg-black/30">
                    {item.can_restore ? (
                      <SafeImage
                        localFilePath={item.file_path ?? undefined}
                        alt={item.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-text-secondary">
                        圖片檔案已不存在
                      </div>
                    )}
                  </div>
                  <div className="flex items-start gap-2 p-2 text-xs">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={selected.has(item.id)}
                      onChange={() => toggle(item.id)}
                      disabled={busy}
                      aria-label={item.name}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-white">{item.name}</div>
                      <div className="text-text-secondary">{formatDateTime(item.deleted_at)}</div>
                      {item.deleted_reason && (
                        <div className="truncate text-text-secondary">{item.deleted_reason}</div>
                      )}
                    </div>
                  </div>
                </label>
              </li>
            ))}
          </ul>
        </div>

        {!!items?.length && (
          <div className="flex items-center justify-between border-t border-warm-gold/10 p-4">
            <button
              className="text-sm text-text-secondary hover:text-white"
              disabled={busy}
              onClick={() => setSelected(allSelected ? new Set() : new Set(items.map(i => i.id)))}
            >
              {allSelected ? '取消全選' : '全選'}
            </button>
            <div className="flex gap-3">
              <button
                className="rounded bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"
                disabled={busy || ids.length === 0}
                onClick={() => setConfirming(true)}
              >
                永久刪除
              </button>
              <button
                className="btn-primary text-sm disabled:opacity-50"
                disabled={busy || ids.length === 0}
                onClick={() => run(() => api.illustration.restoreIllustrations(ids))}
              >
                還原 ({ids.length})
              </button>
            </div>
          </div>
        )}

        <ConfirmDialog
          isOpen={confirming}
          title="永久刪除"
          message={`要永久刪除這 ${ids.length} 張圖片嗎？圖片檔案會從硬碟移除，無法復原。`}
          confirmText="永久刪除"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            run(() =>
              api.illustration.deleteIllustrations({
                imageIds: ids,
                deleteType: 'permanent',
                preserveMetadata: false,
              })
            );
          }}
        />
      </div>
    </div>
  );
};

export default TrashPanel;
