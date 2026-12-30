import React from 'react';
import { act, createEvent, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import EditorSettingsPanel from '../../../renderer/src/components/Editor/EditorSettingsPanel';
import ChapterList from '../../../renderer/src/components/Editor/ChapterList';
import { setFontSize } from '../../../renderer/src/store/slices/editorSlice';
import type { Chapter } from '../../../renderer/src/store/slices/chaptersSlice';

/** Tauri 的 window.confirm 回傳 Promise，直接當判斷式等於先做了才問 */
describe('做不可復原的事之前', () => {
  const answerWith = (answer: boolean) => {
    const asked = jest.fn();
    mockTauriCommand('plugin:dialog|confirm', args => {
      asked(args?.message);
      return answer;
    });
    return asked;
  };

  it.each([[false, 30], [true, 16]])('回答 %s 時才照著做', async (answer, expected) => {
    const asked = answerWith(answer);
    const { store } = renderWithProviders(<EditorSettingsPanel />);
    act(() => {
      store.dispatch(setFontSize(30));
      store.dispatch({ type: 'editor/toggleSettings' });
    });
    fireEvent.click(await screen.findByText(/重置/));

    await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(store.getState().editor.settings.fontSize).toBe(expected);
  });
});

describe('章節重新命名', () => {
  const chapter = {
    id: 'c1', projectId: 'p1', title: '第一章', content: [], order: 1, createdAt: '', updatedAt: '',
  } as unknown as Chapter;

  const startRenaming = (onUpdate: (chapter: unknown) => void) => {
    mockTauriCommand('update_chapter', args => { onUpdate(args?.chapter); });
    renderWithProviders(
      <ChapterList chapters={[chapter]} selectedChapterId={null}
        onSelectChapter={() => {}} onCreateChapter={() => {}} onReorderChapters={() => {}} />,
    );
    fireEvent.click(screen.getByText('第一章').closest('[draggable]')!.querySelector('button')!);
    fireEvent.click(screen.getByText('重命名'));
    const input = screen.getByLabelText('章節標題');
    fireEvent.change(input, { target: { value: '序章' } });
    return input;
  };

  it('按 Enter 儲存，選字中的 Enter 不算', async () => {
    const onUpdate = jest.fn();
    const input = startRenaming(onUpdate);

    const composing = createEvent.keyDown(input, { key: 'Enter' });
    Object.defineProperty(composing, 'isComposing', { value: true });
    fireEvent(input, composing);
    expect(onUpdate).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate.mock.calls[0][0]).toMatchObject({ id: 'c1', title: '序章' });
  });

  it('按 Esc 不會存', async () => {
    const onUpdate = jest.fn();
    fireEvent.keyDown(startRenaming(onUpdate), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByLabelText('章節標題')).not.toBeInTheDocument());
    expect(onUpdate).not.toHaveBeenCalled();
  });
});
