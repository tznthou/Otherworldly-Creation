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
      const response = await api.illustration.getIllustrationHistory(
        currentProject.id,
        undefined // 所有角色；不設上限，否則第 101 張以後的圖看不到也刪不掉
      );
      
      // 檢查回傳格式並取出 illustrations 陣列
      let history: unknown[] = [];
      
      if (Array.isArray(response)) {
        // 如果直接是陣列（舊格式）
        history = response;
      } else if (response && typeof response === 'object' && 'illustrations' in response && Array.isArray((response as { illustrations: unknown[] }).illustrations)) {
        // 如果是物件格式包含 illustrations 陣列（新格式）
        history = (response as { illustrations: unknown[] }).illustrations;
      } else {
        log.error('API 回傳格式不正確:', response);
        throw new Error('API 回傳的數據格式不正確');
      }
      
      setIllustrationHistory(history as IllustrationHistoryItem[]);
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