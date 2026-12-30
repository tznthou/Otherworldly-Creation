import React from 'react';
import { useAppDispatch, useAppSelector } from '../../../../hooks/redux';
import { setSceneType } from '../../../../store/slices/visualCreationSlice';
import { sceneProblem, type SceneType } from '../../../../utils/imagePrompt';

const SCENES: Array<{ id: SceneType; name: string; hint: string }> = [
  { id: 'portrait', name: '肖像', hint: '一個角色的特寫' },
  { id: 'interaction', name: '互動', hint: '2 到 4 個角色' },
  { id: 'scene', name: '場景', hint: '帶環境，可以沒有角色' },
];

const SceneBuilder: React.FC = () => {
  const dispatch = useAppDispatch();
  const { sceneType, selectedCharacters } = useAppSelector(state => state.visualCreation);

  return (
    <section aria-label="場景" className="rounded-lg border border-warm-gold/10 bg-bg-light/50 p-4">
      <h3 className="mb-3 text-lg font-serif-tc text-warm-gold">2. 哪一種畫面</h3>
      <div className="grid grid-cols-3 gap-2">
        {SCENES.map(({ id, name, hint }) => {
          const problem = sceneProblem(id, selectedCharacters.length);
          const isSelected = sceneType === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={isSelected}
              disabled={problem !== null && !isSelected}
              onClick={() => dispatch(setSceneType(id))}
              className={`rounded-lg border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                isSelected ? 'border-warm-gold bg-gold-900/30' : 'border-warm-gold/10 bg-bg-dark/80 enabled:hover:border-warm-gold/40'
              }`}
            >
              <span className="block font-medium text-white">{name}</span>
              <span className={`block text-xs ${problem ? 'text-yellow-400' : 'text-text-secondary'}`}>{problem ?? hint}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default SceneBuilder;
