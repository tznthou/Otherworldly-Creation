import React from 'react';

interface RestoreCompleteDialogProps {
  safetyCopyPath: string;
}

/**
 * 還原完成後的唯一出口是重新載入：畫面上還是還原前的內容，
 * 讓使用者繼續操作會把舊資料寫回剛還原的資料庫。
 */
const RestoreCompleteDialog: React.FC<RestoreCompleteDialogProps> = ({ safetyCopyPath }) => (
  <div
    role="alertdialog"
    aria-label="還原完成"
    className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/80 p-4"
  >
    <div className="w-full max-w-lg rounded-xl border border-warm-gold/20 bg-bg-dark p-6 shadow-xl">
      <h2 className="mb-3 text-xl font-serif-tc text-warm-gold">還原完成</h2>
      <p className="mb-3 text-gray-300">還原前的資料已經另存一份。選錯備份的話，用這個檔案再還原一次就能回到剛才：</p>
      <p className="mb-6 break-all rounded bg-black/30 p-3 text-sm text-gray-200 select-text">{safetyCopyPath}</p>
      <div className="flex justify-end">
        <button className="btn-primary" onClick={() => window.location.reload()}>
          重新載入
        </button>
      </div>
    </div>
  </div>
);

export default RestoreCompleteDialog;
