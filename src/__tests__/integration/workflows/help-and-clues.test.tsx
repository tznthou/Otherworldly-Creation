import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriChapter, createMockTauriCharacter, createMockTauriProject, mockTauriCommand } from '../setup';
import { HELP_SECTIONS } from '../../../renderer/src/data/helpTopics';
import { fetchChaptersByProjectId, setCurrentChapter } from '../../../renderer/src/store/slices/chaptersSlice';
import { fetchProjects, setCurrentProject } from '../../../renderer/src/store/slices/projectsSlice';
import { openModal } from '../../../renderer/src/store/slices/uiSlice';

const text = (...lines: string[]) => JSON.stringify(lines.map(line => ({ type: 'paragraph', children: [{ text: line }] })));

type Modal = Parameters<typeof openModal>[0];

const openWith = async (modal: Modal, ready: (store: ReturnType<typeof renderWithProviders>['store']) => Promise<void> = async () => {}) => {
  const view = renderWithProviders(<></>);
  await act(async () => {
    await ready(view.store);
    view.store.dispatch(openModal(modal));
  });
  return view;
};

const withBook = async (store: ReturnType<typeof renderWithProviders>['store']) => {
  const projects = await store.dispatch(fetchProjects()).unwrap();
  store.dispatch(setCurrentProject(projects[0]));
  const chapters = await store.dispatch(fetchChaptersByProjectId(projects[0].id)).unwrap();
  store.dispatch(setCurrentChapter(chapters[0]));
};

beforeEach(() => {
  mockTauriCommand('get_all_projects', () => [createMockTauriProject({ id: 'book', name: '霧港' })]);
  mockTauriCommand('get_chapters_by_project_id', () => [
    createMockTauriChapter({ id: 'a', project_id: 'book', title: '燈塔', order_index: 1, content: text('林小美說：「快走。」', '他們爭吵。', '小美推開門。', '「誰？」') }),
    createMockTauriChapter({ id: 'b', project_id: 'book', title: '碼頭', order_index: 2, content: text('「早安。」小美說。', '敵人來了。') }),
  ]);
  mockTauriCommand('get_characters_by_project_id', () => [
    createMockTauriCharacter({ id: 'mei', project_id: 'book', name: '林小美' }),
    createMockTauriCharacter({ id: 'old', project_id: 'book', name: '老周頭' }),
  ]);
});

describe('角色台詞', () => {
  it('列出各章真的說過的話，不確定的另外標明，沒有分數', async () => {
    await openWith('characterAnalysis', withBook);
    const dialog = await screen.findByRole('dialog', { name: '角色台詞' });

    const first = await within(dialog).findByRole('region', { name: '燈塔' });
    expect(within(first).getByText('「快走。」')).toBeInTheDocument();
    expect(within(first).getByText(/沒寫明是誰說的/).nextSibling).toHaveTextContent('「誰？」');
    expect(within(dialog).getByRole('region', { name: '碼頭' })).toHaveTextContent('「早安。」');
    expect(within(dialog).getByText('2 句，平均一句 3 個字')).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/%|信度|人格|一致性/);

    fireEvent.click(within(dialog).getByRole('button', { name: '這一章' }));
    expect(within(dialog).queryByRole('region', { name: '碼頭' })).not.toBeInTheDocument();
  });

  it('沒有台詞的角色直接說找不到', async () => {
    await openWith('characterAnalysis', withBook);
    fireEvent.change(await screen.findByRole('combobox', { name: '角色' }), { target: { value: 'old' } });
    expect(screen.getByText(/整本書找不到老周頭的台詞/)).toBeInTheDocument();
  });

  it('角色讀不到時說出原因', async () => {
    mockTauriCommand('get_characters_by_project_id', () => { throw '角色表損壞'; });
    await openWith('characterAnalysis', withBook);
    expect(await screen.findByRole('alert')).toHaveTextContent('角色表損壞');
  });
});

describe('劇情線索', () => {
  it('列出找到的句子和理由，換範圍就看整本書', async () => {
    await openWith('plotAnalysis', withBook);
    const dialog = await screen.findByRole('dialog', { name: '劇情線索' });
    expect(within(dialog).getByText('他們爭吵。')).toHaveTextContent('人際：爭吵');
    expect(within(dialog).queryByText('敵人來了。')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: '整本書' }));
    expect(within(dialog).getByText('敵人來了。')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: '可能的伏筆' }));
    expect(within(dialog).getByText('整本書沒有找到這類字眼。')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: '節奏' }));
    expect(within(dialog).getAllByRole('row')).toHaveLength(3);
    expect(dialog.textContent).not.toMatch(/評分|\/ ?10/);
  });

  it('按 Esc 關掉', async () => {
    await openWith('plotAnalysis', withBook);
    await screen.findByRole('dialog', { name: '劇情線索' });
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('選一本書', () => {
  it('還沒有書的時候，可以直接去建立', async () => {
    const { store } = await openWith('selectProjectForPlotAnalysis');
    fireEvent.click(await screen.findByRole('button', { name: '建立新書' }));
    expect(store.getState().ui.modals).toMatchObject({ createProject: true, selectProjectForPlotAnalysis: false });
  });
});

describe('使用說明', () => {
  it('搜尋會找到內文裡的字，找不到就說找不到', async () => {
    await openWith('helpCenter');
    const search = await screen.findByRole('searchbox', { name: '搜尋說明' });

    fireEvent.change(search, { target: { value: '還原' } });
    const found = within(screen.getByRole('navigation', { name: '說明主題' })).getAllByRole('button');
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThan(HELP_SECTIONS.flatMap(({ topics }) => topics).length);
    expect(screen.getByRole('article')).toHaveTextContent('還原');

    fireEvent.change(search, { target: { value: '量子糾纏' } });
    expect(screen.getByRole('article')).toHaveTextContent('找不到「量子糾纏」');
  });

  it('瀏覽器打不開時，給出網址讓人自己開', async () => {
    mockTauriCommand('open_external', () => { throw '沒有預設瀏覽器'; });
    const { store } = await openWith('helpCenter');
    const linked = HELP_SECTIONS.flatMap(({ topics }) => topics).find(({ link }) => link)!;
    fireEvent.click(await screen.findByRole('button', { name: linked.title }));
    fireEvent.click(screen.getByRole('button', { name: linked.link!.label }));

    await waitFor(() => expect(store.getState().notification.notifications[0]?.message).toContain(linked.link!.url));
    expect(store.getState().notification.notifications[0].message).toContain('沒有預設瀏覽器');
  });
});

describe('可以接哪些服務', () => {
  it('從 AI 設定打開申請金鑰的網頁', async () => {
    const opened: unknown[] = [];
    mockTauriCommand('get_ai_providers', () => ({ success: true, providers: [] }));
    mockTauriCommand('open_external', args => { opened.push(args); });
    await openWith('aiSettings');

    const row = (await screen.findByText('OpenRouter', { selector: 'td' })).closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: '取得金鑰' }));
    await waitFor(() => expect(opened).toEqual([{ url: 'https://openrouter.ai/keys' }]));
  });
});
