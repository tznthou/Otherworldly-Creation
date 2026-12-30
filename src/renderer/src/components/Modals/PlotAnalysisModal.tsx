import React, { useCallback, useMemo, useState } from 'react';
import type { Chapter } from '../../api/models';
import { useAppDispatch } from '../../hooks/redux';
import { closeModal } from '../../store/slices/uiSlice';
import { cluesIn, rhythmOf, slateToPlainText, type ClueKind } from '../../utils/nlpUtils';
import { Choices, ManuscriptPanel, SCOPES, type Scope } from './ManuscriptPanel';

interface PlotAnalysisModalProps {
  chapters: Chapter[];
  currentChapter: Chapter;
}

type View = ClueKind | 'rhythm';

const VIEWS: { value: View; label: string }[] = [
  { value: 'conflict', label: '衝突' },
  { value: 'setup', label: '可能的伏筆' },
  { value: 'payoff', label: '可能的揭曉' },
  { value: 'rhythm', label: '節奏' },
];

const PlotAnalysisModal: React.FC<PlotAnalysisModalProps> = ({ chapters, currentChapter }) => {
  const dispatch = useAppDispatch();
  const [view, setView] = useState<View>('conflict');
  const [scope, setScope] = useState<Scope>('chapter');

  const close = useCallback(() => { dispatch(closeModal('plotAnalysis')); }, [dispatch]);

  const looked = useMemo(
    () => (scope === 'book' ? chapters : [currentChapter]).map(({ id, title, content }) => {
      const text = slateToPlainText(content);
      return { id, title, clues: cluesIn(text), rhythm: rhythmOf(text) };
    }),
    [scope, chapters, currentChapter],
  );
  const found = looked
    .map(({ id, title, clues }) => ({ id, title, clues: clues.filter(({ kind }) => kind === view) }))
    .filter(({ clues }) => clues.length > 0);

  return (
    <ManuscriptPanel
      title="劇情線索"
      note="用常見的字眼把句子找出來，方便你回頭檢查。它讀不懂劇情，沒找到不代表沒有。在這台電腦上整理，不會送給 AI。"
      onClose={close}
      controls={
        <>
          <Choices label="要看什麼" options={VIEWS} value={view} onChange={setView} />
          <Choices label="範圍" options={SCOPES} value={scope} onChange={setScope} />
        </>
      }
    >
      {view === 'rhythm' && (
        <table className="w-full text-left text-sm">
          <thead className="text-text-secondary">
            <tr>
              <th className="p-2 font-medium">章節</th>
              <th className="p-2 font-medium">句數</th>
              <th className="p-2 font-medium">平均一句</th>
              <th className="p-2 font-medium">對話占比</th>
            </tr>
          </thead>
          <tbody>
            {looked.map(({ id, title, rhythm }) => (
              <tr key={id} className="border-t border-warm-gold/10">
                <td className="p-2">{title}</td>
                <td className="p-2">{rhythm.sentences}</td>
                <td className="p-2">{rhythm.sentenceLength} 個字</td>
                <td className="p-2">{Math.round(rhythm.dialogueShare * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {view !== 'rhythm' && found.length === 0 && (
        <p className="text-text-secondary">{scope === 'book' ? '整本書' : '這一章'}沒有找到這類字眼。</p>
      )}
      {view !== 'rhythm' && found.map(({ id, title, clues }) => (
        <section key={id} aria-label={title}>
          <h3 className="mb-2 font-medium text-warm-gold">{title}（{clues.length} 句）</h3>
          <ul className="space-y-2">
            {clues.map(({ label, words, sentence }, index) => (
              <li key={index} className="rounded bg-bg-light/50 px-3 py-2">
                {sentence}
                <span className="ml-2 text-sm text-text-secondary">{label}：{words.join('、')}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </ManuscriptPanel>
  );
};

export default PlotAnalysisModal;
