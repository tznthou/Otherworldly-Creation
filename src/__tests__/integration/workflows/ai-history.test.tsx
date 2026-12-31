import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createEditor, type Editor } from 'slate';
import { withReact } from 'slate-react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import AIWritingPanel from '../../../renderer/src/components/Editor/AIWritingPanel';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';
import { fetchAIProviders, setCurrentProvider } from '../../../renderer/src/store/slices/aiSlice';
import { createAppStore } from '../../../renderer/src/store/store';

interface Row { id: string; project_id: string; chapter_id: string; model: string; prompt: string; generated_text: string; selected: boolean; created_at: string }

/** 資料庫裡的生成歷史，查詢、標記、刪除都真的改到它 */
let rows: Row[];
let answer: boolean;

const record = (chapter: string, n: number): Row => ({
  id: `${chapter}-${n}`, project_id: 'p1', chapter_id: chapter, model: 'gpt-x', prompt: '接著寫',
  generated_text: `${chapter} 的第 ${n} 次`, selected: false,
  created_at: new Date(Date.UTC(2026, 11, 31, 0, n)).toISOString(),
});
const records = (chapter: string, count: number) => Array.from({ length: count }, (_, i) => record(chapter, i + 1));

beforeEach(() => {
  rows = [];
  answer = true;
  mockTauriCommand('plugin:dialog|confirm', () => answer);
  mockTauriCommand('get_ai_providers', () => ({ success: true, providers: [] }));
  mockTauriCommand('query_ai_history', args => {
    const { project_id, chapter_id, selected_only, limit, offset } = args?.request as Record<string, never>;
    return rows
      .filter(row => row.project_id === project_id && row.chapter_id === chapter_id && (!selected_only || row.selected))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(offset, offset + limit);
  });
  mockTauriCommand('mark_ai_history_selected', args => {
    rows = rows.map(row => ({ ...row, selected: Boolean(args?.selected) && row.id === args?.historyId }));
  });
  mockTauriCommand('delete_ai_history', args => { rows = rows.filter(row => row.id !== args?.historyId); });
  mockTauriCommand('cleanup_ai_history', args => {
    const kept = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, args?.keepCount as number);
    const removed = rows.length - kept.length;
    rows = kept;
    return removed;
  });
});

const panel = (chapterId: string) => (
  <><AIWritingPanel projectId="p1" chapterId={chapterId} /><NotificationContainer /></>
);

async function openHistory(chapterId = 'c1') {
  const view = renderWithProviders(panel(chapterId));
  fireEvent.click(screen.getByRole('button', { name: '查看歷史' }));
  await waitFor(() => expect(screen.queryByText('載入歷史記錄中...')).not.toBeInTheDocument());
  return view;
}
const shown = () => screen.queryAllByText(/^c\d 的第 \d+ 次$/).map(one => one.textContent);
const press = async (button: HTMLElement) => { await act(async () => { fireEvent.click(button); }); };

it('標記一筆之後可以取消', async () => {
  rows = records('c1', 2);
  await openHistory();
  await press(screen.getAllByTitle('標記為選擇')[1]);
  await press(screen.getByTitle('標記為選擇'));
  expect(screen.getAllByText('已選擇')).toHaveLength(1);
  expect(rows.filter(row => row.selected).map(row => row.id)).toEqual(['c1-2']);

  await press(screen.getByTitle('取消選擇'));
  expect(screen.queryByText('已選擇')).not.toBeInTheDocument();
  expect(rows.some(row => row.selected)).toBe(false);

  await press(screen.getByTitle('篩選選項'));
  await press(screen.getByLabelText('只顯示已選擇的記錄'));
  expect(screen.getByText('沒有標記過的記錄')).toBeInTheDocument();
});

it('翻到沒有東西的那一頁，還能翻回來', async () => {
  rows = records('c1', 20);
  await openHistory();
  expect(shown()).toHaveLength(20);
  expect(screen.getByRole('button', { name: '上一頁' })).toBeDisabled();
  await press(screen.getByRole('button', { name: '下一頁' }));
  expect(shown()).toHaveLength(0);
  expect(screen.getByText('這一頁沒有記錄了')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '下一頁' })).toBeDisabled();
  await press(screen.getByRole('button', { name: '上一頁' }));
  expect(shown()).toHaveLength(20);
});

it('換一章或換篩選條件，從第一頁看起', async () => {
  rows = [...records('c1', 25), ...records('c2', 2)];
  rows[24].selected = true;
  const { rerender } = await openHistory();
  expect(screen.getByText('這一頁 20 筆')).toBeInTheDocument();
  await press(screen.getByRole('button', { name: '下一頁' }));
  expect(shown()).toHaveLength(5);
  expect(screen.getByText('這一頁 5 筆')).toBeInTheDocument();

  await press(screen.getByTitle('篩選選項'));
  await press(screen.getByLabelText('只顯示已選擇的記錄'));
  expect(shown()).toEqual(['c1 的第 25 次']);
  await press(screen.getByLabelText('只顯示已選擇的記錄'));
  await press(screen.getByRole('button', { name: '下一頁' }));

  await act(async () => { rerender(panel('c2')); });
  expect(shown()).toEqual(['c2 的第 2 次', 'c2 的第 1 次']);
});

it('讀不到的時候說原因，不說沒有記錄', async () => {
  mockTauriCommand('query_ai_history', () => { throw new Error('資料庫忙碌'); });
  await openHistory();
  expect(screen.getByText(/資料庫忙碌/)).toBeInTheDocument();
  expect(screen.queryByText('暫無 AI 生成歷史記錄')).not.toBeInTheDocument();
});

it('刪除前先問；刪不掉就說，那一筆還在', async () => {
  rows = records('c1', 1);
  await openHistory();
  answer = false;
  await press(screen.getByTitle('刪除記錄'));
  expect(rows).toHaveLength(1);

  answer = true;
  mockTauriCommand('delete_ai_history', () => { throw new Error('資料庫忙碌'); });
  await press(screen.getByTitle('刪除記錄'));
  expect(screen.getByText('刪除失敗')).toBeInTheDocument();
  expect(shown()).toHaveLength(1);

  mockTauriCommand('delete_ai_history', () => { rows = []; });
  await press(screen.getByTitle('刪除記錄'));
  expect(screen.getByText('暫無 AI 生成歷史記錄')).toBeInTheDocument();
});

it('清理只留最新的 50 筆，從第一頁看起', async () => {
  rows = records('c1', 55);
  await openHistory();
  await press(screen.getByRole('button', { name: '下一頁' }));
  await press(screen.getByRole('button', { name: '下一頁' }));
  expect(shown()).toHaveLength(15);
  answer = false;
  await press(screen.getByTitle('清理舊記錄'));
  expect(rows).toHaveLength(55);
  answer = true;
  await press(screen.getByTitle('清理舊記錄'));
  expect(rows.at(-1)?.id).toBe('c1-6');
  expect(shown()[0]).toBe('c1 的第 55 次');
  expect(screen.getByText('第 1 頁')).toBeInTheDocument();
});

it('寫出新的一段之後，開著的歷史馬上多一筆', async () => {
  rows = records('c1', 1);
  mockTauriCommand('get_ai_providers', () => ({
    success: true,
    providers: [{ id: 'svc', name: '我的服務', provider_type: 'openai', model: 'gpt-x', is_enabled: true, has_api_key: true }],
  }));
  mockTauriCommand('get_available_models', () => ({ success: true, models: [{ id: 'gpt-x' }] }));
  mockTauriCommand('generate_ai_text', () => {
    rows = [...rows, record('c1', 2)];
    return { success: true, generated_text: '新寫的一段' };
  });
  const editor = withReact(createEditor()) as Editor;
  editor.children = [{ type: 'paragraph', children: [{ text: '起霧了' }] }];
  const store = createAppStore();
  await act(async () => {
    await store.dispatch(fetchAIProviders());
    store.dispatch(setCurrentProvider('svc'));
  });
  renderWithProviders(<AIWritingPanel projectId="p1" chapterId="c1" editor={editor} />, { store });
  await press(screen.getByRole('button', { name: '查看歷史' }));
  await waitFor(() => expect(shown()).toEqual(['c1 的第 1 次']));

  await press(screen.getByRole('button', { name: /開始 AI 續寫/ }));
  await waitFor(() => expect(shown()).toEqual(['c1 的第 2 次', 'c1 的第 1 次']));
});
