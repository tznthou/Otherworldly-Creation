import React from 'react';
import { act } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import { useIllustrationService } from '../../../renderer/src/hooks/illustration/useIllustrationService';
import { setCurrentProvider } from '../../../renderer/src/store/slices/visualCreationSlice';

/**
 * 沒設定金鑰的人打開插畫中心時，這裡曾經每秒查詢資料庫近千次、吃滿一顆 CPU：
 * 找不到金鑰就把「載入中」改回 false，而那正是觸發下一次載入的條件。
 */
describe('useIllustrationService 載入金鑰', () => {
  const Probe = () => {
    useIllustrationService();
    return null;
  };
  const project = { id: 'p1', name: '測試', type: 'isekai', createdAt: '', updatedAt: '' };
  const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 100)));

  it('找不到金鑰時只查一次，換服務才再查', async () => {
    let queries = 0;
    mockTauriCommand('get_ai_providers', () => {
      queries++;
      return [];
    });
    const { store } = renderWithProviders(<Probe />, {
      preloadedState: { projects: { projects: [], currentProject: project, loading: false, error: null } },
    });
    await settle();
    expect(queries).toBe(1);

    act(() => {
      store.dispatch(setCurrentProvider('gemini'));
    });
    await settle();
    expect(queries).toBe(2);
  });
});
