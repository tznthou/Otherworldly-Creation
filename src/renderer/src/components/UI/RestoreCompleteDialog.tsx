import React from 'react';
import type { RestoreResult } from '../../api/models';

interface RestoreCompleteDialogProps {
  result: RestoreResult;
}

/**
 * 還原完成後的唯一出口是重新載入：畫面上還是還原前的內容，
 * 讓使用者繼續操作會把舊資料寫回剛還原的資料庫。
 */
const RestoreCompleteDialog: React.FC<RestoreCompleteDialogProps> = ({ result }) => (
  <div
    role="alertdialog"
    aria-label="還原完成"
    className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/80 p-4"
  >
    <div className="w-full max-w-lg rounded-xl border border-warm-gold/20 bg-bg-dark p-6 shadow-xl">
      <h2 className="mb-3 text-xl font-serif-tc text-warm-gold">還原完成</h2>
      <p className="mb-3 text-gray-300">
        {result.can_restore_again
          ? '還原前的資料已經另存一份。選錯備份的話，用這個檔案再還原一次就能回到剛才：'
          : '原本的資料有問題，整份留在這裡，不保證能再拿來還原。裡面可能還有救得回來的章節，先不要刪掉；也可能留有 AI 服務的金鑰，不要傳給別人：'}
      </p>
      <p className="mb-6 break-all rounded bg-black/30 p-3 text-sm text-gray-200 select-text">{result.safety_copy}</p>
      {result.keys_to_reenter.length > 0 && (
        <p className="mb-6 text-sm text-gray-300">
          這台電腦沒有這些服務的金鑰，請到 AI 設定重新輸入：{result.keys_to_reenter.join('、')}
        </p>
      )}
      {result.addresses_to_check.length > 0 && (
        <p className="mb-6 text-sm text-gray-300">
          備份裡這些服務連到自訂的位址，這台電腦沒有給那個位址的金鑰。請先到 AI 設定按「編輯」，確認服務端點是你自己填的，再重新輸入金鑰：
          {result.addresses_to_check.join('、')}
        </p>
      )}
      <div className="flex justify-end">
        <button className="btn-primary" onClick={() => window.location.reload()}>
          重新載入
        </button>
      </div>
    </div>
  </div>
);

export default RestoreCompleteDialog;
