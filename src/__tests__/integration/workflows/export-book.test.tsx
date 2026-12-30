import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriChapter, mockTauriCommand } from '../setup';
import EPubGenerationModal from '../../../renderer/src/components/Modals/EPubGenerationModal';
import PDFGenerationModal from '../../../renderer/src/components/Modals/PDFGenerationModal';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';

/**
 * 以前後端說失敗，畫面照樣說成功；頁數永遠是 1；
 * 進度條是計時器演出來的，大部分選項送到後端就被忽略。
 */
describe('匯出作品', () => {
  const project = {
    id: 'p1', name: '城堡', description: '', type: 'isekai',
    createdAt: '2026-08-05T00:00:00Z', updatedAt: '2026-08-05T00:00:00Z',
  };
  const other = { ...project, id: 'p2', name: '大海' };
  const chapter = (id: string, text: string) => createMockTauriChapter({
    id, title: id, content: JSON.stringify([{ type: 'paragraph', children: [{ text }] }]),
  });

  const open = (dialog: React.ReactElement, chapters: unknown[] = [chapter('第一章', '很久以前')]) => {
    mockTauriCommand('get_chapters_by_project_id', () => chapters);
    renderWithProviders(<>{dialog}<NotificationContainer /></>, {
      preloadedState: { projects: { projects: [project, other], currentProject: project, loading: false, error: null } },
    });
  };
  const start = async (name: string) => {
    const button = screen.getByRole('button', { name });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
  };

  it('PDF 把選項送到後端，完成後顯示真正的章數與頁數，並標出檔案', async () => {
    const sent = jest.fn();
    const shown = jest.fn();
    mockTauriCommand('generate_pdf_chrome', args => {
      sent(args);
      return { title: '城堡', file_path: '/d/城堡.pdf', file_size: 3 * 1024 * 1024, chapter_count: 1, page_count: 12 };
    });
    mockTauriCommand('show_in_folder', args => { shown(args?.path); });
    open(<PDFGenerationModal />);

    fireEvent.change(await screen.findByLabelText('頁面大小'), { target: { value: 'Letter' } });
    fireEvent.change(screen.getByLabelText(/字體大小/), { target: { value: '16' } });
    fireEvent.change(screen.getByLabelText('章節分頁'), { target: { value: 'spaced' } });
    fireEvent.change(screen.getByLabelText('插畫位置'), { target: { value: 'gallery' } });
    fireEvent.change(screen.getByLabelText(/作者名稱/), { target: { value: '林' } });
    fireEvent.click(screen.getByLabelText('加上封面頁'));
    await start('真理銘刻');

    expect(await screen.findByText('《城堡》PDF 匯出完成')).toBeInTheDocument();
    expect(screen.getByText(/1 章，12 頁，3\.0 MB/)).toBeInTheDocument();
    expect(sent).toHaveBeenCalledWith({
      projectId: 'p1',
      options: {
        page_size: 'Letter', font_size: 16, chapter_break: 'spaced',
        illustrations: 'gallery', author: '林', include_cover: false,
      },
    });
    await waitFor(() => expect(shown).toHaveBeenCalledWith('/d/城堡.pdf'));
  });

  it('失敗時留在視窗裡說原因，可以再試一次', async () => {
    mockTauriCommand('generate_pdf_chrome', () => { throw new Error('匯出 PDF 需要 Google Chrome'); });
    open(<PDFGenerationModal />);
    await start('真理銘刻');

    expect(await screen.findByRole('alert')).toHaveTextContent('匯出 PDF 需要 Google Chrome');
    expect(screen.queryByText(/匯出完成/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '真理銘刻' })).toBeEnabled();
  });

  it.each([
    ['embedded', { embed_font: true }],
    ['pingfang', { embed_font: false, font_family: 'PingFang TC' }],
  ])('EPUB 選的字型 %s 真的會用上', async (font, expected) => {
    const sent = jest.fn();
    mockTauriCommand('generate_epub', args => {
      sent(args?.options);
      return { title: '城堡', file_path: '/d/城堡.epub', file_size: 2048, chapter_count: 1 };
    });
    mockTauriCommand('show_in_folder', () => { throw new Error('找不到'); });
    open(<EPubGenerationModal />);
    fireEvent.change(await screen.findByLabelText('字型'), { target: { value: font } });
    await start('展開虛數空間');

    expect(await screen.findByText('《城堡》EPUB 匯出完成')).toBeInTheDocument();
    expect(screen.getByText(/1 章，2 KB/)).toBeInTheDocument();
    expect(sent).toHaveBeenCalledWith(expect.objectContaining(expected));
  });

  it.each([
    ['沒有章節', [], '這本作品還沒有章節'],
    ['整本空白', [chapter('第一章', ' ')], '所有章節都還沒有內容'],
  ])('%s就不能匯出', async (_, chapters, reason) => {
    open(<EPubGenerationModal />, chapters);
    expect(await screen.findByRole('alert')).toHaveTextContent(reason);
    expect(screen.getByRole('button', { name: '展開虛數空間' })).toBeDisabled();
  });

  it('有空白章節會點名，但不擋', async () => {
    open(<EPubGenerationModal />, [chapter('第一章', '字'), chapter('第二章', '')]);
    expect(await screen.findByText(/空白的：第二章/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展開虛數空間' })).toBeEnabled();
  });

  it('換作品之後，前一本比較晚回來的檢查結果不算數', async () => {
    let answerFirst: (chapters: unknown[]) => void = () => {};
    mockTauriCommand('get_chapters_by_project_id', args =>
      args?.projectId === 'p1' ? new Promise(resolve => { answerFirst = resolve; }) : [chapter('海', '浪')]);
    renderWithProviders(<EPubGenerationModal />, {
      preloadedState: { projects: { projects: [project, other], currentProject: project, loading: false, error: null } },
    });
    fireEvent.change(screen.getByLabelText('選擇作品'), { target: { value: 'p2' } });
    const button = screen.getByRole('button', { name: '展開虛數空間' });
    await waitFor(() => expect(button).toBeEnabled());
    await act(async () => answerFirst([]));
    expect(button).toBeEnabled();
  });
});
