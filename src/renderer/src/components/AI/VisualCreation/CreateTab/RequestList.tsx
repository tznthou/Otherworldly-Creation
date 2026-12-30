import React from 'react';
import { useAppDispatch } from '../../../../hooks/redux';
import { removeRequest, type DrawingRequest } from '../../../../store/slices/visualCreationSlice';

const LABELS: Record<DrawingRequest['status'], string> = {
  ready: '等著畫',
  drawing: '正在畫',
  waiting: '服務要求休息',
  failed: '沒有畫成',
};

const RequestList: React.FC<{ requests: DrawingRequest[] }> = ({ requests }) => {
  const dispatch = useAppDispatch();
  return (
    <ul className="space-y-2">
      {requests.map(({ id, description, status, secondsLeft, error }) => {
        const isBusy = status === 'drawing' || status === 'waiting';
        return (
          <li key={id} aria-label={`${LABELS[status]}：${description}`} className="flex items-start gap-3 rounded border border-warm-gold/10 bg-bg-dark/80 p-3">
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm text-white">{description}</p>
              <p className={`text-xs ${status === 'failed' ? 'text-red-400' : 'text-text-secondary'}`}>
                {LABELS[status]}{status === 'waiting' && `，再 ${secondsLeft} 秒自動繼續`}
              </p>
              {error && <p role="alert" className="mt-1 text-xs text-red-300">{error}</p>}
            </div>
            <button
              type="button"
              aria-label={`移除：${description}`}
              disabled={isBusy}
              onClick={() => dispatch(removeRequest(id))}
              className="px-2 text-text-secondary hover:text-white disabled:opacity-30"
            >
              ✕
            </button>
          </li>
        );
      })}
    </ul>
  );
};

export default RequestList;
