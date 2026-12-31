import React from 'react';
import type { AnyAction } from '@reduxjs/toolkit';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriProject, mockTauriCommand } from '../setup';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';
import { openModal, setSelectedTemplate } from '../../../renderer/src/store/slices/uiSlice';
import { setCurrentProject, type Project } from '../../../renderer/src/store/slices/projectsSlice';
import { fantasyTemplate } from '../../../renderer/src/data/templates/fantasyTemplate';
import { partlyBuilt } from '../../../renderer/src/utils/newBook';

const button = (name: string) => screen.getByRole('button', { name });
const full = () => { throw 'database or disk is full'; };

/** 每次建立專案時送去後端的內容 */
const createdBooks = () => {
  const books: Record<string, unknown>[] = [];
  mockTauriCommand('create_project', args => {
    books.push(args?.project as Record<string, unknown>);
    return 'new-book';
  });
  mockTauriCommand('get_project_by_id', () => createMockTauriProject({ id: 'new-book', name: '新書' }));
  return books;
};

const open = (modal: 'createProject' | 'templateApplication' | 'projectManage' | 'deleteProject', prepare?: AnyAction) => {
  const view = renderWithProviders(<NotificationContainer />);
  act(() => {
    if (prepare) view.store.dispatch(prepare);
    view.store.dispatch(openModal(modal));
  });
  return view;
};

describe('建立新書', () => {
  const toSecondStep = async (type: string) => {
    fireEvent.change(await screen.findByPlaceholderText('輸入專案名稱'), { target: { value: '新書' } });
    fireEvent.click(screen.getByRole('heading', { name: type }));
    fireEvent.click(button('下一步'));
  };
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('填的設定接在描述後面一起存，續寫時才讀得到', async () => {
    const books = createdBooks();
    open('createProject');
    await toSecondStep('奇幻');
    fill('專案描述（選填）', '海上的故事');
    fill('魔法系統', '用音樂施法');
    fill('種族設定', '');
    fireEvent.click(button('創建專案'));

    await waitFor(() => expect(books).toHaveLength(1));
    expect(books[0].description).toBe('海上的故事\n\n魔法系統：用音樂施法');
  });

  it.each([
    ['異世界', '等級系統：等級與技能系統\n魔法系統：元素魔法\n轉生設定：車禍後轉生'],
    ['校園', '學校名稱：櫻花高中\n學校類型：普通高中'],
    ['科幻', '科技水平：近未來科技\n世界設定：太空殖民時代'],
    ['奇幻', '魔法系統：魔法與咒語\n種族設定：人類、精靈、矮人、獸人'],
    ['空白專案', null],
  ])('%s沒有另外填時，存的就是畫面上預填的', async (type, description) => {
    const books = createdBooks();
    open('createProject');
    await toSecondStep(type);
    fireEvent.click(button('創建專案'));

    await waitFor(() => expect(books).toHaveLength(1));
    expect(books[0].description).toBe(description);
  });

  it('回上一步再回來，填過的還在；換了類型才重新預填', async () => {
    createdBooks();
    open('createProject');
    await toSecondStep('奇幻');
    fill('魔法系統', '用音樂施法');
    fireEvent.click(button('上一步'));
    fireEvent.click(screen.getByRole('heading', { name: '奇幻' }));
    fireEvent.click(button('下一步'));
    expect(screen.getByLabelText('魔法系統')).toHaveValue('用音樂施法');

    fireEvent.click(button('上一步'));
    fireEvent.click(screen.getByRole('heading', { name: '異世界' }));
    fireEvent.click(button('下一步'));
    expect(screen.getByLabelText('魔法系統')).toHaveValue('元素魔法');
  });

  it('沒建成時，當下這一步就看得到原因，填的都還在', async () => {
    mockTauriCommand('create_project', full);
    open('createProject');
    await toSecondStep('奇幻');
    fill('魔法系統', '用音樂施法');
    fireEvent.click(button('創建專案'));

    expect(await screen.findByRole('alert')).toHaveTextContent('專案沒有建成：database or disk is full');
    expect(screen.getByLabelText('魔法系統')).toHaveValue('用音樂施法');
    expect(button('創建專案')).toBeEnabled();
  });

  it('專案建好了但角色沒建成，說清楚是哪些、為什麼', async () => {
    createdBooks();
    mockTauriCommand('create_character', args => {
      if ((args?.character as { name: string }).name === fantasyTemplate.characterArchetypes[0].name) full();
      return 'c';
    });
    open('createProject');
    await toSecondStep('奇幻');
    fireEvent.click(button('創建專案'));

    expect(await screen.findByText('專案建好了，有幾樣沒建成')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^角色「${fantasyTemplate.characterArchetypes[0].name}」：database or disk is full\\s*可以到專案裡自己補上`))).toBeInTheDocument();
    expect(screen.queryByText('創建新專案')).not.toBeInTheDocument();
  });

  it('角色都建好了但關係沒連上，也要說', async () => {
    createdBooks();
    let id = 0;
    mockTauriCommand('create_character', () => `c${++id}`);
    mockTauriCommand('create_character_relationship', full);
    open('createProject');
    await toSecondStep('異世界');
    fireEvent.click(button('創建專案'));

    expect(await screen.findByText('專案建好了，有幾樣沒建成')).toBeInTheDocument();
    expect(screen.getByText(/「轉生勇者」和「精靈法師」的關係：database or disk is full/)).toBeInTheDocument();
  });
});

it('有東西沒建成的提醒留到自己關掉，才來得及記下要補什麼', () => {
  jest.useFakeTimers();
  try {
    const { store } = renderWithProviders(<NotificationContainer />);
    act(() => { store.dispatch(partlyBuilt(['第一章：寫不進去'])); });
    act(() => { jest.advanceTimersByTime(60_000); });
    expect(screen.getByText(/第一章：寫不進去/)).toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

describe('用模板建立專案', () => {
  const { worldSetting, characterArchetypes, sampleContent } = fantasyTemplate;
  const world = [
    `時代背景：${worldSetting.era}`,
    `科技水平：${worldSetting.technology}`,
    `社會結構：${worldSetting.society}`,
    `特殊元素：${worldSetting.specialElements.join('、')}`,
  ].join('\n');

  it.each([
    ['勾選世界觀時，把世界觀接在描述後面', true, `海上的故事\n\n${world}`],
    ['沒勾就只存自己寫的', false, '海上的故事'],
  ])('%s', async (_name, checked, expected) => {
    const books = createdBooks();
    open('templateApplication', setSelectedTemplate(fantasyTemplate));
    fireEvent.change(await screen.findByLabelText('專案描述（可選）'), { target: { value: '海上的故事' } });
    if (!checked) fireEvent.click(screen.getByLabelText('應用世界觀設定'));
    fireEvent.click(screen.getByRole('button', { name: /創建專案/ }));

    await waitFor(() => expect(books).toHaveLength(1));
    expect(books[0].description).toBe(expected);
  });

  it.each([[true, 1], [false, 0]])('建立角色的勾選是 %s 時，建出 %i 個角色', async (checked, count) => {
    createdBooks();
    const created = jest.fn(() => 'c');
    mockTauriCommand('create_character', created);
    mockTauriCommand('create_chapter', () => 'ch1');
    open('templateApplication', setSelectedTemplate(fantasyTemplate));
    const wanted = await screen.findByLabelText('創建角色原型');
    if (!checked) fireEvent.click(wanted);
    fireEvent.click(screen.getByRole('button', { name: /創建專案/ }));

    expect(await screen.findByText('模板應用成功')).toBeInTheDocument();
    expect(created).toHaveBeenCalledTimes(count);
  });

  it('沒寫描述就用模板的描述', async () => {
    const books = createdBooks();
    open('templateApplication', setSelectedTemplate(fantasyTemplate));
    fireEvent.click(await screen.findByRole('button', { name: /創建專案/ }));

    await waitFor(() => expect(books).toHaveLength(1));
    expect(books[0].description).toBe(`${fantasyTemplate.description}\n\n${world}`);
  });

  it('角色或第一章沒建成，不說成功', async () => {
    expect(sampleContent?.opening).toBeTruthy();
    createdBooks();
    mockTauriCommand('create_character', full);
    mockTauriCommand('create_chapter', () => { throw '寫不進去'; });
    open('templateApplication', setSelectedTemplate(fantasyTemplate));
    fireEvent.click(await screen.findByRole('button', { name: /創建專案/ }));

    expect(await screen.findByText('專案建好了，有幾樣沒建成')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`角色「${characterArchetypes[0].name}」：database or disk is full\\s*第一章：寫不進去`))).toBeInTheDocument();
    expect(screen.queryByText('模板應用成功')).not.toBeInTheDocument();
  });

  it('都建好了才說成功', async () => {
    createdBooks();
    mockTauriCommand('create_chapter', () => 'ch1');
    open('templateApplication', setSelectedTemplate(fantasyTemplate));
    fireEvent.click(await screen.findByRole('button', { name: /創建專案/ }));

    expect(await screen.findByText('模板應用成功')).toBeInTheDocument();
    expect(screen.queryByText('專案建好了，有幾樣沒建成')).not.toBeInTheDocument();
  });
});

describe('修改與刪除專案', () => {
  const project = (type: Project['type'] = 'fantasy') => setCurrentProject({
    id: 'p1', name: '鯨歌', type, description: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', settings: {},
  });

  it('沒刪掉時說原因，視窗留著', async () => {
    mockTauriCommand('delete_project', full);
    open('projectManage', project());
    fireEvent.click(await screen.findByRole('button', { name: '刪除專案' }));
    fireEvent.click(await screen.findByRole('button', { name: '刪除' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('專案沒有刪掉：database or disk is full');
    expect(screen.getByText('管理專案')).toBeInTheDocument();
  });

  it('沒存進去時說原因，改的字留著', async () => {
    mockTauriCommand('update_project', full);
    open('projectManage', project());
    fireEvent.change(await screen.findByLabelText('專案名稱'), { target: { value: '鯨歌二' } });
    fireEvent.click(screen.getByRole('button', { name: /儲存|保存/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('沒有存進去：database or disk is full');
    expect(screen.getByLabelText('專案名稱')).toHaveValue('鯨歌二');
  });

  it('空白專案看得到類型', async () => {
    open('projectManage', project('blank'));
    expect(await screen.findByText('空白專案')).toBeInTheDocument();
  });

  it('從總覽刪除失敗時也說原因', async () => {
    mockTauriCommand('delete_project', full);
    open('deleteProject', project());
    fireEvent.change(await screen.findByPlaceholderText('輸入「鯨歌」確認刪除'), { target: { value: '鯨歌' } });
    fireEvent.click(screen.getByRole('button', { name: /刪除/ }));

    expect(await screen.findByText(/專案沒有刪掉：database or disk is full/)).toBeInTheDocument();
  });
});
