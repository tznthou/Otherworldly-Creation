import { act, screen } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriProject, mockTauriCommand } from '../setup';
import Layout from '../../../renderer/src/components/Layout/Layout';
import SlateEditor from '../../../renderer/src/components/Editor/SlateEditor';
import ChapterList from '../../../renderer/src/components/Editor/ChapterList';
import { useEditorStats } from '../../../renderer/src/hooks/useEditorStats';
import { fetchProjectById } from '../../../renderer/src/store/slices/projectsSlice';
import { setEditorActive, updateEditorStats } from '../../../renderer/src/store/slices/editorStatsSlice';
import { updateUISettings } from '../../../renderer/src/store/slices/settingsSlice';
import type { Chapter } from '../../../renderer/src/store/slices/chaptersSlice';
import { useState } from 'react';
import { Editor, Transforms } from 'slate';

const paragraph = (text: string) => ({ type: 'paragraph' as const, children: [{ text }] });

describe('底部狀態列', () => {
  it('寫作時顯示字數，關掉設定就收起來', () => {
    const { store } = renderWithProviders(<Layout>稿子</Layout>, { initialEntries: ['/project/p1'] });
    act(() => {
      store.dispatch(setEditorActive(true));
      store.dispatch(updateEditorStats({
        wordCount: 1234, characterCount: 1300, lineCount: 42, cursorPosition: { line: 7, column: 3 },
      }));
    });
    expect(screen.getByText('1,234')).toBeInTheDocument();
    expect(screen.getByText('7:3')).toBeInTheDocument();

    act(() => { store.dispatch(updateUISettings({ showStatusBar: false })); });
    expect(screen.queryByText('1,234')).not.toBeInTheDocument();
  });

  it('行數與游標位置照段落算', async () => {
    const content = [paragraph('起霧了'), paragraph('船 docked'), paragraph('雨')];
    let editor: Editor | undefined;
    let stats: ReturnType<typeof useEditorStats> | undefined;
    const Page = () => {
      const [ready, setReady] = useState<Editor>();
      editor = ready;
      stats = useEditorStats(ready, content);
      return <SlateEditor value={content} onChange={() => {}} onEditorReady={setReady} />;
    };
    renderWithProviders(<Page />);
    expect(stats).toMatchObject({ wordCount: 6, lineCount: 3 });

    await act(async () => {
      Transforms.select(editor!, { path: [1, 0], offset: 2 });
      await new Promise(done => setTimeout(done, 50));
    });
    expect(stats!.cursorPosition).toEqual({ line: 2, column: 3 });
  });
});

describe('側邊欄', () => {
  it('目前的書不附上假的進度', async () => {
    mockTauriCommand('get_project_by_id', () => createMockTauriProject({ name: '霧港', type: 'fantasy' }));
    const { store, container } = renderWithProviders(<Layout>x</Layout>);
    await act(async () => { await store.dispatch(fetchProjectById('test-project-1')); });
    expect(screen.getAllByText('霧港').length).toBeGreaterThan(0);
    expect(container.querySelector('[style*="width: 60%"]')).toBeNull();
  });
});

it('空白章節不會多出一個孤零零的 0', () => {
  const chapter = {
    id: 'c1', projectId: 'p1', title: '第一章', content: [], order: 1, chapterNumber: 1, wordCount: 0,
    createdAt: '2025-01-01', updatedAt: '2025-01-01',
  } as unknown as Chapter;
  renderWithProviders(<ChapterList chapters={[chapter]} selectedChapterId={null}
    onSelectChapter={() => {}} onCreateChapter={() => {}} onReorderChapters={() => {}} />);
  expect(screen.queryByText('0')).not.toBeInTheDocument();
  expect(screen.getByText('第一章')).toBeInTheDocument();
});
