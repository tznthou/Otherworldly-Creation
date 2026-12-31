import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../../../hooks/redux';
import { closeModal } from '../../../../store/slices/uiSlice';
import { setSelectedCharacters, toggleCharacterSelection } from '../../../../store/slices/visualCreationSlice';
import type { Character } from '../../../../api/models';

interface CharacterSelectorProps {
  projectId: string;
  characters: Character[];
}

const CharacterSelector: React.FC<CharacterSelectorProps> = ({ projectId, characters }) => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const selected = useAppSelector(state => state.visualCreation.selectedCharacters);
  const unreadable = useAppSelector(state => state.characters.error);
  const allSelected = characters.length > 0 && characters.every(({ id }) => selected.includes(id));

  const goToCharacters = () => {
    dispatch(closeModal('aiIllustration'));
    navigate(`/characters/${projectId}`);
  };

  return (
    <section aria-label="角色" className="rounded-lg border border-warm-gold/10 bg-bg-light/50 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-lg font-serif-tc text-warm-gold">1. 誰要入鏡</h3>
        {characters.length > 0 && (
          <button
            type="button"
            onClick={() => dispatch(setSelectedCharacters(allSelected ? [] : characters.map(({ id }) => id)))}
            className="rounded bg-bg-dark/80 px-2 py-1 text-xs text-text-secondary hover:text-white"
          >
            {allSelected ? '取消全選' : '全選'}
          </button>
        )}
      </div>

      {characters.length === 0 && unreadable ? (
        <p className="text-sm text-red-400">讀不到角色：{unreadable}。沒有角色也能畫場景。</p>
      ) : characters.length === 0 ? (
        <div className="space-y-3 text-sm text-text-secondary">
          <p>這本書還沒有角色。沒有角色也能畫場景。</p>
          <button type="button" onClick={goToCharacters} className="rounded bg-bg-dark/80 px-3 py-2 text-white hover:bg-bg-light">
            去建立角色
          </button>
        </div>
      ) : (
        <>
          <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto xl:grid-cols-2">
            {characters.map(({ id, name, appearance, personality }) => {
              const isSelected = selected.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => dispatch(toggleCharacterSelection(id))}
                  className={`min-w-0 rounded-lg border p-3 text-left transition-colors ${
                    isSelected ? 'border-warm-gold bg-gold-900/30' : 'border-warm-gold/10 bg-bg-dark/80 hover:border-warm-gold/40'
                  }`}
                >
                  <span className="block truncate font-medium text-white">{isSelected && '✓ '}{name}</span>
                  <span className="line-clamp-2 text-xs text-text-secondary">{appearance || personality || '還沒寫外貌'}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-text-secondary">
            畫的時候會把選到角色的性別、年齡、外貌和個性交給產圖服務，背景故事不會送出去。
          </p>
        </>
      )}
    </section>
  );
};

export default CharacterSelector;
