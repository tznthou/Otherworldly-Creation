import React from 'react';
import { act, screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import DeleteProjectModal from '../../../renderer/src/components/Modals/DeleteProjectModal';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';
import { addNotification } from '../../../renderer/src/store/slices/notificationSlice';

/**
 * 通知要出現在畫面上。
 *
 * 以前有兩套通知：大部分功能發到 uiSlice，畫面掛的卻是 notificationSlice 那一套，
 * 所以匯出、備份、存檔失敗的訊息從來沒有人看過。這裡驗的是使用者看得到的文字，不看 store。
 */
describe('通知', () => {
  afterEach(() => jest.useRealTimers());

  it('功能發出的失敗訊息會顯示在畫面上', async () => {
    mockTauriCommand('delete_project', () => {
      throw new Error('資料庫被鎖住');
    });
    const project = {
      id: 'p1', name: '測試專案', description: '', type: 'isekai',
      createdAt: '2026-08-05T00:00:00Z', updatedAt: '2026-08-05T00:00:00Z',
    };
    renderWithProviders(
      <>
        <DeleteProjectModal />
        <NotificationContainer />
      </>,
      { preloadedState: { projects: { projects: [project], currentProject: project, loading: false, error: null } } }
    );

    const confirm = screen.queryByRole('textbox');
    if (confirm) fireEvent.change(confirm, { target: { value: project.name } });
    const buttons = screen.getAllByRole('button').filter(b => /刪除/.test(b.textContent ?? ''));
    fireEvent.click(buttons[buttons.length - 1]);

    expect(await screen.findByText('刪除失敗')).toBeInTheDocument();
  });

  it('duration 0 的通知留到使用者自己關，其他的時間到就消失', () => {
    jest.useFakeTimers();
    const { store } = renderWithProviders(<NotificationContainer />);
    act(() => {
      store.dispatch(addNotification({ type: 'error', title: '備份失敗', message: '磁碟已滿', duration: 0 }));
      store.dispatch(addNotification({ type: 'success', title: '已儲存' }));
    });
    expect(screen.getByText('已儲存')).toBeInTheDocument();

    act(() => { jest.advanceTimersByTime(60_000); });
    act(() => { jest.advanceTimersByTime(1_000); });

    expect(screen.queryByText('已儲存')).not.toBeInTheDocument();
    expect(screen.getByText('備份失敗').parentElement).toHaveTextContent('磁碟已滿');
    expect(screen.queryByText('0')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle('關閉'));
    act(() => { jest.advanceTimersByTime(1_000); });
    expect(screen.queryByText('備份失敗')).not.toBeInTheDocument();
  });

  it('後面一直有新通知，也不會讓前面的延後消失', () => {
    jest.useFakeTimers();
    const { store } = renderWithProviders(<NotificationContainer />);
    act(() => { store.dispatch(addNotification({ type: 'info', title: '第一則', duration: 3000 })); });
    for (const n of [1, 2, 3]) {
      act(() => { jest.advanceTimersByTime(1_200); });
      act(() => { store.dispatch(addNotification({ type: 'info', title: `後續 ${n}`, duration: 9000 })); });
    }
    act(() => { jest.advanceTimersByTime(300); });
    expect(screen.queryByText('第一則')).not.toBeInTheDocument();
  });
});
