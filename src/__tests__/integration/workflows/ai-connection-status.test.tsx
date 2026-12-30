import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createEditor, type Editor } from 'slate';
import { withHistory } from 'slate-history';
import { withReact } from 'slate-react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import Layout from '../../../renderer/src/components/Layout/Layout';
import Dashboard from '../../../renderer/src/pages/Dashboard/Dashboard';
import AIWritingPanel from '../../../renderer/src/components/Editor/AIWritingPanel';
import { fetchAIProviders, setActiveProvider } from '../../../renderer/src/store/slices/aiSlice';
import { openModal } from '../../../renderer/src/store/slices/uiSlice';
import { createAppStore } from '../../../renderer/src/store/store';

jest.mock('../../../renderer/src/index.css', () => ({}), { virtual: true });
jest.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => new Proxy({}, { get: () => async () => () => {} }),
}));

const service = (id: string, name: string) => ({
  id, name, provider_type: 'openai', model: 'gpt-x', is_enabled: true, has_api_key: true,
});
const REFUSED = '沒有取得鑰匙圈的授權。請再試一次，跳出視窗時按「永遠允許」';
const answer = { success: true, models: [{ id: 'gpt-x' }, { id: 'gpt-y' }] };

/** 總覽、側邊欄、底部狀態列各說了什麼 */
const shown = () => (document.body.textContent ?? '').match(/已連接|未連接|連線中/g) ?? [];
const settle = (ms = 0) => act(async () => { await new Promise(done => setTimeout(done, ms)); });

// fetchAIProviders 兩秒內不會重抓，每個測試往後推一點
let now = Date.now();
beforeEach(() => {
  now += 10_000;
  jest.spyOn(Date, 'now').mockReturnValue(now);
  localStorage.clear();
  document.body.innerHTML = '';
  mockTauriCommand('get_ai_providers', () => ({ success: true, providers: [service('a', '甲'), service('b', '乙')] }));
});
afterEach(() => jest.restoreAllMocks());

async function connect(store: ReturnType<typeof createAppStore>, id = 'a') {
  await act(async () => {
    await store.dispatch(fetchAIProviders());
    await store.dispatch(setActiveProvider(id));
  });
}

it('從啟動到連上：等待時說連線中，被拒絕時說原因，再試一次就好', async () => {
  const replies: { allow: () => void; refuse: () => void }[] = [];
  mockTauriCommand('get_available_models', () => new Promise((resolve, reject) => {
    replies.push({ allow: () => resolve(answer), refuse: () => reject(REFUSED) });
  }));
  document.body.innerHTML = '<div id="root"></div>';
  await act(async () => { await import('../../../renderer/src/main-stable'); });
  await settle(200);
  expect(shown()).toEqual(['連線中', '連線中', '連線中']);

  // 等得久，多半是授權視窗開著
  expect(document.body.textContent).not.toContain('鑰匙圈');
  await settle(2100);
  expect(document.body.textContent).toContain('鑰匙圈');

  await act(async () => { replies.shift()!.refuse(); });
  expect(shown()).toEqual(['未連接', '未連接', '未連接']);
  expect(screen.getByText(REFUSED)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '再試一次' }));
  await settle();
  expect(shown()).toEqual(['連線中', '連線中', '連線中']);
  expect(screen.queryByText(REFUSED)).not.toBeInTheDocument();
  await act(async () => { replies.shift()!.allow(); });
  expect(shown()).toEqual(['已連接', '已連接', '已連接']);
  await settle(2100);
  expect(document.body.textContent).not.toContain('鑰匙圈');
}, 30_000);

it('連得很快時，總覽不會把剛讀到的模型清掉', async () => {
  localStorage.setItem('ai_default_provider', 'a');
  mockTauriCommand('get_available_models', () => answer);
  const { store } = renderWithProviders(<Layout><Dashboard /></Layout>);
  await connect(store);
  expect(shown()).toEqual(['已連接', '已連接', '已連接']);
  await settle(200);
  expect(shown()).toEqual(['已連接', '已連接', '已連接']);
});

it('續寫面板後來連上了，側邊欄和狀態列也跟著更新；面板連不上也一樣', async () => {
  mockTauriCommand('get_available_models', () => { throw new Error(REFUSED); });
  const store = createAppStore();
  await connect(store);
  const editor = withHistory(withReact(createEditor()));
  editor.children = [{ type: 'paragraph', children: [{ text: '起霧了' }] }];
  const panel = <AIWritingPanel projectId="p1" chapterId="c1" editor={editor as Editor} />;

  mockTauriCommand('get_available_models', () => answer);
  const first = renderWithProviders(<Layout>{panel}</Layout>, { store });
  await screen.findByText('gpt-y');
  expect(shown()).toEqual(['已連接', '已連接']);
  first.unmount();

  mockTauriCommand('get_available_models', () => { throw new Error(REFUSED); });
  renderWithProviders(<Layout>{panel}</Layout>, { store });
  await screen.findByText(`讀不到模型清單：${REFUSED}`);
  expect(shown()).toEqual(['未連接', '未連接']);
});

it('啟動時的連線還卡在授權，續寫面板先連上了，就算連上', async () => {
  const waiting: ((value: unknown) => void)[] = [];
  mockTauriCommand('get_available_models', () => new Promise(done => { waiting.push(done); }));
  const store = createAppStore();
  await act(async () => { await store.dispatch(fetchAIProviders()); });
  act(() => { store.dispatch(setActiveProvider('a')); });
  const editor = withHistory(withReact(createEditor()));
  renderWithProviders(
    <Layout><AIWritingPanel projectId="p1" chapterId="c1" editor={editor as Editor} /></Layout>, { store },
  );
  expect(shown()).toEqual(['連線中', '連線中']);
  await act(async () => { waiting[1](answer); });
  expect(shown()).toEqual(['已連接', '已連接']);
});

it('換了服務之後，前一個服務晚到的回答不算數', async () => {
  const replies: Record<string, (value: unknown) => void> = {};
  mockTauriCommand('get_available_models', args => new Promise(done => { replies[String(args?.providerId)] = done; }));
  const { store } = renderWithProviders(<Layout>x</Layout>);
  await act(async () => { await store.dispatch(fetchAIProviders()); });
  act(() => { store.dispatch(setActiveProvider('a')); store.dispatch(setActiveProvider('b')); });
  await act(async () => { replies.b(answer); });
  await act(async () => { replies.a({ success: false, error: '太晚了' }); });
  expect(store.getState().ai.currentProviderId).toBe('b');
  expect(shown()).toEqual(['已連接', '已連接']);
});

describe('在 AI 設定裡', () => {
  async function openSettings() {
    mockTauriCommand('get_supported_ai_provider_types', () => ['openai']);
    const view = renderWithProviders(<Layout>x</Layout>);
    await connect(view.store);
    act(() => { view.store.dispatch(openModal('aiSettings')); });
    await screen.findByRole('heading', { name: '乙' });
    return view;
  }

  it('把另一個服務設為預設，就直接連過去', async () => {
    const asked: string[] = [];
    mockTauriCommand('get_available_models', args => { asked.push(String(args?.providerId)); return answer; });
    const { store } = await openSettings();
    fireEvent.click(screen.getAllByRole('button', { name: '設為預設' }).at(-1)!);
    await waitFor(() => expect(asked.at(-1)).toBe('b'));
    await settle();
    expect(store.getState().ai).toMatchObject({ currentProviderId: 'b', currentModel: 'gpt-x' });
    expect(shown().slice(0, 1)).not.toContain('未連接');
  });

  it('改好使用中服務的設定，就重新連線', async () => {
    mockTauriCommand('get_available_models', () => { throw new Error('金鑰不正確'); });
    mockTauriCommand('update_ai_provider', () => ({ success: true }));
    await openSettings();
    expect(shown()).toContain('未連接');
    mockTauriCommand('get_available_models', () => answer);
    fireEvent.click(screen.getAllByText('編輯')[0]);
    fireEvent.click(await screen.findByText('更新'));
    await waitFor(() => expect(shown()).not.toContain('未連接'));
  });
});
