import React from 'react';
import { useAppSelector } from '../../hooks/redux';
import { useSaveBeforeClose } from '../../hooks/useSaveBeforeClose';
import RestoreCompleteDialog from '../UI/RestoreCompleteDialog';

/**
 * 包在整個畫面最外層。不論從哪裡開始還原，進行中都不能再操作，完成後只剩「重新載入」：
 * 畫面上是還原前的內容，繼續寫的話，不是存不進去就是蓋掉剛還原的作品。
 */
const RestoreGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isRestoring, restored } = useAppSelector(state => state.library);
  useSaveBeforeClose();

  if (restored) return <RestoreCompleteDialog result={restored} />;

  return (
    <>
      {/* React 18 還沒有 inert 的型別，也只認字串 */}
      <div {...(isRestoring && { inert: '' })}>{children}</div>
      {isRestoring && (
        <div className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/80 p-4">
          <div role="status" className="rounded-xl border border-warm-gold/20 bg-bg-dark p-6 text-center shadow-xl">
            <p className="mb-2 text-xl font-serif-tc text-warm-gold">正在還原備份</p>
            <p className="text-gray-300">作品很多的話要等一下，先不要關掉程式。</p>
          </div>
        </div>
      )}
    </>
  );
};

export default RestoreGate;
