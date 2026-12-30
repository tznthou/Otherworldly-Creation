import React, { useState } from 'react';
import type { Character } from '../../types/character';

interface CharacterDeleteModalProps {
  character: Character;
  allCharacters: Character[];
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const CharacterDeleteModal: React.FC<CharacterDeleteModalProps> = ({ character, allCharacters, onClose, onConfirm }) => {
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState('');

  const nameOf = (id: string) => allCharacters.find(other => other.id === id)?.name ?? '已不存在的角色';
  const relationships = allCharacters.flatMap(({ id, name, relationships = [] }) =>
    relationships
      .filter(({ targetId }) => id === character.id || targetId === character.id)
      .map(({ targetId, type }) => `${name} → ${nameOf(targetId)}：${type}`));

  const confirm = async () => {
    setDeleting(true);
    try {
      await onConfirm();
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div role="dialog" aria-modal="true" aria-label={`刪除 ${character.name}`} className="w-full max-w-lg space-y-4 rounded-lg border border-warm-gold/30 bg-bg-dark p-6 text-white shadow-xl">
        <h2 className="text-xl font-serif-tc text-warm-gold">刪除「{character.name}」？</h2>
        <p>角色資料會永久刪除，不能復原。稿子裡提到這個角色的地方不會改。</p>
        {relationships.length > 0 && (
          <div>
            <p>這 {relationships.length} 個關係也會一起刪掉：</p>
            <ul className="mt-2 max-h-40 list-disc overflow-y-auto pl-6 text-text-secondary">
              {relationships.map((relationship, index) => <li key={index}>{relationship}</li>)}
            </ul>
          </div>
        )}
        {problem && <p role="alert" className="text-red-300">沒有刪掉：{problem}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-secondary" onClick={onClose}>取消</button>
          <button
            type="button"
            onClick={confirm}
            disabled={deleting}
            className="rounded bg-red-600 px-4 py-2 text-white hover:bg-red-700 disabled:opacity-50"
          >
            {deleting ? '刪除中…' : '刪除'}
          </button>
        </div>
      </div>
    </div>
  );
};
