import React, { useState } from 'react';
import { api } from '../../../../api';
import { useAppDispatch, useAppSelector } from '../../../../hooks/redux';
import { useAIConnection } from '../../../../hooks/useAIConnection';
import { selectModel, selectProvider } from '../../../../store/slices/aiSlice';
import { openModal } from '../../../../store/slices/uiSlice';
import { setDescription } from '../../../../store/slices/visualCreationSlice';
import { translationRequest } from '../../../../utils/imagePrompt';

const linkButton = 'rounded bg-bg-dark/80 px-3 py-1.5 text-sm text-white hover:bg-bg-light disabled:opacity-50';

/** 有些產圖模型看英文比較準。用寫作的那個 AI 翻，要不要用由人決定 */
const TranslateDescription: React.FC = () => {
  const dispatch = useAppDispatch();
  const description = useAppSelector(state => state.visualCreation.description);
  const provider = useAppSelector(selectProvider);
  const model = useAppSelector(selectModel);
  const { reason: unreachable } = useAIConnection();
  const [isAsking, setIsAsking] = useState(false);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsAi, setNeedsAi] = useState(false);
  const [replaced, setReplaced] = useState<{ before: string; after: string } | null>(null);

  const translate = async () => {
    setSuggestion(null);
    setError(null);
    setNeedsAi(!provider || !model);
    if (!provider || !model) return;
    setIsAsking(true);
    try {
      const answer = (await api.aiProviders.ask(provider.id, model, translationRequest(description))).trim();
      if (answer) setSuggestion(answer);
      else setError('AI 沒有回內容，請再試一次');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setIsAsking(false);
    }
  };

  const use = () => {
    if (suggestion === null) return;
    setReplaced({ before: description, after: suggestion });
    dispatch(setDescription(suggestion));
    setSuggestion(null);
  };

  const undo = () => {
    if (replaced) dispatch(setDescription(replaced.before));
    setReplaced(null);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={translate} disabled={isAsking || !description.trim()} className={linkButton}>
          {isAsking ? '翻譯中…' : '翻成英文'}
        </button>
        {replaced && replaced.after === description && (
          <button type="button" onClick={undo} className={linkButton}>換回原本的描述</button>
        )}
      </div>

      {needsAi && (
        <p role="alert" className="text-sm text-yellow-400">
          {unreachable ?? '還沒有選好寫作用的 AI 和模型'}，沒辦法翻譯。
          <button type="button" onClick={() => dispatch(openModal('aiSettings'))} className="ml-2 underline">前往 AI 設定</button>
        </p>
      )}
      {error && <p role="alert" className="text-sm text-red-400">沒有翻成：{error}</p>}
      {suggestion !== null && (
        <div className="space-y-2 rounded border border-warm-gold/20 bg-bg-dark/80 p-3">
          <p className="whitespace-pre-wrap text-sm text-white">{suggestion}</p>
          <div className="flex gap-2">
            <button type="button" onClick={use} className={linkButton}>改用這段</button>
            <button type="button" onClick={() => setSuggestion(null)} className={linkButton}>不用</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TranslateDescription;
