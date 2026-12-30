/**
 * 優化的 Redux 選擇器
 * 使用 reselect 創建記憶化選擇器，避免不必要的重新計算
 */

import { createSelector, } from 'reselect';
import { RootState } from './store';

// 基礎選擇器（直接從 state 選取值）
const selectCharacters = (state: RootState) => state.characters.characters;
// const selectCurrentChapter = (state: RootState) => state.chapters.currentChapter;

// 記憶化選擇器 - 角色相關
export const selectCharactersByProjectId = createSelector(
  [selectCharacters, (_: RootState, projectId: string) => projectId],
  (characters, projectId) => {
    if (!projectId) return [];
    return characters.filter(character => character.projectId === projectId);
  }
);