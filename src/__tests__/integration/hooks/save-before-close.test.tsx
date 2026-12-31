import React from 'react';
import { act, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriChapter, mockTauriCommand } from '../setup';
import RestoreGate from '../../../renderer/src/components/Startup/RestoreGate';
import { restoreLibrary } from '../../../renderer/src/store/slices/librarySlice';
import {
  fetchChaptersByProjectId, setCurrentChapter, updateCurrentChapterContent,
} from '../../../renderer/src/store/slices/chaptersSlice';

type CloseHandler = (event: { preventDefault: () => void }) => Promise<void>;
let mockClose: CloseHandler | undefined;
const mockConfirm = jest.fn();
jest.mock('@tauri-apps/api/window', () => ({
  ...jest.requireActual('@tauri-apps/api/window'),
  getCurrentWindow: () => ({
    onCloseRequested: async (handler: CloseHandler) => { mockClose = handler; return () => { mockClose = undefined; }; },
  }),
}));
jest.mock('@tauri-apps/plugin-dialog', () => ({
  ...jest.requireActual('@tauri-apps/plugin-dialog'),
  confirm: (...args: unknown[]) => mockConfirm(...args),
}));

const start = async () => {
  const { store } = renderWithProviders(<RestoreGate>主畫面</RestoreGate>);
  await waitFor(() => expect(mockClose).toBeDefined());
  return store;
};

async function typeSomething() {
  mockTauriCommand('get_chapters_by_project_id', () => [createMockTauriChapter({ id: 'c1' })]);
  const store = await start();
  await act(async () => {
    await store.dispatch(fetchChaptersByProjectId('test-project-1'));
    store.dispatch(setCurrentChapter(store.getState().chapters.chapters[0]));
    store.dispatch(updateCurrentChapterContent([{ type: 'paragraph', children: [{ text: '最後一句' }] }]));
  });
  return store;
}

async function close() {
  const preventDefault = jest.fn();
  await act(async () => { await mockClose!({ preventDefault }); });
  return preventDefault;
}

beforeEach(() => mockConfirm.mockReset());

describe('關閉程式', () => {
  it('先把最後打的字寫進去才關，不多問', async () => {
    const writes: unknown[] = [];
    mockTauriCommand('update_chapter', args => { writes.push(args?.chapter); });
    await typeSomething();
    const preventDefault = await close();
    expect(writes).toEqual([{ id: 'c1', content: expect.stringContaining('最後一句') }]);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it.each([[false, 1], [true, 0]])('寫不進去就問；回答 %s 時擋下關閉 %i 次', async (leave, blocked) => {
    mockTauriCommand('update_chapter', () => { throw new Error('磁碟滿了'); });
    mockConfirm.mockResolvedValue(leave);
    await typeSomething();
    const preventDefault = await close();
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(blocked);
  });

  /** 還原換到一半被關掉，資料會停在還沒換完的樣子 */
  describe('正在還原備份時', () => {
    let finish: (result: unknown) => void;
    let fail: (reason: Error) => void;
    beforeEach(() => {
      mockTauriCommand('restore_database', () => new Promise((resolve, reject) => { finish = resolve; fail = reject; }));
    });
    const RESULT = { safety_copy: '/backups/before-restore-1.db', can_restore_again: true, keys_to_reenter: [], addresses_to_check: [] };

    it('不能關，也不問稿子的事；換好之後就能關', async () => {
      const store = await start();
      await act(async () => { void store.dispatch(restoreLibrary('/backups/old.db')); });
      expect(await close()).toHaveBeenCalledTimes(1);
      expect(mockConfirm).not.toHaveBeenCalled();

      await act(async () => finish(RESULT));
      expect(await close()).not.toHaveBeenCalled();
    });

    it('先按了關閉、稿子還在存的時候開始還原，一樣要等', async () => {
      let saved = () => {};
      mockTauriCommand('update_chapter', () => new Promise<void>(resolve => { saved = resolve; }));
      const store = await typeSomething();
      const preventDefault = jest.fn();
      const closing = mockClose!({ preventDefault });
      await act(async () => {});
      await act(async () => { void store.dispatch(restoreLibrary('/backups/old.db')); });
      await act(async () => { saved(); await closing; });
      expect(preventDefault).toHaveBeenCalledTimes(1);
    });

    it('還原失敗之後照常先存稿再關', async () => {
      const store = await start();
      await act(async () => { store.dispatch(restoreLibrary('/backups/old.db')).catch(() => {}); });
      await act(async () => fail(new Error('這個檔案不是創世紀元的備份')));
      expect(await close()).not.toHaveBeenCalled();
    });
  });
});
