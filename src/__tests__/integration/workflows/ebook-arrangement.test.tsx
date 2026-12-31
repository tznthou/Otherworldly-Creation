import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMockTauriChapter, mockTauriCommand } from '../setup';
import { renderWithProviders } from '../utils/renderWithProviders';
import { EbookPreparationPanel } from '../../../renderer/src/components/AI/VisualCreation/EbookPreparation/EbookPreparationPanel';
import type { IllustrationHistoryItem } from '../../../renderer/src/types/illustration';

const picture = (id: string, original_prompt: string, more: Partial<IllustrationHistoryItem> = {}): IllustrationHistoryItem => ({
  id, original_prompt, model: 'flux', width: 1024, height: 1536, status: 'completed',
  created_at: '2026-01-01T00:00:00Z', provider: 'pollinations', image_path: `/圖/${id}.png`, ...more,
});

const PICTURES = [
  picture('a', '霧裡的港口'),
  picture('b', '第 2 章 船長的臉', { width: 512, height: 512 }),
  picture('c', '燈塔 chapter 3', { width: 1536, height: 1024 }),
];

const preloadedState = {
  projects: {
    projects: [], loading: false, error: null,
    currentProject: { id: 'p1', name: '霧港', description: '', type: 'fantasy', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
  },
};

const open = (selected = PICTURES.map(p => p.id), illustrations = PICTURES) => renderWithProviders(
  <EbookPreparationPanel selectedImageIds={selected} illustrations={illustrations} onClose={jest.fn()} />,
  { preloadedState },
);

const tab = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

const arrange = async (image: string, position: string) => {
  fireEvent.dragStart(screen.getByText(image).closest('[draggable]')!);
  await act(async () => { fireEvent.drop(screen.getByText(position).closest('.border-dashed')!); });
};

const newNames = () => screen.getAllByText(/^→ /).map(e => e.textContent!.slice(2));

beforeEach(() => {
  localStorage.clear();
  mockTauriCommand('get_chapters_by_project_id', () => ['起霧', '靠岸'].map((title, index) =>
    createMockTauriChapter({ id: title, project_id: 'p1', title, order_index: index + 1 })));
});

describe('安排圖片放在哪一章', () => {
  it('沒進過編輯器就來，也列得出章節', async () => {
    open();
    tab(/章節配置/);
    expect(await screen.findByText('第 1 章：起霧')).toBeInTheDocument();
    expect(screen.getByText('第 2 章：靠岸')).toBeInTheDocument();
  });

  it('讀不到章節就說讀不到，不說成沒有章節', async () => {
    mockTauriCommand('get_chapters_by_project_id', () => { throw new Error('資料庫忙碌'); });
    open();
    tab(/章節配置/);
    expect(await screen.findByText(/讀不到章節：.*資料庫忙碌/)).toBeInTheDocument();
    expect(screen.queryByText(/還沒有章節/)).not.toBeInTheDocument();
  });

  it('拖完馬上切到預覽再回來，剛放的圖還在', async () => {
    open();
    tab(/章節配置/);
    fireEvent.click(await screen.findByText('第 1 章：起霧'));
    await arrange('霧裡的港口', '章節開頭');

    tab(/排版預覽/);
    expect(await screen.findByAltText('霧裡的港口')).toBeInTheDocument();
    expect(screen.getByText('1 章有圖')).toBeInTheDocument();

    tab(/章節配置/);
    expect(await screen.findByText('已配置 1 張圖片')).toBeInTheDocument();
  });

  it('下次打開直接看預覽，以前安排好的也在；沒安排過就說還沒有', async () => {
    const first = open();
    tab(/排版預覽/);
    expect(await screen.findByText('還沒有安排圖片')).toBeInTheDocument();
    tab(/章節配置/);
    fireEvent.click(await screen.findByText('第 2 章：靠岸'));
    await arrange('霧裡的港口', '章節結尾');
    first.unmount();

    open();
    tab(/排版預覽/);
    expect(await screen.findByAltText('霧裡的港口')).toBeInTheDocument();
    expect(screen.queryByText('還沒有安排圖片')).not.toBeInTheDocument();
  });

  it('以前安排的圖這次沒勾選，照樣看得到，未分配的張數也不會算錯', async () => {
    const first = open();
    tab(/章節配置/);
    fireEvent.click(await screen.findByText('第 1 章：起霧'));
    await arrange('霧裡的港口', '章節開頭');
    await arrange('燈塔 chapter 3', '章節開頭');
    first.unmount();

    const second = open(['b']);
    tab(/章節配置/);
    fireEvent.click(await screen.findByText('第 1 章：起霧'));
    expect(screen.getByText('霧裡的港口')).toBeInTheDocument();
    expect(screen.getByText('未分配圖片 (1)')).toBeInTheDocument();
    const card = (label: string) => screen.getByText(label).parentElement!;
    expect(within(card('未分配')).getByText('1')).toBeInTheDocument();
    expect(within(card('已分配')).getByText('0')).toBeInTheDocument();

    tab(/排版預覽/);
    expect(await screen.findByText('1 章有圖')).toBeInTheDocument();
    expect(screen.getByText('共 2 張圖片')).toBeInTheDocument();
    second.unmount();

    open(['b'], PICTURES.filter(({ id }) => id !== 'c'));
    tab(/排版預覽/);
    expect(await screen.findByText('共 1 張圖片')).toBeInTheDocument();
  });

  it('看過章節配置但一張都沒放，預覽照樣說還沒有安排', async () => {
    open();
    tab(/章節配置/);
    await screen.findByText('第 1 章：起霧');
    tab(/排版預覽/);
    expect(await screen.findByText('還沒有安排圖片')).toBeInTheDocument();
  });
});

describe('批次改名', () => {
  it('每個範本都不會讓整批同名，看不出章節就不亂填', () => {
    open();
    fireEvent.click(screen.getByText('場景插圖'));
    expect(newNames()).toEqual(['scene-01.png', 'scene-ch02-02.png', 'scene-ch03-03.png']);
    fireEvent.click(screen.getByText('人物肖像'));
    expect(newNames()).toEqual(['character-portrait-01.png', 'character-portrait-02.png', 'character-portrait-03.png']);
    fireEvent.click(screen.getByText('章節封面'));
    expect(newNames()).toEqual(['chapter-01-cover.png', 'chapter-02-cover.png', 'chapter-03-cover.png']);
  });

  it('範本說明就是它真的會取的名字', () => {
    open();
    expect(screen.getByText('例如 scene-ch02-01.png')).toBeInTheDocument();
    expect(screen.getByText('例如 character-portrait-01.png')).toBeInTheDocument();
  });

  it('新增規則再改成編號，真的會編號；空白的規則不留下多餘的橫線', () => {
    open(['a']);
    fireEvent.click(screen.getAllByTitle('移除規則')[1]);
    expect(newNames()).toEqual(['illustration.png']);
    fireEvent.click(screen.getByRole('button', { name: '新增規則' }));
    expect(newNames()).toEqual(['illustration.png']);
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'numbering' } });
    expect(newNames()).toEqual(['illustration-01.png']);
  });

  it('後綴不管排在第幾條，都放在最後面', () => {
    open(['a']);
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'suffix' } });
    expect(newNames()).toEqual(['01-illustration.png']);
  });

  it('規則全部關掉就維持原名，不能套用', () => {
    open(['a']);
    screen.getAllByRole('checkbox').forEach(box => fireEvent.click(box));
    expect(newNames()).toEqual(['霧裡的港口']);
    expect(screen.getByRole('button', { name: /套用名稱/ })).toBeDisabled();
  });

  it('送出去的就是預覽看到的名字', async () => {
    const sent = jest.fn();
    mockTauriCommand('batch_rename_illustrations', args => {
      sent(args);
      return { success: true, data: { success_count: 2, failure_count: 0, results: [] } };
    });
    open(['a', 'b']);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /套用名稱/ })); });
    await waitFor(() => expect(sent).toHaveBeenCalledWith({
      operations: [{ id: 'a', new_name: 'illustration-01.png' }, { id: 'b', new_name: 'illustration-02.png' }],
    }));
  });
});

it('圖片資訊只列事實：尺寸、方向，小圖提醒放大會糊', () => {
  open();
  tab(/圖片資訊/);
  expect(screen.getByText('直向 1 張、橫向 1 張、正方 1 張')).toBeInTheDocument();
  const row = (name: string) => within(screen.getByText(name).closest('li')!);
  expect(row('霧裡的港口').getByText('1024×1536')).toBeInTheDocument();
  expect(row('霧裡的港口').queryByText(/可能會糊/)).not.toBeInTheDocument();
  expect(row('第 2 章 船長的臉').getByText(/可能會糊/)).toBeInTheDocument();
  expect(screen.queryByText(/適合度|%/)).not.toBeInTheDocument();
});

it('沒有尺寸紀錄的圖說不明，不猜方向也不說會糊', () => {
  open(['x'], [picture('x', '舊圖', { width: 0, height: 0 })]);
  tab(/圖片資訊/);
  expect(screen.getByText('直向 0 張、橫向 0 張、正方 0 張')).toBeInTheDocument();
  expect(within(screen.getByText('舊圖').closest('li')!).getAllByText('不明')).toHaveLength(3);
  expect(screen.queryByText(/可能會糊/)).not.toBeInTheDocument();
});
