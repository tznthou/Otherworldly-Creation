import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createEditor, type Editor } from 'slate';
import { withHistory } from 'slate-history';
import { withReact } from 'slate-react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import Layout from '../../../renderer/src/components/Layout/Layout';
import Dashboard from '../../../renderer/src/pages/Dashboard/Dashboard';
import AIWritingPanel from '../../../renderer/src/components/Editor/AIWritingPanel';
import { TemplateImportWizard } from '../../../renderer/src/components/Templates/TemplateImportWizard';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';
import { connectAI, setCurrentModel } from '../../../renderer/src/store/slices/aiSlice';
import { openModal } from '../../../renderer/src/store/slices/uiSlice';
import { createAppStore } from '../../../renderer/src/store/store';

interface Service { id: string; name: string; model: string; is_enabled: boolean }

const service = (id: string, name: string, rest: Partial<Service> = {}): Service & Record<string, unknown> => ({
  id, name, model: `${id}-1`, is_enabled: true, provider_type: 'openai', has_api_key: true, key_needs_move: false,
  created_at: '', updated_at: '', ...rest,
});

/** 後端存著的服務，新增、修改、刪除都真的改到它 */
let saved: ReturnType<typeof service>[];

beforeEach(() => {
  localStorage.clear();
  saved = [];
  mockTauriCommand('get_ai_providers', () => ({ success: true, providers: saved.map(one => ({ ...one })) }));
  mockTauriCommand('get_supported_ai_provider_types', () => ['openai']);
  mockTauriCommand('get_available_models', args => ({
    success: true, models: [1, 2].map(n => ({ id: `${args?.providerId}-${n}` })),
  }));
  mockTauriCommand('create_ai_provider', args => {
    const made = service(`new${saved.length}`, '', args?.request as Partial<Service>);
    saved.push(made);
    return { success: true, data: made };
  });
  mockTauriCommand('update_ai_provider', args => {
    const request = args?.request as Service;
    saved = saved.map(one => (one.id === request.id ? { ...one, ...request } : one));
    return { success: true };
  });
  mockTauriCommand('delete_ai_provider', args => {
    saved = saved.filter(one => one.id !== args?.id);
    return { success: true };
  });
});

const editor = withHistory(withReact(createEditor())) as Editor;
editor.children = [{ type: 'paragraph', children: [{ text: '起霧了' }] }];

/** 寫到一半，打開 AI 設定 */
async function writeWithSettingsOpen(store = createAppStore()) {
  await act(async () => { await store.dispatch(connectAI()); });
  renderWithProviders(
    <><Layout><AIWritingPanel projectId="p1" chapterId="c1" editor={editor} /></Layout><NotificationContainer /></>,
    { store },
  );
  await act(async () => { store.dispatch(openModal('aiSettings')); });
  await screen.findByText('AI 提供者管理');
  await waitFor(() => expect(screen.queryByText('載入中...')).not.toBeInTheDocument());
  return store;
}

/** 續寫會用哪個服務、哪個模型 */
const writesWith = () => ({
  service: screen.getByText('AI 服務').nextSibling?.textContent,
  model: (screen.getByLabelText('AI 模型') as HTMLSelectElement).value,
});
const writeButton = () => screen.getByRole('button', { name: /開始 AI 續寫|請先|已停用/ });
const card = (name: string) => screen.getByRole('heading', { name }).closest('.rounded-lg') as HTMLElement;

async function add(name: string, model: string, enabled = true) {
  fireEvent.click(screen.getByText('+ 新增提供者'));
  fireEvent.change(screen.getByPlaceholderText('例如: OpenAI GPT-4'), { target: { value: name } });
  fireEvent.change(screen.getByPlaceholderText(/^例如: (gpt-4|llama3.2)$/), { target: { value: model } });
  if (!enabled) fireEvent.click(screen.getByLabelText('啟用此提供者'));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '新增' })); });
}

async function edit(name: string, change: () => void) {
  fireEvent.click(within(card(name)).getByText('編輯'));
  change();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '更新' })); });
}

async function remove(name: string) {
  fireEvent.click(within(card(name)).getByText('刪除'));
  const confirm = await screen.findByText(/確定要刪除/);
  await act(async () => {
    fireEvent.click(within(confirm.closest('.fixed') as HTMLElement).getByRole('button', { name: /刪除/ }));
  });
}

it('加了第一個服務，續寫馬上就能用，不必重開程式', async () => {
  await writeWithSettingsOpen();
  expect(writeButton()).toBeDisabled();
  await add('我的服務', 'new-1');
  await waitFor(() => expect(writesWith()).toEqual({ service: '我的服務', model: 'new-1' }));
  expect(writeButton()).toBeEnabled();
});

it('已經在用別的服務時再加一個，服務和模型一起換過去', async () => {
  saved = [service('a', '甲')];
  await writeWithSettingsOpen();
  expect(writesWith()).toEqual({ service: '甲', model: 'a-1' });
  await add('先不用', 'off-1', false);
  await screen.findByRole('heading', { name: '先不用' });
  expect(writesWith()).toEqual({ service: '甲', model: 'a-1' });
  await add('乙', 'new-1');
  await waitFor(() => expect(writesWith()).toEqual({ service: '乙', model: 'new-1' }));
  expect(within(card('乙')).getByText('使用中')).toBeInTheDocument();
  expect(within(card('甲')).getByText('已啟用')).toBeInTheDocument();
});

it('改沒在用的服務，使用中的服務和模型都不動', async () => {
  saved = [service('a', '甲'), service('b', '乙')];
  const store = await writeWithSettingsOpen();
  act(() => { store.dispatch(setCurrentModel('a-2')); });
  await edit('乙', () => fireEvent.change(screen.getByDisplayValue('b-1'), { target: { value: 'b-9' } }));
  await screen.findByText(/b-9/);
  expect(writesWith()).toEqual({ service: '甲', model: 'a-2' });
});

it('改使用中的服務：換了模型就跟著換，只改名字就留著正在用的模型', async () => {
  saved = [service('a', '甲')];
  const store = await writeWithSettingsOpen();
  act(() => { store.dispatch(setCurrentModel('a-2')); });
  await edit('甲', () => fireEvent.change(screen.getByDisplayValue('甲'), { target: { value: '改名' } }));
  await waitFor(() => expect(writesWith()).toEqual({ service: '改名', model: 'a-2' }));
  await edit('改名', () => fireEvent.change(screen.getByDisplayValue('a-1'), { target: { value: 'a-3' } }));
  await waitFor(() => expect(writesWith()).toEqual({ service: '改名', model: 'a-3' }));
});

it('刪掉使用中的服務，就改用還在的；全部刪光會說還沒有設定', async () => {
  saved = [service('a', '甲'), service('off', '停用的', { is_enabled: false }), service('b', '乙')];
  localStorage.setItem('ai_default_provider', 'a');
  await writeWithSettingsOpen();
  await remove('甲');
  await waitFor(() => expect(writesWith()).toEqual({ service: '乙', model: 'b-1' }));
  expect(writeButton()).toBeEnabled();
  expect(screen.getByText('續寫接下來會用「乙」的 b-1')).toBeInTheDocument();
  await waitFor(() => expect(document.body.textContent).toContain('已連接'));
  await remove('乙');
  await waitFor(() => expect(writesWith()).toEqual({ service: '還沒有設定', model: '' }));
  expect(document.body.textContent).not.toContain('已連接');
});

it('停用使用中的服務，就改用另一個啟用的', async () => {
  saved = [service('a', '甲'), service('b', '乙')];
  await writeWithSettingsOpen();
  await edit('甲', () => fireEvent.click(screen.getByLabelText('啟用此提供者')));
  await waitFor(() => expect(writesWith()).toEqual({ service: '乙', model: 'b-1' }));
});

it('設為預設之後，重開程式也先用它', async () => {
  saved = [service('a', '甲'), service('b', '乙')];
  await writeWithSettingsOpen();
  await act(async () => { fireEvent.click(within(card('乙')).getByText('設為預設')); });
  expect(writesWith()).toEqual({ service: '乙', model: 'b-1' });

  const reopened = createAppStore();
  await act(async () => { await reopened.dispatch(connectAI()); });
  expect(reopened.getState().ai.currentProviderId).toBe('b');
});

it('重開程式時，預設的服務已經不在或停用，就用還能用的', async () => {
  for (const gone of [[], [service('a', '甲', { is_enabled: false })]]) {
    saved = [...gone, service('b', '乙')];
    localStorage.setItem('ai_default_provider', 'a');
    const store = createAppStore();
    await act(async () => { await store.dispatch(connectAI()); });
    await waitFor(() => expect(store.getState().ai).toMatchObject({
      currentProviderId: 'b', availableModels: ['b-1', 'b-2'],
    }));
  }
});

it('這次改用別的服務之後回到總覽，不會被悄悄換回預設', async () => {
  saved = [service('a', '甲'), service('b', '乙')];
  localStorage.setItem('ai_default_provider', 'a');
  localStorage.setItem('ai_default_model', 'a-1');
  const store = await writeWithSettingsOpen();
  expect(writesWith()).toEqual({ service: '甲', model: 'a-1' });
  await act(async () => { fireEvent.click(within(card('乙')).getByText('設為當前')); });
  expect(writesWith()).toEqual({ service: '乙', model: 'b-1' });

  renderWithProviders(<Dashboard />, { store });
  await act(async () => { await new Promise(done => setTimeout(done, 200)); });
  expect(writesWith()).toEqual({ service: '乙', model: 'b-1' });
  expect(store.getState().ai.availableModels).toEqual(['b-1', 'b-2']);
});

it('清單一時讀不到，正在用的服務不會跟著消失', async () => {
  saved = [service('a', '甲')];
  const store = await writeWithSettingsOpen();
  mockTauriCommand('get_ai_providers', () => { throw new Error('資料庫忙碌'); });
  await act(async () => { await store.dispatch(connectAI()); });
  expect(writesWith()).toEqual({ service: '甲', model: 'a-1' });
});

it('一開始就讀不到清單時說讀不到，不說還沒有設定；再試一次就好', async () => {
  mockTauriCommand('get_ai_providers', () => { throw new Error('資料庫忙碌'); });
  const store = createAppStore();
  await act(async () => { await store.dispatch(connectAI()); });
  renderWithProviders(
    <Layout><Dashboard /><AIWritingPanel projectId="p1" chapterId="c1" editor={editor} /></Layout>, { store },
  );
  const failure = '讀不到 AI 服務清單：資料庫忙碌';
  await waitFor(() => expect(screen.getAllByText(failure)).toHaveLength(2));
  expect(screen.queryByText(/還沒有設定|請先到設定新增/)).not.toBeInTheDocument();

  saved = [service('a', '甲')];
  mockTauriCommand('get_ai_providers', () => ({ success: true, providers: saved }));
  fireEvent.click(screen.getByRole('button', { name: '再試一次' }));
  await waitFor(() => expect(writesWith()).toEqual({ service: '甲', model: 'a-1' }));
  expect(screen.queryByText(failure)).not.toBeInTheDocument();
});

it('AI 設定讀不到清單時不說尚未配置，可以重新讀取', async () => {
  mockTauriCommand('get_ai_providers', () => { throw new Error('資料庫忙碌'); });
  const store = createAppStore();
  renderWithProviders(<Layout><div /></Layout>, { store });
  await act(async () => { store.dispatch(openModal('aiSettings')); });
  expect(await screen.findByText('讀不到 AI 服務清單：資料庫忙碌')).toBeInTheDocument();
  expect(screen.queryByText('尚未配置任何 AI 提供者')).not.toBeInTheDocument();

  saved = [service('a', '甲')];
  mockTauriCommand('get_ai_providers', () => ({ success: true, providers: saved }));
  fireEvent.click(screen.getByRole('button', { name: '重新讀取' }));
  expect(await screen.findByRole('heading', { name: '甲' })).toBeInTheDocument();
});

it('AI 設定裡一個服務都沒有時，可以新增第一個', async () => {
  await writeWithSettingsOpen();
  expect(screen.getByText('尚未配置任何 AI 提供者')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '新增第一個提供者' }));
  expect(await screen.findByPlaceholderText('例如: OpenAI GPT-4')).toBeInTheDocument();
});

it('使用中的服務連不上時，AI 設定照樣列出每個服務，才改得了', async () => {
  saved = [service('a', '甲'), service('b', '乙')];
  mockTauriCommand('get_available_models', () => { throw new Error('連不上伺服器'); });
  await writeWithSettingsOpen();
  expect(screen.getAllByText(/連不上伺服器/).length).toBeGreaterThan(0);
  expect(card('甲')).toBeInTheDocument();
  expect(card('乙')).toBeInTheDocument();
});

it.each([
  ['讀不到清單就說讀不到', () => { throw new Error('資料庫忙碌'); }, /讀不到 AI 服務清單：資料庫忙碌/],
  ['真的沒有服務就請人去新增', () => ({ success: true, providers: [] }), /請先到設定新增 AI 服務/],
])('匯入模板要分析時，%s', async (_, list, told) => {
  mockTauriCommand('get_ai_providers', list);
  const store = createAppStore();
  await act(async () => { await store.dispatch(connectAI()); });
  renderWithProviders(<TemplateImportWizard isOpen onClose={jest.fn()} onComplete={jest.fn()} />, { store });
  fireEvent.change(screen.getByPlaceholderText('在此貼上您的小說內容...'), { target: { value: '霧散開的時候，碼頭上多了一個人。'.repeat(40) } });
  fireEvent.click(screen.getByRole('button', { name: '使用此內容' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /下一步/ })); });
  fireEvent.click(await screen.findByRole('button', { name: /開始分析/ }));
  expect(await screen.findByText(told)).toBeInTheDocument();
});

it('讀不到之後再讀，發現真的沒有服務，就回到還沒有設定', async () => {
  mockTauriCommand('get_ai_providers', () => { throw new Error('資料庫忙碌'); });
  const store = createAppStore();
  await act(async () => { await store.dispatch(connectAI()); });
  mockTauriCommand('get_ai_providers', () => ({ success: true, providers: [] }));
  await act(async () => { await store.dispatch(connectAI()); });
  renderWithProviders(<Layout><AIWritingPanel projectId="p1" chapterId="c1" editor={editor} /></Layout>, { store });
  expect(screen.getByText('還沒有設定')).toBeInTheDocument();
  expect(screen.getByText('請先到設定新增 AI 服務')).toBeInTheDocument();
});

it('重讀清單不會蓋掉正在用的服務連不上的原因', async () => {
  saved = [service('a', '甲')];
  mockTauriCommand('get_available_models', () => { throw new Error('金鑰不正確'); });
  const store = createAppStore();
  await act(async () => { await store.dispatch(connectAI()); });
  renderWithProviders(<Dashboard />, { store });
  expect(await screen.findByText('金鑰不正確')).toBeInTheDocument();

  await act(async () => { await store.dispatch(connectAI()); });
  expect(screen.getByText('金鑰不正確')).toBeInTheDocument();
  mockTauriCommand('get_ai_providers', () => { throw new Error('資料庫忙碌'); });
  await act(async () => { await store.dispatch(connectAI()); });
  expect(screen.getByText('金鑰不正確')).toBeInTheDocument();
});

it('重新連線失敗時，另外選的模型還留著', async () => {
  saved = [service('a', '甲')];
  const store = await writeWithSettingsOpen();
  act(() => { store.dispatch(setCurrentModel('a-2')); });
  mockTauriCommand('get_available_models', () => { throw new Error('金鑰不正確'); });
  await edit('甲', () => undefined);
  await waitFor(() => expect(store.getState().ai.connectionError).toBe('金鑰不正確'));
  expect(writesWith()).toEqual({ service: '甲', model: 'a-2' });
});
