import React from 'react';
import { useAppDispatch, useAppSelector } from '../../../../hooks/redux';
import {
  addRequest,
  drawRequests,
  drawingProblem,
  setDescription,
  setPreviewOpen,
  stopDrawing,
} from '../../../../store/slices/visualCreationSlice';
import { serviceName } from '../../../../utils/illustrationLabels';
import { buildImagePrompt, sceneProblem } from '../../../../utils/imagePrompt';
import CharacterSelector from './CharacterSelector';
import RequestList from './RequestList';
import SceneBuilder from './SceneBuilder';
import TranslateDescription from './TranslateDescription';

const MAX_DESCRIPTION = 2000;

export const CreateTab: React.FC<{ projectId: string }> = ({ projectId }) => {
  const dispatch = useAppDispatch();
  const state = useAppSelector(({ visualCreation }) => visualCreation);
  const allCharacters = useAppSelector(({ characters }) => characters.characters);
  const { description, sceneType, selectedCharacters, artStyle, colorMode, provider, isDrawing, stopRequested, drafts } = state;

  const characters = allCharacters.filter(character => character.projectId === projectId);
  const chosen = characters.filter(({ id }) => selectedCharacters.includes(id));
  const requests = state.requests.filter(request => request.projectId === projectId);
  const mismatch = sceneProblem(sceneType, chosen.length);
  const problem = drawingProblem(state);

  const add = () => dispatch(addRequest({
    projectId,
    description: description.trim(),
    characterIds: chosen.map(({ id }) => id),
    sceneType,
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <CharacterSelector projectId={projectId} characters={characters} />
        <SceneBuilder />
      </div>

      <section aria-label="描述" className="space-y-3 rounded-lg border border-warm-gold/10 bg-bg-light/50 p-4">
        <label htmlFor="image-description" className="block text-lg font-serif-tc text-warm-gold">3. 想畫的內容</label>
        <textarea
          id="image-description"
          aria-label="想畫的內容"
          value={description}
          onChange={event => dispatch(setDescription(event.target.value))}
          maxLength={MAX_DESCRIPTION}
          rows={5}
          placeholder="例如：黃昏的圖書館，她踮腳拿最上層的書，陽光從高窗照進來"
          className="w-full rounded border border-warm-gold/20 bg-bg-dark/80 p-3 text-white focus:outline-none focus:ring-2 focus:ring-gold-500"
        />
        <TranslateDescription />
        {description.trim() && (
          <details className="text-sm text-text-secondary">
            <summary className="cursor-pointer">看看會送出去的內容</summary>
            <pre className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap rounded bg-bg-dark/80 p-3 font-sans text-xs">
              {buildImagePrompt({ description, characters: chosen, sceneType, artStyle, colorMode })}
            </pre>
          </details>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={add}
            disabled={!description.trim() || mismatch !== null}
            className="rounded-lg bg-gold-600 px-4 py-2 text-bg-dark hover:bg-gold-700 disabled:opacity-50"
          >
            加入清單
          </button>
          {mismatch && <span className="text-sm text-yellow-400">這種畫面{mismatch}</span>}
          <span className="ml-auto text-xs text-text-secondary">{description.length}/{MAX_DESCRIPTION}</span>
        </div>
      </section>

      <section aria-label="清單" className="space-y-3 rounded-lg border border-warm-gold/10 bg-bg-light/50 p-4">
        <h3 className="text-lg font-serif-tc text-warm-gold">4. 畫出來</h3>
        {requests.length === 0
          ? <p className="text-sm text-text-secondary">把描述加入清單，可以一次畫好幾張。</p>
          : <RequestList requests={requests} />}
        <div className="flex flex-wrap items-center gap-3">
          {isDrawing ? (
            <button
              type="button"
              onClick={() => dispatch(stopDrawing())}
              disabled={stopRequested}
              className="rounded-lg bg-bg-dark/80 px-4 py-2 text-white hover:bg-bg-light disabled:opacity-50"
            >
              {stopRequested ? '畫完這張就停下來' : '畫完這張就停'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => dispatch(drawRequests(projectId))}
              disabled={requests.length === 0 || problem !== null}
              className="rounded-lg bg-gold-600 px-4 py-2 text-bg-dark hover:bg-gold-700 disabled:opacity-50"
            >
              開始畫 {requests.length} 張
            </button>
          )}
          {drafts.length > 0 && (
            <button
              type="button"
              onClick={() => dispatch(setPreviewOpen(true))}
              className="rounded-lg border border-warm-gold/40 px-4 py-2 text-warm-gold hover:bg-bg-dark/80"
            >
              看草稿（{drafts.length} 張）
            </button>
          )}
          <span className="text-sm text-text-secondary">
            {isDrawing ? '關掉這個視窗也會繼續畫' : problem ?? `用 ${serviceName(provider)} 畫`}
          </span>
        </div>
      </section>
    </div>
  );
};
