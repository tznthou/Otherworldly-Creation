import type { IllustrationHistoryItem } from '../types/illustration';

const SERVICES: Record<string, string> = {
  pollinations: 'Pollinations',
  gemini: 'Google',
  openrouter: 'OpenRouter',
  // 舊版留下的紀錄
  imagen: 'Google Imagen',
};

const STATUSES: Record<IllustrationHistoryItem['status'], string> = {
  draft: '草稿',
  completed: '完成',
  failed: '失敗',
  pending: '等待',
  processing: '處理中',
};

export const serviceName = (provider: string): string => SERVICES[provider] ?? provider;

export const statusName = (status: IllustrationHistoryItem['status']): string => STATUSES[status] ?? status;
