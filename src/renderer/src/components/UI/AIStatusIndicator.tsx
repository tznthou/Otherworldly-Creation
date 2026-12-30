import React from 'react';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { openModal } from '../../store/slices/uiSlice';
import { selectAIReady } from '../../store/slices/aiSlice';

const AIStatusIndicator: React.FC = () => {
  const dispatch = useAppDispatch();
  const ready = useAppSelector(selectAIReady);
  const modelCount = useAppSelector(state => state.ai.availableModels.length);

  return (
    <button
      type="button"
      className="flex items-center hover:bg-bg-dark/80 rounded px-2 py-1 transition-colors"
      onClick={() => dispatch(openModal('aiSettings'))}
      title="點擊打開 AI 設定"
    >
      <span className={`w-2 h-2 rounded-full mr-2 ${ready ? 'bg-green-500' : 'bg-red-500'}`} />
      <span className="text-xs text-gray-400">
        {ready ? `AI 可用 (${modelCount} 個模型)` : 'AI 還不能用，按這裡設定'}
      </span>
    </button>
  );
};

export default AIStatusIndicator;
