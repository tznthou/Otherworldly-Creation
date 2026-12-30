import type { IllustrationHistoryItem } from '../types/illustration';

/** 使用者取的名稱優先，沒取過就用提示詞 */
export const illustrationName = (
  item: Pick<IllustrationHistoryItem, 'display_name' | 'original_prompt'>
): string => item.display_name || item.original_prompt || '未命名插畫';
