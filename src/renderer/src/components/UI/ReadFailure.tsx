import React from 'react';

interface ReadFailureProps {
  title: string;
  reason: string;
  onRetry: () => void;
  children?: React.ReactNode;
}

/** 資料讀不到時用這個。顯示成「0」或「還沒有」，會讓人以為稿子不見了 */
const ReadFailure: React.FC<ReadFailureProps> = ({ title, reason, onRetry, children }) => (
  <div role="alert" className="rounded-2xl border border-red-500/40 bg-red-900/20 p-6">
    <h2 className="text-lg font-bold text-red-300">{title}</h2>
    <p className="mt-2 break-words text-text-primary">{reason}</p>
    <p className="mt-1 text-sm text-text-secondary">程式沒有刪除任何東西。</p>
    <div className="mt-4 flex gap-3">
      <button type="button" className="btn-primary" onClick={onRetry}>重新讀取</button>
      {children}
    </div>
  </div>
);

export default ReadFailure;
