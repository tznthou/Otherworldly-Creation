import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import GalleryTab from '../../../renderer/src/components/AI/VisualCreation/GalleryTab/GalleryTab';

const project = {
  id: 'p1',
  name: '測試專案',
  description: '',
  type: 'isekai',
  createdAt: '2026-08-05T00:00:00Z',
  updatedAt: '2026-08-05T00:00:00Z',
};
const preloadedState = { projects: { projects: [], currentProject: project, loading: false, error: null } };

const image = (name: string, model: string, day: number) => ({
  id: name,
  project_id: 'p1',
  original_prompt: `提示詞 ${name}`,
  display_name: name,
  image_url: `https://example.test/${name}.png`,
  model,
  width: 1024,
  height: 768,
  enhance: false,
  status: 'completed',
  created_at: `2026-08-0${day}T00:00:00Z`,
  is_favorite: false,
  provider: 'pollinations',
  is_free: true,
  is_confirmed: true,
});

const shownNames = () => screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent);

async function openAsList() {
  mockTauriCommand('get_illustration_history', () => ({
    success: true,
    illustrations: [image('城堡', 'flux', 1), image('海邊', 'turbo', 3), image('森林', 'anime', 2)],
  }));
  renderWithProviders(<GalleryTab />, { preloadedState });
  fireEvent.click(screen.getByText('📋 列表'));
  await screen.findByText('城堡');
}

describe('瀏覽圖庫', () => {
  it('依選擇的方式排序', async () => {
    await openAsList();
    expect(shownNames()).toEqual(['海邊', '森林', '城堡']);

    fireEvent.change(screen.getByDisplayValue('按日期排序'), { target: { value: 'type' } });
    expect(shownNames()).toEqual(['森林', '城堡', '海邊']);
  });

  it('看大圖不會順便選取，方向鍵換張，ESC 關閉', async () => {
    await openAsList();
    fireEvent.click(screen.getAllByRole('button', { name: '看大圖' })[0]);
    const dialog = await screen.findByRole('dialog', { name: '看大圖' });
    expect(within(dialog).getByText('海邊')).toBeTruthy();
    expect(screen.getByText('已選擇 0 張')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(within(screen.getByRole('dialog')).getByText('森林')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('讀不到插畫時說出原因，並能再試一次', async () => {
    mockTauriCommand('get_illustration_history', () => {
      throw '資料庫正被其他程式使用';
    });
    renderWithProviders(<GalleryTab />, { preloadedState });
    expect((await screen.findByRole('alert')).textContent).toContain('資料庫正被其他程式使用');

    mockTauriCommand('get_illustration_history', () => ({ success: true, illustrations: [] }));
    fireEvent.click(screen.getByText('再試一次'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
