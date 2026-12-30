import React from 'react';
import { act, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriChapter, mockTauriCommand } from '../setup';
import { useSaveBeforeClose } from '../../../renderer/src/hooks/useSaveBeforeClose';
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

const App = () => { useSaveBeforeClose(); return null; };

async function typeSomething() {
  mockTauriCommand('get_chapters_by_project_id', () => [createMockTauriChapter({ id: 'c1' })]);
  const { store } = renderWithProviders(<App />);
  await waitFor(() => expect(mockClose).toBeDefined());
  await act(async () => {
    await store.dispatch(fetchChaptersByProjectId('test-project-1'));
    store.dispatch(setCurrentChapter(store.getState().chapters.chapters[0]));
    store.dispatch(updateCurrentChapterContent([{ type: 'paragraph', children: [{ text: '最後一句' }] }]));
  });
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
});
