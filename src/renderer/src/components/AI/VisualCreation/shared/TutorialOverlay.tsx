import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface TutorialOverlayProps {
  isVisible: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

const STEPS = [
  {
    title: '選角色和畫面',
    content: '點角色就會入鏡，外貌會跟著描述一起送給產圖服務。只畫風景的話，不用選角色，畫面選「場景」。',
  },
  {
    title: '寫想畫的內容',
    content: '寫下地點、動作、光線和表情，再按「加入清單」。可以加好幾張，一次畫完。',
  },
  {
    title: '左邊選服務',
    content: 'Pollinations 沒有金鑰也能畫，但要隔一段時間才能畫下一張。Google 和 OpenRouter 用你在 AI 設定存的金鑰，可能會收費。',
  },
  {
    title: '看草稿，採用喜歡的',
    content: '畫好的圖先存成草稿。採用之後才會放進電子書，不要的丟到垃圾桶。',
  },
];

const TutorialOverlay: React.FC<TutorialOverlayProps> = ({ isVisible, onComplete, onSkip }) => {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (isVisible) setStep(0);
  }, [isVisible]);

  if (!isVisible) return null;
  const { title, content } = STEPS[step];
  const isLast = step === STEPS.length - 1;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4">
      <div role="dialog" aria-modal="true" aria-label="插畫中心怎麼用" className="w-full max-w-lg rounded-2xl border border-warm-gold/30 bg-bg-dark shadow-2xl">
        <div className="flex items-start justify-between border-b border-warm-gold/10 p-6">
          <div>
            <h2 className="text-xl font-serif-tc text-warm-gold">{title}</h2>
            <p className="text-sm text-text-secondary">{step + 1} / {STEPS.length}</p>
          </div>
          <button type="button" onClick={onSkip} className="text-sm text-text-secondary hover:text-white">跳過</button>
        </div>
        <p className="p-6 leading-relaxed text-white">{content}</p>
        <div className="flex justify-between p-6 pt-0">
          <button
            type="button"
            onClick={() => setStep(step - 1)}
            disabled={step === 0}
            className="rounded-lg bg-bg-light px-4 py-2 text-white disabled:opacity-50"
          >
            上一步
          </button>
          <button
            type="button"
            onClick={isLast ? onComplete : () => setStep(step + 1)}
            className="rounded-lg bg-gold-600 px-6 py-2 text-bg-dark hover:bg-gold-700"
          >
            {isLast ? '開始' : '下一步'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default TutorialOverlay;
