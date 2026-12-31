import { act, createEvent, fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { createMockTauriChapter, createMockTauriProject, mockTauriCommand } from '../setup';
import { renderWithProviders } from '../utils/renderWithProviders';
import ProjectEditor from '../../../renderer/src/pages/ProjectEditor/ProjectEditor';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';
import { ignoreDroppedFiles } from '../../../renderer/src/utils/ignoreDroppedFiles';

type Stored = { id: string; title: string; order_index: number; chapter_number: number; created_at?: string };

/** 假的資料庫：重新排序、新增、刪除都照真的後端那樣改 */
function database(titles: string[], numbers = titles.map((_, index) => index + 1)) {
  let chapters: Stored[] = titles.map((title, index) => ({
    id: title, title, order_index: index + 1, chapter_number: numbers[index],
  }));
  const calls: Array<[string, unknown]> = [];
  const full = (chapter: Stored) => createMockTauriChapter({ project_id: 'p1', ...chapter });
  mockTauriCommand('get_project_by_id', () => createMockTauriProject({ id: 'p1' }));
  mockTauriCommand('get_chapters_by_project_id', () => chapters.map(full));
  mockTauriCommand('get_chapter_by_id', args => full(chapters.find(c => c.id === args?.id)!));
  mockTauriCommand('reorder_chapters', args => {
    calls.push(['reorder', args]);
    const ids = args?.chapterIds as string[];
    chapters = chapters.map(c => ({ ...c, order_index: ids.indexOf(c.id) + 1, chapter_number: ids.indexOf(c.id) + 1 }));
  });
  mockTauriCommand('update_chapter', args => { calls.push(['update', args?.chapter]); });
  mockTauriCommand('delete_chapter', args => { chapters = chapters.filter(c => c.id !== args?.id); });
  mockTauriCommand('create_chapter', args => {
    const asked = args?.chapter as { title: string; order_index?: number };
    calls.push(['create', asked]);
    const order = asked.order_index ?? Math.max(0, ...chapters.map(c => c.order_index)) + 1;
    chapters.push({ id: asked.title, title: asked.title, order_index: order, chapter_number: order });
    return asked.title;
  });
  return calls;
}

const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[draggable]'));
const row = (title: string) => rows().find(r => r.querySelector('h3')?.textContent === title)!;
const list = () => rows().map(r => `${r.querySelector('span')?.textContent}.${r.querySelector('h3')?.textContent}`);

async function open() {
  renderWithProviders(
    <>
      <Routes><Route path="/project/:id" element={<ProjectEditor />} /></Routes>
      <NotificationContainer />
    </>,
    { initialEntries: ['/project/p1'] },
  );
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
}

const drag = async (from: string, to: string) => {
  const dataTransfer = { setData: jest.fn(), effectAllowed: '', dropEffect: '' };
  fireEvent.dragStart(row(from), { dataTransfer });
  // 沒有擋下預設動作，真的瀏覽器就不會送出 drop
  expect(fireEvent.dragOver(row(to), { dataTransfer })).toBe(false);
  await act(async () => { fireEvent.drop(row(to), { dataTransfer }); });
};

const batch = async (action: string) => {
  fireEvent.click(screen.getByTitle('批次操作'));
  await act(async () => { fireEvent.click(screen.getByText(action)); });
};

const reordered = (calls: Array<[string, unknown]>) =>
  calls.filter(([name]) => name === 'reorder').map(([, args]) => (args as { chapterIds: string[] }).chapterIds.join(''));

describe('拖曳調整章節順序', () => {
  it.each([
    ['甲', '乙', '乙甲丙'],
    ['甲', '丙', '乙丙甲'],
    ['丙', '甲', '丙甲乙'],
    ['乙', '甲', '乙甲丙'],
  ])('把%s拖到%s，就排在那個位置', async (from, to, expected) => {
    const calls = database(['甲', '乙', '丙']);
    await open();
    await drag(from, to);
    expect(calls).toEqual([['reorder', { projectId: 'p1', chapterIds: [...expected] }]]);
    expect(list()).toEqual([...expected].map((title, index) => `${index + 1}.${title}`));
  });

  it('拖回自己身上，什麼都不寫', async () => {
    const calls = database(['甲', '乙']);
    await open();
    await drag('甲', '甲');
    expect(calls).toEqual([]);
  });

  it('放下來的不是章節，什麼都不寫', async () => {
    const calls = database(['甲', '乙']);
    await open();
    await act(async () => { fireEvent.drop(row('甲'), { dataTransfer: { getData: () => '別處的文字' } }); });
    expect(calls).toEqual([]);
  });

  it('搜尋時拖曳，沒列出來的章節也留在原本的位置', async () => {
    const calls = database(['霧一', '雨', '霧二']);
    await open();
    fireEvent.change(screen.getByPlaceholderText('搜尋章節...'), { target: { value: '霧' } });
    expect(list()).toEqual(['1.霧一', '3.霧二']);
    await drag('霧二', '霧一');
    expect(reordered(calls)).toEqual(['霧二霧一雨']);
  });

  it('沒寫進去就說原因，清單不動', async () => {
    database(['甲', '乙']);
    await open();
    mockTauriCommand('reorder_chapters', () => { throw new Error('磁碟空間不足'); });
    await drag('乙', '甲');
    expect(await screen.findByText(/磁碟空間不足/)).toBeInTheDocument();
    expect(list()).toEqual(['1.甲', '2.乙']);
  });
});

describe('把東西拖到稿子上放開', () => {
  const dropOnManuscript = async (carried: Record<string, string>) => {
    const text = document.querySelector('[data-slate-string]')!;
    const caret = document.createRange();
    caret.setStart(text.firstChild!, 2);
    Object.assign(document, { caretRangeFromPoint: () => caret });
    const event = createEvent.drop(text, { dataTransfer: { getData: (type: string) => carried[type] ?? '' } });
    await act(async () => {
      fireEvent(text, Object.assign(event, { clientX: 1, clientY: 1 }));
      // 放下之後編輯器隔一下才會取得焦點
      await new Promise(resolve => setTimeout(resolve, 30));
    });
    // 不留到自動存檔才寫，免得寫進下一條測試
    await act(async () => { fireEvent.click(screen.getByTitle('儲存 (Ctrl+S)')); });
    return document.querySelector('[data-slate-editor]')!.textContent;
  };
  afterEach(() => { Reflect.deleteProperty(document, 'caretRangeFromPoint'); });

  it('章節不會變成稿子裡的一串字', async () => {
    database(['甲', '乙']);
    await open();
    const carried: Record<string, string> = {};
    fireEvent.dragStart(row('乙'), { dataTransfer: { setData: (type: string, value: string) => { carried[type] = value; } } });
    expect(Object.keys(carried)).toHaveLength(1);
    expect(await dropOnManuscript(carried)).toBe('這是第一章的內容。');
  });

  it('別處的文字照樣拖得進來', async () => {
    database(['甲', '乙']);
    await open();
    expect(await dropOnManuscript({ 'text/plain': '霧' })).toBe('這是霧第一章的內容。');
  });
});

describe('第幾章', () => {
  it('照現在的位置算，不看存著的舊編號', async () => {
    database(['丙', '甲'], [3, 1]);
    await open();
    expect(list()).toEqual(['1.丙', '2.甲']);
    fireEvent.click(row('丙'));
    expect(screen.getByRole('heading', { name: '第 1 章' })).toBeInTheDocument();
    fireEvent.click(row('甲'));
    expect(screen.getByRole('heading', { name: '第 2 章' })).toBeInTheDocument();
  });

  it('換順序後，編輯器標示的章數跟著變', async () => {
    database(['甲', '乙', '丙']);
    await open();
    fireEvent.click(row('甲'));
    await batch('反轉章節順序');
    expect(screen.getByRole('heading', { name: '第 3 章' })).toBeInTheDocument();
  });

  it('換順序後，上一章、下一章照新的順序走', async () => {
    database(['甲', '乙', '丙']);
    await open();
    fireEvent.click(row('丙'));
    await drag('丙', '甲');
    expect(screen.getByTitle('上一章')).toBeDisabled();
    fireEvent.click(screen.getByTitle('下一章'));
    expect(screen.getByRole('heading', { name: '第 2 章' })).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('下一章'));
    expect(screen.getByRole('heading', { name: '第 3 章' })).toBeInTheDocument();
    expect(screen.getByTitle('下一章')).toBeDisabled();
  });

  it('刪掉正在寫的這章，換到現在的第一章', async () => {
    database(['甲', '乙', '丙']);
    await open();
    await batch('反轉章節順序');
    fireEvent.click(row('乙'));
    fireEvent.click(screen.getByRole('button', { name: '「乙」的選單' }));
    fireEvent.click(screen.getByText('刪除章節'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '刪除' })); });
    expect(list()).toEqual(['1.丙', '2.甲']);
    expect(screen.getByRole('heading', { name: '第 1 章' })).toBeInTheDocument();
  });

  it('刪掉中間一章再新增，新的排在最後而且不重號', async () => {
    const calls = database(['甲', '乙', '丙']);
    await open();
    fireEvent.click(screen.getByRole('button', { name: '「乙」的選單' }));
    fireEvent.click(screen.getByText('刪除章節'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '刪除' })); });
    expect(list()).toEqual(['1.甲', '2.丙']);

    fireEvent.click(screen.getByTitle('新增章節'));
    fireEvent.change(await screen.findByPlaceholderText(/章節標題/), { target: { value: '丁' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '創建章節' })); });
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toMatchObject({ title: '丁', order_index: undefined });
    expect(list()).toEqual(['1.甲', '2.丙', '3.丁']);
  });
});

describe('批次排序', () => {
  it('排完可以復原', async () => {
    const calls = database(['乙', '甲', '丙']);
    await open();
    fireEvent.click(screen.getByTitle('批次操作'));
    expect(screen.queryByText('復原剛才的排序')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle('批次操作'));

    await batch('反轉章節順序');
    expect(list()).toEqual(['1.丙', '2.甲', '3.乙']);
    await batch('復原剛才的排序');
    expect(list()).toEqual(['1.乙', '2.甲', '3.丙']);
    expect(reordered(calls)).toEqual(['丙甲乙', '乙甲丙']);
  });

  it('刪掉一章又新增一章之後，不能再復原', async () => {
    database(['甲', '乙', '丙']);
    await open();
    await batch('反轉章節順序');
    fireEvent.click(screen.getByRole('button', { name: '「乙」的選單' }));
    fireEvent.click(screen.getByText('刪除章節'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '刪除' })); });
    fireEvent.click(screen.getByTitle('新增章節'));
    fireEvent.change(await screen.findByPlaceholderText(/章節標題/), { target: { value: '丁' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '創建章節' })); });
    expect(list()).toEqual(['1.丙', '2.甲', '3.丁']);
    fireEvent.click(screen.getByTitle('批次操作'));
    expect(screen.getByText('反轉章節順序')).toBeInTheDocument();
    expect(screen.queryByText('復原剛才的排序')).not.toBeInTheDocument();
  });

  it('按創建日期排序時，先寫的在前面', async () => {
    database(['後來寫的', '先寫的']);
    mockTauriCommand('get_chapters_by_project_id', () => [
      createMockTauriChapter({ id: '後', project_id: 'p1', title: '後來寫的', order_index: 1, created_at: '2026-02-01T00:00:00Z' }),
      createMockTauriChapter({ id: '先', project_id: 'p1', title: '先寫的', order_index: 2, created_at: '2026-01-01T00:00:00Z' }),
    ]);
    await open();
    await batch('按創建日期排序');
    expect(list()).toEqual(['1.先寫的', '2.後來寫的']);
  });

  it('按標題排序時，第 10 章排在第 2 章後面', async () => {
    database(['第10章', '第2章', '第1章']);
    await open();
    await batch('按標題排序');
    expect(list()).toEqual(['1.第1章', '2.第2章', '3.第10章']);
  });

  it('存好之後才說完成', async () => {
    database(['甲', '乙']);
    await open();
    mockTauriCommand('reorder_chapters', () => { throw new Error('資料庫忙碌'); });
    await batch('反轉章節順序');
    expect(await screen.findByText(/資料庫忙碌/)).toBeInTheDocument();
    expect(screen.queryByText(/排序完成|已反轉/)).not.toBeInTheDocument();
  });

  it('只有一章時沒有批次排序', async () => {
    database(['甲']);
    await open();
    expect(screen.queryByTitle('批次操作')).not.toBeInTheDocument();
  });
});

describe('在「管理章節」改順序', () => {
  const manage = async (title: string) => {
    fireEvent.click(screen.getByRole('button', { name: `「${title}」的選單` }));
    fireEvent.click(screen.getByText('管理章節'));
    return screen.findByRole('spinbutton');
  };

  it('順序有空號時，顯示的是第幾個位置', async () => {
    database(['甲', '乙', '丙']);
    await open();
    fireEvent.click(screen.getByRole('button', { name: '「乙」的選單' }));
    fireEvent.click(screen.getByText('刪除章節'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '刪除' })); });
    expect(await manage('丙')).toHaveValue(2);
  });

  it('改了位置才重新排序，名稱另外存', async () => {
    const calls = database(['甲', '乙', '丙']);
    await open();
    fireEvent.change(await manage('甲'), { target: { value: '3' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '儲存變更' })); });
    expect(reordered(calls)).toEqual(['乙丙甲']);
    expect(list()).toEqual(['1.乙', '2.丙', '3.甲']);
    const [, sent] = calls.find(([name]) => name === 'update')!;
    expect(sent).toMatchObject({ id: '甲', title: '甲' });
    expect(sent).not.toHaveProperty('order_index');
  });

  it('只改名稱就不重新排序', async () => {
    const calls = database(['甲', '乙']);
    await open();
    await manage('甲');
    fireEvent.change(screen.getByPlaceholderText('輸入章節標題'), { target: { value: '序' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '儲存變更' })); });
    expect(calls.map(([name]) => name)).toEqual(['update']);
  });

  it('名稱存好了、順序沒動，兩件事分開說', async () => {
    database(['甲', '乙', '丙']);
    await open();
    mockTauriCommand('reorder_chapters', () => { throw new Error('磁碟空間不足'); });
    fireEvent.change(await manage('甲'), { target: { value: '3' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '儲存變更' })); });
    expect(screen.getByText('名稱和狀態已經存好，順序沒有變動：磁碟空間不足')).toBeInTheDocument();
    expect(list()).toEqual(['1.甲', '2.乙', '3.丙']);
  });

  it('名稱沒存進去就說原因，順序也不動', async () => {
    const calls = database(['甲', '乙', '丙']);
    await open();
    mockTauriCommand('update_chapter', () => { throw new Error('資料庫忙碌'); });
    fireEvent.change(await manage('甲'), { target: { value: '3' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '儲存變更' })); });
    expect(screen.getByText('沒有存進去：資料庫忙碌')).toBeInTheDocument();
    expect(reordered(calls)).toEqual([]);
  });

  it('名稱還在存的時候換了順序，存好後不會跳回舊位置', async () => {
    database(['甲', '乙', '丙']);
    await open();
    let finish = () => {};
    mockTauriCommand('update_chapter', () => new Promise<void>(resolve => { finish = resolve; }));
    await manage('甲');
    fireEvent.click(screen.getByRole('button', { name: '儲存變更' }));
    await batch('反轉章節順序');
    await act(async () => { finish(); });
    expect(list()).toEqual(['1.丙', '2.乙', '3.甲']);
  });
});

it('把檔案拖進視窗時，不會打開那個檔案', () => {
  const stop = ignoreDroppedFiles();
  const dropped = (types: string[], kind: 'drop' | 'dragOver' = 'drop') => {
    const event = createEvent[kind](document.body, { dataTransfer: { types } });
    fireEvent(document.body, event);
    return event.defaultPrevented;
  };
  expect(dropped(['Files'], 'dragOver')).toBe(true);
  expect(dropped(['Files'])).toBe(true);
  expect(dropped(['text/plain'])).toBe(false);
  stop();
  expect(dropped(['Files'])).toBe(false);
});
