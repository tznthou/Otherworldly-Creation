import { useState, useCallback } from 'react';
import type { IllustrationHistoryItem } from '../../types/illustration';
import type { Project } from '../../api/models';
import { api } from '../../api';
import { createLogger } from '../../utils/logger';

// 創建模組專用 logger
const log = createLogger('useGalleryData');

/**
 * 圖庫數據管理 Hook
 * 包含關鍵的 useCallback 優化邏輯，避免無限迴圈
 */
export const useGalleryData = (currentProject: Project | null) => {
  const [illustrationHistory, setIllustrationHistory] = useState<IllustrationHistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  // 獲取插畫歷史 (使用 useCallback 避免無限迴圈)
  const fetchIllustrationHistory = useCallback(async () => {
    if (!currentProject) return;

    try {
      setIllustrationHistory(await api.illustration.getIllustrationHistory(currentProject.id));
      setError(null);
    } catch (err) {
      log.error('獲取插畫歷史失敗:', err);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [currentProject]);

  // 重新獲取數據的便捷方法
  const refetchData = useCallback(() => {
    fetchIllustrationHistory();
  }, [fetchIllustrationHistory]);

  // 更新本地狀態（用於刪除操作後的狀態同步）
  const updateIllustrationHistory = useCallback((updater: (prev: IllustrationHistoryItem[]) => IllustrationHistoryItem[]) => {
    setIllustrationHistory(updater);
  }, []);

  return {
    illustrationHistory,
    error,
    fetchIllustrationHistory,
    refetchData,
    updateIllustrationHistory,
  };
};