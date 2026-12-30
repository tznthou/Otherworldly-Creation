import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Chapter } from '../../api/models';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { selectCharactersByProjectId } from '../../store/optimizedSelectors';
import { fetchCharactersByProjectId } from '../../store/slices/charactersSlice';
import { closeModal } from '../../store/slices/uiSlice';
import { linesOf, nicknamesOf } from '../../utils/nlpUtils';
import { Choices, ManuscriptPanel, SCOPES, type Scope } from './ManuscriptPanel';

interface CharacterAnalysisModalProps {
  projectId: string;
  chapters: Chapter[];
  currentChapter: Chapter;
}

const CharacterAnalysisModal: React.FC<CharacterAnalysisModalProps> = ({ projectId, chapters, currentChapter }) => {
  const dispatch = useAppDispatch();
  const characters = useAppSelector(state => selectCharactersByProjectId(state, projectId));
  const [characterId, setCharacterId] = useState('');
  const [scope, setScope] = useState<Scope>('book');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    dispatch(fetchCharactersByProjectId(projectId)).unwrap()
      .then(() => setProblem(''))
      .catch((error: { message?: string }) => setProblem(error?.message || String(error)));
  }, [dispatch, projectId]);

  const close = useCallback(() => { dispatch(closeModal('characterAnalysis')); }, [dispatch]);

  const cast = useMemo(() => characters.map(({ id, name }) => ({ id, name, aliases: nicknamesOf(name) })), [characters]);
  const character = cast.find(({ id }) => id === characterId) ?? cast[0];
  const found = useMemo(
    () => (character ? linesOf(character, cast, scope === 'book' ? chapters : [currentChapter]) : []),
    [character, cast, scope, chapters, currentChapter],
  );
  const said = found.flatMap(chapter => chapter.said);
  const average = said.length ? Math.round(said.reduce((sum, line) => sum + line.length, 0) / said.length) : 0;

  return (
    <ManuscriptPanel
      title="角色台詞"
      note="把一個角色說過的話排在一起，方便你檢查口氣有沒有跑掉。在這台電腦上整理，不會送給 AI。"
      onClose={close}
      controls={
        <>
          <select
            aria-label="角色"
            value={character?.id ?? ''}
            disabled={!character}
            onChange={event => setCharacterId(event.target.value)}
            className="rounded border border-warm-gold/20 bg-bg-light/50 px-3 py-2 text-white"
          >
            {cast.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
          <Choices label="範圍" options={SCOPES} value={scope} onChange={setScope} />
          {said.length > 0 && <span className="text-sm text-text-secondary">{said.length} 句，平均一句 {average} 個字</span>}
        </>
      }
    >
      {problem && <p role="alert" className="text-red-300">讀不到角色：{problem}</p>}
      {!problem && !character && <p className="text-text-secondary">這本書還沒有角色。先到「角色」頁新增。</p>}
      {character && found.length === 0 && (
        <p className="text-text-secondary">
          {scope === 'book' ? '整本書' : '這一章'}找不到{character.name}的台詞。對話要用「」『』或引號包起來，附近要有名字。
        </p>
      )}
      {found.map(chapter => (
        <section key={chapter.id} aria-label={chapter.title}>
          <h3 className="mb-2 font-medium text-warm-gold">{chapter.title}</h3>
          <ul className="space-y-2">
            {chapter.said.map((line, index) => <li key={index} className="rounded bg-bg-light/50 px-3 py-2">「{line}」</li>)}
          </ul>
          {chapter.nearby.length > 0 && (
            <>
              <p className="mb-2 mt-3 text-sm text-text-secondary">沒寫明是誰說的，但附近提到{character?.name}：</p>
              <ul className="space-y-2">
                {chapter.nearby.map((line, index) => (
                  <li key={index} className="rounded border border-dashed border-warm-gold/20 px-3 py-2">「{line}」</li>
                ))}
              </ul>
            </>
          )}
        </section>
      ))}
    </ManuscriptPanel>
  );
};

export default CharacterAnalysisModal;
