import { screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriCharacter, mockTauriCommand } from '../setup';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';
import { VisualCreationCenter } from '../../../renderer/src/components/AI/VisualCreation';

/**
 * 插畫中心：從描述到採用。
 *
 * 以前一張失敗就整頁變成「初始化失敗」並清空輸入，面板選的設定沒有送出去，
 * 「保存選中」不會存檔。這裡驗的是送給後端的內容，和後端說不行的時候畫面怎麼說。
 */

const project = {
  id: 'p1', name: '測試專案', description: '', type: 'isekai',
  createdAt: '2026-08-05T00:00:00Z', updatedAt: '2026-08-05T00:00:00Z',
};
const projects = { projects: [project], currentProject: project, loading: false, error: null };

const picture = (id: string, status = 'draft') => ({
  id, project_id: 'p1', original_prompt: `描述 ${id}`, enhanced_prompt: '', display_name: null,
  provider: 'pollinations', model: '由服務決定', width: 1024, height: 1024,
  image_path: `${id}.png`, full_path: `/images/${id}.png`, status, created_at: '2026-12-30 10:00:00',
});

interface Sent {
  provider: string; model: string | null; description: string; prompt: string;
  projectId: string; characterId: string | null;
}

let sent: Sent[];
let answer: (request: Sent) => unknown;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('visualCreation_tutorialCompleted', 'true');
  sent = [];
  answer = request => ({ status: 'drawn', illustration: { ...picture(`圖${sent.length}`), original_prompt: request.description } });
  mockTauriCommand('get_ai_providers', () => ({ success: true, providers: [] }));
  mockTauriCommand('get_characters_by_project_id', () => []);
  mockTauriCommand('get_pollinations_token_info', () => null);
  mockTauriCommand('list_image_models', () => []);
  mockTauriCommand('get_illustration_history', () => []);
  mockTauriCommand('get_image_path', args => `/images/${args?.filename}`);
  mockTauriCommand('generate_illustration', args => {
    const request = args?.request as Sent;
    sent.push(request);
    return answer(request);
  });
});

async function open(state: Record<string, unknown> = {}) {
  const view = renderWithProviders(<><VisualCreationCenter /><NotificationContainer /></>, {
    preloadedState: { projects, ...state },
  });
  await waitFor(() => expect(view.store.getState().visualCreation.modelListStatus).not.toBe('loading'));
  return view;
}

const description = () => screen.getByLabelText('想畫的內容') as HTMLTextAreaElement;
const addToList = (text: string) => {
  fireEvent.change(description(), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: '加入清單' }));
};
const drawButton = () => screen.getByRole('button', { name: /^開始畫/ }) as HTMLButtonElement;
const waiting = () => screen.queryAllByRole('listitem', { name: /^等著畫/ });

describe('畫圖', () => {
  it('沒有角色也能畫場景，面板選的設定真的送出去', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /漫畫線稿/ }));
    fireEvent.click(screen.getByRole('button', { name: '水彩' }));
    addToList('月光下的城堡');
    fireEvent.click(drawButton());

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      provider: 'pollinations', model: null, description: '月光下的城堡', projectId: 'p1', characterId: null,
    });
    expect(sent[0].prompt).toContain('月光下的城堡');
    expect(sent[0].prompt).toContain('black and white manga');
    expect(sent[0].prompt).toContain('watercolor');
    expect(await screen.findByRole('dialog', { name: '看草稿' })).toBeTruthy();
  });

  it('角色的外貌會送出去，背景故事不會', async () => {
    mockTauriCommand('get_characters_by_project_id', () => [
      createMockTauriCharacter({ id: 'c1', project_id: 'p1', name: '莉娜',
        attributes: JSON.stringify({ appearance: '銀色長髮', background: '王室的私生女' }) }),
    ]);
    await open();
    fireEvent.click(await screen.findByRole('button', { name: /莉娜/ }));
    fireEvent.click(screen.getByRole('button', { name: /肖像/ }));
    addToList('在圖書館看書');
    fireEvent.click(drawButton());

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].characterId).toBe('c1');
    expect(sent[0].prompt).toContain('銀色長髮');
    expect(sent[0].prompt).not.toContain('王室的私生女');
  });

  it('一張失敗會說原因、留在清單，其他的照畫，正在寫的描述也還在', async () => {
    answer = request => {
      if (request.description === '第一張') throw '這段描述被服務拒絕';
      return { status: 'drawn', illustration: picture('第二張圖') };
    };
    await open();
    addToList('第一張');
    addToList('第二張');
    fireEvent.change(description(), { target: { value: '寫到一半的第三張' } });
    fireEvent.click(drawButton());

    await screen.findByText('這段描述被服務拒絕');
    await waitFor(() => expect(sent.map(request => request.description)).toEqual(['第一張', '第二張']));
    await screen.findByRole('dialog', { name: '看草稿' });
    expect(screen.getByRole('listitem', { name: '沒有畫成：第一張' })).toBeTruthy();
    expect(screen.queryByRole('listitem', { name: /第二張$/ })).toBeNull();
    expect(description().value).toBe('寫到一半的第三張');
  });

  it('正在畫的時候再按不會重複送出', async () => {
    let finish: (value: unknown) => void = () => {};
    answer = () => new Promise(resolve => { finish = resolve; });
    await open();
    addToList('只要一張');
    const button = drawButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(screen.queryByRole('button', { name: /^開始畫/ })).toBeNull();

    await act(async () => finish({ status: 'drawn', illustration: picture('圖') }));
    await screen.findByRole('dialog', { name: '看草稿' });
    expect(sent).toHaveLength(1);
  });

  it('按停止之後，後面的留在清單不送出', async () => {
    let finish: (value: unknown) => void = () => {};
    answer = () => new Promise(resolve => { finish = resolve; });
    await open();
    addToList('第一張');
    addToList('第二張');
    fireEvent.click(drawButton());
    await waitFor(() => expect(sent).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: '畫完這張就停' }));
    await act(async () => finish({ status: 'drawn', illustration: picture('圖') }));

    await waitFor(() => expect(waiting()).toHaveLength(1));
    expect(waiting()[0].textContent).toContain('第二張');
    expect(sent).toHaveLength(1);
  });

  it('服務要求等一下時倒數完自己再試', async () => {
    let asked = 0;
    answer = () => asked++ === 0
      ? { status: 'wait', seconds: 0, reason: '免費額度要等一下' }
      : { status: 'drawn', illustration: picture('等到的圖') };
    await open();
    addToList('慢慢來');
    fireEvent.click(drawButton());
    await screen.findByText(/再 1 秒/);
    await screen.findByRole('dialog', { name: '看草稿' }, { timeout: 3000 });
    expect(sent).toHaveLength(2);
  });

  it('要選模型的服務沒選就不能畫，選了會送出選的那個', async () => {
    mockTauriCommand('list_image_models', args => args?.provider === 'openrouter'
      ? [{ id: 'vendor/painter', name: '畫家' }]
      : []);
    await open();
    addToList('城堡');
    fireEvent.click(screen.getByRole('button', { name: 'OpenRouter' }));
    await screen.findByRole('option', { name: '畫家' });
    expect(drawButton().disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('模型'), { target: { value: 'vendor/painter' } });
    fireEvent.click(drawButton());
    await waitFor(() => expect(sent[0]).toMatchObject({ provider: 'openrouter', model: 'vendor/painter' }));
  });

  it('讀不到模型清單時說原因，能重試', async () => {
    mockTauriCommand('list_image_models', args => {
      if (args?.provider === 'gemini') throw '還沒有設定這個服務的金鑰';
      return [];
    });
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Google' }));
    await screen.findByText('還沒有設定這個服務的金鑰');

    mockTauriCommand('list_image_models', () => [{ id: 'g', name: '谷歌畫家' }]);
    fireEvent.click(screen.getByRole('button', { name: '重新讀取' }));
    await screen.findByRole('option', { name: '谷歌畫家' });
    expect(screen.queryByText('還沒有設定這個服務的金鑰')).toBeNull();
  });
});

describe('選角色', () => {
  it('讀不到角色時說讀不到，不叫人去建立；照樣能畫場景', async () => {
    mockTauriCommand('get_characters_by_project_id', () => { throw new Error('資料庫忙碌'); });
    await open();
    expect(await screen.findByText(/讀不到角色：資料庫忙碌/)).toBeTruthy();
    expect(screen.queryByText(/還沒有角色/)).toBeNull();
    expect(screen.queryByRole('button', { name: '去建立角色' })).toBeNull();
    addToList('月光下的城堡');
    expect(drawButton().disabled).toBe(false);
  });

  it('先前讀到的角色，再讀失敗時還選得到', async () => {
    const known = { id: 'c1', projectId: 'p1', name: '阿澄' };
    mockTauriCommand('get_characters_by_project_id', () => { throw new Error('資料庫忙碌'); });
    const { store } = await open({ characters: { characters: [known], loading: false, error: null } });
    await waitFor(() => expect(store.getState().characters.error).toBe('資料庫忙碌'));
    expect(screen.getByRole('button', { name: /阿澄/ })).toBeTruthy();
  });

  it('真的沒有角色時，可以去建立', async () => {
    await open();
    expect(await screen.findByText(/這本書還沒有角色/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '去建立角色' })).toBeTruthy();
  });
});

describe('翻成英文', () => {
  it('真的問使用中的 AI，不必另外選模型；按下才取代，也換得回來', async () => {
    const asked: unknown[] = [];
    mockTauriCommand('get_ai_providers', () => ({
      success: true, providers: [{ id: 'svc', name: '我的服務', model: 'gpt-x', is_enabled: true }],
    }));
    mockTauriCommand('get_available_models', () => ({ success: true, models: [{ id: 'gpt-x' }] }));
    mockTauriCommand('ask_ai', args => { asked.push(args); return 'a castle under moonlight\n'; });
    const { store } = await open();
    await waitFor(() => expect(store.getState().ai.availableModels).toEqual(['gpt-x']));
    fireEvent.change(description(), { target: { value: '月光下的城堡' } });
    fireEvent.click(screen.getByRole('button', { name: '翻成英文' }));

    await screen.findByText('a castle under moonlight');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ providerId: 'svc', model: 'gpt-x' });
    expect(description().value).toBe('月光下的城堡');

    fireEvent.click(screen.getByRole('button', { name: '改用這段' }));
    expect(description().value).toBe('a castle under moonlight');
    fireEvent.click(screen.getByRole('button', { name: '換回原本的描述' }));
    expect(description().value).toBe('月光下的城堡');
  });

  it('沒有選寫作 AI 時說清楚，不假裝翻好', async () => {
    await open();
    fireEvent.change(description(), { target: { value: '城堡' } });
    fireEvent.click(screen.getByRole('button', { name: '翻成英文' }));
    await screen.findByText(/還沒有選好寫作用的 AI/);
    expect(description().value).toBe('城堡');
  });

  it('讀不到 AI 服務清單時說讀不到，不說還沒有選', async () => {
    mockTauriCommand('get_ai_providers', () => { throw new Error('資料庫忙碌'); });
    const { store } = await open();
    await waitFor(() => expect(store.getState().ai.connectionError).not.toBeNull());
    fireEvent.change(description(), { target: { value: '城堡' } });
    fireEvent.click(screen.getByRole('button', { name: '翻成英文' }));
    await screen.findByText(/讀不到 AI 服務清單：資料庫忙碌/);
    expect(screen.queryByText(/還沒有選好寫作用的 AI/)).toBeNull();
  });
});

describe('草稿', () => {
  it('上次沒處理的草稿還看得到，採用後才離開草稿區', async () => {
    mockTauriCommand('get_illustration_history', () => [picture('甲'), picture('乙'), picture('丙', 'completed')]);
    const adopted: unknown[] = [];
    mockTauriCommand('adopt_illustrations', args => { adopted.push(args); return args?.imageIds; });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: '看草稿（2 張）' }));
    const dialog = await screen.findByRole('dialog', { name: '看草稿' });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /描述 乙/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: '採用勾選的 1 張' }));

    await waitFor(() => expect(adopted).toEqual([{ imageIds: ['甲'] }]));
    await waitFor(() => expect(within(dialog).queryByRole('checkbox', { name: /描述 甲/ })).toBeNull());
    expect(within(dialog).getByRole('checkbox', { name: /描述 乙/ })).toBeTruthy();
  });

  it('採用失敗時草稿留著並說原因', async () => {
    mockTauriCommand('get_illustration_history', () => [picture('甲')]);
    mockTauriCommand('adopt_illustrations', () => { throw '資料庫被鎖住'; });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: '看草稿（1 張）' }));
    fireEvent.click(await screen.findByRole('button', { name: '採用勾選的 1 張' }));
    await screen.findByText(/資料庫被鎖住/);
    expect(screen.getByRole('checkbox', { name: /描述 甲/ })).toBeTruthy();
  });

  it('丟掉的草稿移到垃圾桶，不是永久刪除', async () => {
    mockTauriCommand('get_illustration_history', () => [picture('甲')]);
    const deleted: Array<Record<string, unknown> | undefined> = [];
    mockTauriCommand('delete_illustrations', args => {
      deleted.push(args);
      return {
        success: true, deletedCount: 1, failedCount: 0, totalRequested: 1,
        deletedImageIds: ['甲'], failedImageIds: [], errors: [], message: '已移到垃圾桶',
      };
    });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: '看草稿（1 張）' }));
    fireEvent.click(await screen.findByRole('button', { name: '把勾選的丟到垃圾桶' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '看草稿' })).toBeNull());
    expect(JSON.stringify(deleted)).toContain('soft');
  });
});

describe('Pollinations 金鑰', () => {
  it('存好之後馬上測，並照結果說', async () => {
    const saved: unknown[] = [];
    mockTauriCommand('save_pollinations_token', args => {
      saved.push(args);
      mockTauriCommand('get_pollinations_token_info', () => ({ token_tier: 'seed', updated_at: '' }));
    });
    mockTauriCommand('test_pollinations_token', () => ({ valid: false, message: '金鑰已經停用或過期' }));
    await open();
    fireEvent.change(screen.getByLabelText('Pollinations 金鑰（選填）'), { target: { value: 'fake' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存' }));
    await screen.findByText('金鑰已經停用或過期');
    expect(saved).toEqual([{ token: 'fake' }]);
    expect((screen.getByLabelText('Pollinations 金鑰（選填）') as HTMLInputElement).value).toBe('');
  });
});

describe('匯出圖片', () => {
  it('匯到選的資料夾，哪張沒成功都說得出來', async () => {
    mockTauriCommand('get_illustration_history', () => [picture('甲', 'completed'), picture('乙', 'completed')]);
    mockTauriCommand('show_open_dialog', () => ({ canceled: false, filePaths: ['/tmp/out'] }));
    const calls: unknown[] = [];
    mockTauriCommand('export_illustrations', args => {
      calls.push(args);
      return { saved: ['/tmp/out/描述 甲.jpg'], failed: [{ name: '描述 乙', reason: '圖片檔案已經不存在' }] };
    });
    await open();
    fireEvent.click(screen.getByRole('tab', { name: '圖庫' }));
    await screen.findByText('總共 2 張插畫');
    fireEvent.click(screen.getByRole('button', { name: '全選' }));
    fireEvent.click(screen.getByRole('button', { name: /匯出 \(2\)/ }));
    const dialog = await screen.findByRole('dialog', { name: '匯出圖片' });
    fireEvent.change(within(dialog).getByLabelText('格式'), { target: { value: 'jpg' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '選資料夾並匯出' }));

    await within(dialog).findByText(/存好 1 張/);
    expect(within(dialog).getByText(/描述 乙/).textContent).toContain('圖片檔案已經不存在');
    expect(calls[0]).toMatchObject({ folder: '/tmp/out', format: 'jpg', quality: 90 });
    expect((calls[0] as { imageIds: string[] }).imageIds.sort()).toEqual(['乙', '甲']);
  });

  it('取消選資料夾就什麼都不做', async () => {
    mockTauriCommand('get_illustration_history', () => [picture('甲', 'completed')]);
    mockTauriCommand('show_open_dialog', () => ({ canceled: true, filePaths: [] }));
    const calls: unknown[] = [];
    mockTauriCommand('export_illustrations', args => { calls.push(args); return { saved: [], failed: [] }; });
    await open();
    fireEvent.click(screen.getByRole('tab', { name: '圖庫' }));
    await screen.findByText('總共 1 張插畫');
    fireEvent.click(screen.getByRole('button', { name: '全選' }));
    fireEvent.click(screen.getByRole('button', { name: /匯出 \(1\)/ }));
    fireEvent.click(await screen.findByRole('button', { name: '選資料夾並匯出' }));
    await act(async () => {});
    expect(calls).toEqual([]);
  });
});

describe('圖庫裡的草稿', () => {
  it('標得出來，先採用才能排進電子書', async () => {
    let status = 'draft';
    mockTauriCommand('get_illustration_history', () => [picture('甲', status)]);
    mockTauriCommand('adopt_illustrations', args => { status = 'completed'; return args?.imageIds; });
    await open();
    fireEvent.click(screen.getByRole('tab', { name: '圖庫' }));
    fireEvent.click(await screen.findByText('📋 列表'));
    await screen.findByText('狀態: 草稿');
    fireEvent.click(screen.getByRole('button', { name: '全選' }));
    fireEvent.click(screen.getByRole('button', { name: /電子書排版/ }));
    await screen.findByText('選到的圖裡有草稿');

    fireEvent.click(screen.getByRole('button', { name: '採用草稿 (1)' }));
    await screen.findByText('狀態: 完成');
    expect(screen.queryByRole('button', { name: /採用草稿/ })).toBeNull();
  });
});

describe('還沒開書', () => {
  it('在這裡就能選要幫哪一本畫', async () => {
    renderWithProviders(<VisualCreationCenter />, { preloadedState: { projects: { ...projects, currentProject: null } } });
    fireEvent.click(screen.getByRole('button', { name: '測試專案' }));
    await screen.findByLabelText('想畫的內容');
  });
});
