import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { createMockTauriChapter, createMockTauriProject, mockTauriCommand } from '../setup';
import { renderWithProviders } from '../utils/renderWithProviders';
import ChapterStatusPage from '../../../renderer/src/pages/ChapterStatus/ChapterStatusPage';
import { fetchChaptersByProjectId, setCurrentChapter } from '../../../renderer/src/store/slices/chaptersSlice';
import ProjectEditor from '../../../renderer/src/pages/ProjectEditor/ProjectEditor';

const paragraphs = (...lines: string[]) => JSON.stringify(lines.map(text => ({ type: 'paragraph', children: [{ text }] })));

const open = (path: string, stored: Array<[title: string, content: string]>) => {
  mockTauriCommand('get_project_by_id', () => createMockTauriProject({ id: 'p1' }));
  mockTauriCommand('get_chapters_by_project_id', () => stored.map(([title, content], index) =>
    createMockTauriChapter({ id: title, project_id: 'p1', title, content, order_index: index + 1, chapter_number: index + 1 })));
  return renderWithProviders(
    <Routes>
      <Route path="/chapter-status/:projectId" element={<ChapterStatusPage />} />
      <Route path="/project/:id" element={<ProjectEditor />} />
    </Routes>,
    { initialEntries: [path] },
  );
};

const editorTitle = () => document.querySelector('[data-slate-editor]')?.textContent;

describe('章節管理頁', () => {
  it('字數跟編輯頁算的一樣：標點不算，英文一個單字算一個', async () => {
    const mixed: Array<[string, string]> = [['起霧', paragraphs('起霧了，「她」說。', 'good', 'morning', '走了。')]];
    open('/chapter-status/p1', mixed);
    expect(await screen.findByText('字數: 9')).toBeInTheDocument();
  });

  it('編輯頁的章節清單也是同一個數字', async () => {
    open('/project/p1', [['起霧', paragraphs('起霧了，「她」說。', 'good', 'morning', '走了。')]]);
    await waitFor(() => expect(editorTitle()).toContain('起霧了'));
    expect(screen.getAllByText(/^9 字$/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/^8 字$/)).not.toBeInTheDocument();
  });

  it('稿子裡混進看不懂的內容時，其他字照算，不會整本打不開', async () => {
    open('/chapter-status/p1', [['起霧', JSON.stringify([{ type: 'paragraph' }, { type: 'paragraph', children: [{ text: '起霧了' }, null] }])]]);
    expect(await screen.findByText('字數: 3')).toBeInTheDocument();
  });

  it('按哪一章的「編輯」就打開哪一章', async () => {
    open('/chapter-status/p1', [['甲', paragraphs('甲的稿子')], ['乙', paragraphs('乙的稿子')], ['丙', paragraphs('丙的稿子')]]);
    const edit = await screen.findAllByRole('button', { name: '編輯' });
    await act(async () => { fireEvent.click(edit[1]); });
    await waitFor(() => expect(editorTitle()).toContain('乙的稿子'));
  });

  it('編輯器原本開著別章，也會換過去', async () => {
    const { store } = open('/chapter-status/p1', [['甲', paragraphs('甲的稿子')], ['乙', paragraphs('乙的稿子')]]);
    await act(async () => {
      const chapters = await store.dispatch(fetchChaptersByProjectId('p1')).unwrap();
      store.dispatch(setCurrentChapter(chapters[0]));
    });
    const edit = await screen.findAllByRole('button', { name: '編輯' });
    await act(async () => { fireEvent.click(edit[1]); });
    await waitFor(() => expect(editorTitle()).toContain('乙的稿子'));
  });
});
