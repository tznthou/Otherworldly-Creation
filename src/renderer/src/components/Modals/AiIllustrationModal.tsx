import React from 'react';
import { useAppDispatch } from '../../hooks/redux';
import { closeModal } from '../../store/slices/uiSlice';
import { VisualCreationCenter } from '../AI/VisualCreation';
import SimpleErrorBoundary from '../UI/SimpleErrorBoundary';

const AiIllustrationModal: React.FC = () => {
  const dispatch = useAppDispatch();

  // 要低於 AI 設定（z-[100]），從這裡打開設定才看得到
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/90 p-10">
      <div className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-warm-gold/10 bg-bg-dark shadow-xl">
        <header className="flex flex-shrink-0 items-center justify-between border-b border-warm-gold/10 p-4">
          <h2 className="text-2xl font-serif-tc text-warm-gold">幻想具現</h2>
          <button
            type="button"
            onClick={() => dispatch(closeModal('aiIllustration'))}
            aria-label="關閉"
            className="h-10 w-10 rounded-lg text-2xl text-text-secondary hover:bg-bg-light/50 hover:text-white"
          >
            ✕
          </button>
        </header>
        <div className="min-h-0 flex-1">
          <SimpleErrorBoundary context="插畫中心">
            <VisualCreationCenter />
          </SimpleErrorBoundary>
        </div>
      </div>
    </div>
  );
};

export default AiIllustrationModal;
