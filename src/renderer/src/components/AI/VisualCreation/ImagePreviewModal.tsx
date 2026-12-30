import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../../api';
import { useAppDispatch, useAppSelector } from '../../../hooks/redux';
import { addNotification } from '../../../store/slices/notificationSlice';
import { draftsHandled, setPreviewOpen } from '../../../store/slices/visualCreationSlice';
import { serviceName } from '../../../utils/illustrationLabels';
import { illustrationName } from '../../../utils/illustrationName';
import { SafeImage } from '../../UI/SafeImage';

/** 畫好的圖先在這裡看過，採用的才會放進電子書 */
const ImagePreviewModal: React.FC = () => {
  const dispatch = useAppDispatch();
  const { drafts, isPreviewOpen } = useAppSelector(state => state.visualCreation);
  const [index, setIndex] = useState(0);
  // 記不要的，新畫好的圖才會預設勾著
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [isBusy, setIsBusy] = useState(false);

  const shown = drafts[Math.min(index, drafts.length - 1)];
  const checkedIds = drafts.filter(({ id }) => !unchecked.has(id)).map(({ id }) => id);

  const close = useCallback(() => dispatch(setPreviewOpen(false)), [dispatch]);
  const step = useCallback((by: number) => {
    setIndex(current => (Math.min(current, drafts.length - 1) + by + drafts.length) % drafts.length);
  }, [drafts.length]);

  useEffect(() => {
    if (!isPreviewOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowLeft') step(-1);
      if (event.key === 'ArrowRight') step(1);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isPreviewOpen, close, step]);

  if (!isPreviewOpen || !shown) return null;

  const toggle = (id: string) => setUnchecked(previous => {
    const next = new Set(previous);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const handle = async (work: () => Promise<{ done: string[]; title: string; problem?: string }>, failure: string) => {
    setIsBusy(true);
    try {
      const { done, title, problem } = await work();
      dispatch(draftsHandled(done));
      dispatch(addNotification(problem
        ? { type: 'error', title: failure, message: problem, duration: 0 }
        : { type: 'success', title, message: '' }));
    } catch (error) {
      dispatch(addNotification({
        type: 'error', title: failure, message: error instanceof Error ? error.message : String(error), duration: 0,
      }));
    } finally {
      setIsBusy(false);
    }
  };

  const adopt = () => handle(async () => {
    const done = await api.illustration.adopt(checkedIds);
    const missed = checkedIds.length - done.length;
    return {
      done,
      title: `已採用 ${done.length} 張，匯出電子書時會放進去`,
      problem: missed > 0 ? `採用了 ${done.length} 張，另外 ${missed} 張已經不是草稿，請到圖庫確認` : undefined,
    };
  }, '有草稿沒有採用');

  const discard = () => handle(async () => {
    const result = await api.illustration.deleteIllustrations({ imageIds: checkedIds, deleteType: 'soft' });
    return {
      done: result.deletedImageIds,
      title: `已把 ${result.deletedCount} 張移到垃圾桶`,
      problem: result.failedCount > 0 ? result.message ?? `${result.failedCount} 張還留著` : undefined,
    };
  }, '有草稿沒有丟掉');

  return createPortal(
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 p-6">
      <div role="dialog" aria-modal="true" aria-label="看草稿" className="flex h-full w-full max-w-6xl flex-col rounded-xl border border-warm-gold/10 bg-bg-dark shadow-xl">
        <header className="flex items-center justify-between border-b border-warm-gold/10 p-4">
          <h2 className="text-xl font-serif-tc text-warm-gold">草稿 {drafts.indexOf(shown) + 1} / {drafts.length}</h2>
          <button type="button" onClick={close} aria-label="關閉" className="px-2 text-xl text-text-secondary hover:text-white">✕</button>
        </header>

        <div className="relative min-h-0 flex-1 bg-black/20 p-4">
          <SafeImage
            key={shown.id}
            localFilePath={shown.full_path || shown.image_path || undefined}
            alt={illustrationName(shown)}
            className="h-full w-full object-contain"
          />
          {drafts.length > 1 && (
            <>
              <button type="button" aria-label="上一張" onClick={() => step(-1)} className="absolute left-4 top-1/2 rounded-full bg-black/60 px-3 py-2 text-white hover:bg-black">←</button>
              <button type="button" aria-label="下一張" onClick={() => step(1)} className="absolute right-4 top-1/2 rounded-full bg-black/60 px-3 py-2 text-white hover:bg-black">→</button>
            </>
          )}
        </div>

        <div className="space-y-3 border-t border-warm-gold/10 p-4">
          <p className="line-clamp-2 text-sm text-white">{illustrationName(shown)}</p>
          <p className="text-xs text-text-secondary">
            {serviceName(shown.provider)}・{shown.model}・{shown.width}×{shown.height}
          </p>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {drafts.map((draft, position) => (
              <li key={draft.id} className={`flex-shrink-0 rounded border p-1 ${draft.id === shown.id ? 'border-warm-gold' : 'border-warm-gold/10'}`}>
                <button type="button" aria-label={`看大圖：${illustrationName(draft)}`} onClick={() => setIndex(position)} className="block">
                  <SafeImage localFilePath={draft.full_path || draft.image_path || undefined} alt="" className="h-16 w-16 object-cover" />
                </button>
                <label className="flex items-center justify-center gap-1 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    aria-label={`勾選 ${illustrationName(draft)}`}
                    checked={!unchecked.has(draft.id)}
                    onChange={() => toggle(draft.id)}
                  />
                  勾選
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={adopt} disabled={isBusy || checkedIds.length === 0} className="rounded-lg bg-gold-600 px-4 py-2 text-bg-dark hover:bg-gold-700 disabled:opacity-50">
              採用勾選的 {checkedIds.length} 張
            </button>
            <button type="button" onClick={discard} disabled={isBusy || checkedIds.length === 0} className="rounded-lg bg-bg-light px-4 py-2 text-white hover:bg-bg-light/70 disabled:opacity-50">
              把勾選的丟到垃圾桶
            </button>
            <span className="text-xs text-text-secondary">直接關閉也沒關係，草稿會留著。採用的圖才會放進電子書。</span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ImagePreviewModal;
