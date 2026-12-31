import type { Chapter } from '../api/models';

export const inOrder = (chapters: Chapter[]): Chapter[] => [...chapters].sort((a, b) => a.order - b.order);

/** 把一章移到第幾個位置（從 1 算起），其他章節依序讓位 */
export const moveTo = (ids: string[], id: string, position: number): string[] => {
  const moved = ids.filter(other => other !== id);
  moved.splice(position - 1, 0, id);
  return moved;
};
