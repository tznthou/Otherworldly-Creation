import React from 'react';
import { screen, waitFor, fireEvent, within } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';
import GalleryTab from '../../../renderer/src/components/AI/VisualCreation/GalleryTab/GalleryTab';

/**
 * 圖庫的刪除、垃圾桶與改名。
 *
 * 後端用一個會記住狀態的小型替身，驗的是「畫面跟著後端的實際結果走」：
 * 以前後端說失敗，畫面照樣顯示成功；垃圾桶根本沒有入口；改名按鈕只寫 log。
 */

const project = {
  id: 'p1',
  name: '測試專案',
  description: '',
  type: 'isekai',
  createdAt: '2026-08-05T00:00:00Z',
  updatedAt: '2026-08-05T00:00:00Z',
};
const preloadedState = { projects: { projects: [], currentProject: project, loading: false, error: null } };

const image = (id: string) => ({
  id,
  project_id: 'p1',
  original_prompt: `提示詞 ${id}`,
  display_name: null as string | null,
  model: 'flux',
  width: 1024,
  height: 768,
  enhance: false,
  status: 'completed',
  created_at: '2026-08-05T00:00:00Z',
  is_favorite: false,
  provider: 'pollinations',
  is_free: true,
  is_confirmed: true,
});

function fakeBackend(ids: string[], undeletable: string[] = []) {
  let live = ids.map(image);
  let trash: ReturnType<typeof image>[] = [];
  const calls: Array<[string, Record<string, unknown> | undefined]> = [];

  const respond = (done: string[], failed: string[], verb: string) => ({
    success: done.length > 0,
    deletedCount: done.length,
    failedCount: failed.length,
    totalRequested: done.length + failed.length,
    deletedImageIds: done,
    failedImageIds: failed,
    errors: failed.map(() => '檔案被鎖住'),
    message: `${verb} ${done.length} 張${failed.length ? '，1 張失敗: 檔案被鎖住' : ''}`,
  });

  mockTauriCommand('get_illustration_history', () => ({ success: true, illustrations: live }));
  mockTauriCommand('get_deleted_illustrations', args => {
    calls.push(['get_deleted_illustrations', args]);
    return trash.map(i => ({
      id: i.id,
      name: i.original_prompt,
      file_path: null,
      deleted_at: '2026-08-06 00:00:00',
      deleted_reason: null,
      can_restore: true,
    }));
  });
  mockTauriCommand('delete_illustrations', args => {
    calls.push(['delete_illustrations', args]);
    const asked = args?.imageIds as string[];
    const done = asked.filter(id => !undeletable.includes(id));
    if (args?.deleteType === 'soft') trash = [...trash, ...live.filter(i => done.includes(i.id))];
    else trash = trash.filter(i => !done.includes(i.id));
    live = live.filter(i => !done.includes(i.id));
    return respond(done, asked.filter(id => undeletable.includes(id)), '已刪除');
  });
  mockTauriCommand('restore_illustrations', args => {
    calls.push(['restore_illustrations', args]);
    const asked = args?.imageIds as string[];
    live = [...live, ...trash.filter(i => asked.includes(i.id))];
    trash = trash.filter(i => !asked.includes(i.id));
    return respond(asked, [], '已還原');
  });
  mockTauriCommand('batch_rename_illustrations', args => {
    calls.push(['batch_rename_illustrations', args]);
    const operations = args?.operations as Array<{ id: string; new_name: string }>;
    live = live.map(i => ({ ...i, display_name: operations.find(o => o.id === i.id)?.new_name ?? i.display_name }));
    return {
      success: true,
      data: {
        success_count: operations.length,
        failure_count: 0,
        results: operations.map(o => ({ ...o, old_name: '', success: true, error: null })),
      },
    };
  });
  return calls;
}

async function openGallery(count: number) {
  const view = renderWithProviders(<><GalleryTab /><NotificationContainer /></>, { preloadedState });
  await screen.findByText(`總共 ${count} 張插畫`);
  // 列表檢視不走虛擬化，jsdom 沒有版面尺寸也看得到每一張
  fireEvent.click(screen.getByText('📋 列表'));
  return view;
}

// 看畫面上真的顯示的通知標題，不看 store
const notifications = () =>
  screen.queryAllByTitle('關閉').map(button => button.closest('.shadow-lg')?.querySelector('h4')?.textContent);

describe('圖庫刪除與垃圾桶', () => {
  it('刪除後可以從垃圾桶救回來', async () => {
    const calls = fakeBackend(['a', 'b']);
    await openGallery(2);

    fireEvent.click(screen.getByText('提示詞 a'));
    fireEvent.click(screen.getByText('🗑️ 刪除選中'));
    fireEvent.click(screen.getByText('移至垃圾桶'));

    await screen.findByText('總共 1 張插畫');
    expect(screen.queryByText('提示詞 a')).not.toBeInTheDocument();
    expect(notifications()).toEqual(['刪除完成']);
    expect(calls[0]).toEqual([
      'delete_illustrations',
      expect.objectContaining({ imageIds: ['a'], deleteType: 'soft' }),
    ]);

    fireEvent.click(screen.getByText('🗑️ 垃圾桶'));
    const trash = await screen.findByRole('dialog', { name: '垃圾桶' });
    fireEvent.click(await within(trash).findByRole('checkbox', { name: '提示詞 a' }));
    fireEvent.click(within(trash).getByText('還原 (1)'));

    await within(trash).findByText('垃圾桶是空的');
    await screen.findByText('總共 2 張插畫');
    expect(calls).toContainEqual(['get_deleted_illustrations', { projectId: 'p1' }]);
    expect(calls).toContainEqual(['restore_illustrations', { imageIds: ['a'] }]);
  });

  it('沒刪掉的圖片留在畫面上，而且不說成功', async () => {
    fakeBackend(['a', 'b'], ['b']);
    const view = await openGallery(2);

    fireEvent.click(screen.getByText('全選'));
    fireEvent.click(screen.getByText('🗑️ 刪除選中'));
    fireEvent.click(screen.getByText('移至垃圾桶'));

    await screen.findByText('總共 1 張插畫');
    expect(screen.getByText('提示詞 b')).toBeInTheDocument();
    expect(notifications()).toEqual(['有圖片沒刪掉']);
    expect(view.store.getState().visualCreation.selectedImageIds).toEqual(['b']);
  });

  it('從垃圾桶永久刪除要先確認', async () => {
    const calls = fakeBackend(['a']);
    await openGallery(1);
    fireEvent.click(screen.getByText('提示詞 a'));
    fireEvent.click(screen.getByText('🗑️ 刪除選中'));
    fireEvent.click(screen.getByText('移至垃圾桶'));
    await screen.findByText('總共 0 張插畫');

    fireEvent.click(screen.getByText('🗑️ 垃圾桶'));
    const trash = await screen.findByRole('dialog', { name: '垃圾桶' });
    fireEvent.click(await within(trash).findByRole('checkbox', { name: '提示詞 a' }));
    fireEvent.click(within(trash).getByText('永久刪除'));
    fireEvent.click(within(trash).getByText('取消'));
    expect(calls.filter(([, args]) => args?.deleteType === 'permanent')).toHaveLength(0);

    fireEvent.click(within(trash).getByText('永久刪除'));
    fireEvent.click(within(trash).getAllByText('永久刪除').pop()!);
    await within(trash).findByText('垃圾桶是空的');
    expect(calls.filter(([, args]) => args?.deleteType === 'permanent')).toHaveLength(1);
  });
});

describe('批次改名', () => {
  it('套用後圖庫顯示新名稱', async () => {
    const calls = fakeBackend(['a']);
    await openGallery(1);

    fireEvent.click(screen.getByText('提示詞 a'));
    fireEvent.click(screen.getByText(/電子書排版 \(1\)/));
    fireEvent.click(await screen.findByText(/套用名稱/));

    await waitFor(() => expect(notifications()).toEqual(['重新命名完成']));
    const [, args] = calls.find(([command]) => command === 'batch_rename_illustrations')!;
    const [{ id, new_name }] = args!.operations as Array<{ id: string; new_name: string }>;
    expect(id).toBe('a');
    expect((await screen.findAllByText(new_name)).length).toBeGreaterThan(0);
  });
});
