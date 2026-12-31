import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { mockTauriCommand } from '../setup';
import { renderWithProviders } from '../utils/renderWithProviders';
import { DatabaseMaintenanceSettings } from '../../../renderer/src/pages/Settings/tabs';

const HEALTHY = {
  issues: [], projects: 2, chapters: 31, characters: 7,
  size: 3 * 1024 * 1024, reclaimable: 512 * 1024, path: '/作品/genesis-chronicle.db',
};
const DAMAGED = {
  ...HEALTHY,
  chapters: null,
  issues: [{ description: '資料庫有損壞：Tree 5 page 205', suggestion: '請從以前的備份還原。' }],
};

const card = (label: string) => within(screen.getByText(label).parentElement!);
const tidyButton = () => screen.getByRole('button', { name: /^整理/ });

const open = async (health: unknown = HEALTHY) => {
  mockTauriCommand('health_check', () => health);
  const view = renderWithProviders(<DatabaseMaintenanceSettings />);
  await screen.findByText(/資料庫正常|要處理|檢查失敗/);
  return view;
};

it('一打開就檢查，數量、大小和檔案位置照實寫', async () => {
  await open();
  expect(screen.getByRole('heading', { name: '資料庫正常' })).toBeInTheDocument();
  expect(card('作品').getByText('2')).toBeInTheDocument();
  expect(card('章節').getByText('31')).toBeInTheDocument();
  expect(card('角色').getByText('7')).toBeInTheDocument();
  expect(card('佔用空間').getByText('3 MB')).toBeInTheDocument();
  expect(screen.getByText('/作品/genesis-chronicle.db')).toBeInTheDocument();
  expect(screen.getByText(/刪掉的內容還佔著 512 KB/)).toBeInTheDocument();
});

it('有問題就說是什麼、該怎麼做；讀不到的數量不說成 0', async () => {
  await open(DAMAGED);
  expect(screen.getByRole('heading', { name: '有 1 個地方要處理' })).toBeInTheDocument();
  expect(screen.getByText('資料庫有損壞：Tree 5 page 205')).toBeInTheDocument();
  expect(screen.getByText('請從以前的備份還原。')).toBeInTheDocument();
  expect(card('章節').getByText('讀不到')).toBeInTheDocument();
  expect(screen.queryByText('資料庫正常')).not.toBeInTheDocument();
});

it('檢查不了就說原因，不會說正常；重新檢查成功後原因就收掉', async () => {
  mockTauriCommand('health_check', () => { throw new Error('資料庫忙碌'); });
  renderWithProviders(<DatabaseMaintenanceSettings />);
  expect(await screen.findByText(/資料庫忙碌/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '檢查失敗' })).toBeInTheDocument();
  expect(screen.queryByText('資料庫正常')).not.toBeInTheDocument();

  mockTauriCommand('health_check', () => HEALTHY);
  fireEvent.click(screen.getByRole('button', { name: '重新檢查' }));
  expect(await screen.findByRole('heading', { name: '資料庫正常' })).toBeInTheDocument();
  expect(screen.queryByText(/資料庫忙碌/)).not.toBeInTheDocument();

  mockTauriCommand('health_check', () => { throw new Error('檔案不見了'); });
  fireEvent.click(screen.getByRole('button', { name: '重新檢查' }));
  expect(await screen.findByText(/檔案不見了/)).toBeInTheDocument();
  expect(screen.queryByText('資料庫正常')).not.toBeInTheDocument();
  expect(screen.queryByText('章節')).not.toBeInTheDocument();
});

it('整理完才說整理好，並重新檢查；整理中不能再按', async () => {
  await open();
  let finish: (freed: number) => void = () => {};
  const tidied = jest.fn(() => new Promise<number>(resolve => { finish = resolve; }));
  mockTauriCommand('run_database_maintenance', tidied);
  mockTauriCommand('health_check', () => ({ ...HEALTHY, size: 1024 * 1024, reclaimable: 0 }));

  fireEvent.click(tidyButton());
  await waitFor(() => expect(tidied).toHaveBeenCalledTimes(1));
  expect(tidyButton()).toBeDisabled();
  expect(screen.getByRole('button', { name: '重新檢查' })).toBeDisabled();
  expect(screen.queryByText(/整理好了/)).not.toBeInTheDocument();

  await act(async () => { finish(2 * 1024 * 1024); });
  expect(await screen.findByText('整理好了，收回 2 MB')).toBeInTheDocument();
  expect(card('佔用空間').getByText('1 MB')).toBeInTheDocument();
  expect(screen.queryByText(/還佔著/)).not.toBeInTheDocument();
  expect(tidyButton()).toBeEnabled();
});

it('沒有空間可以收回就照實說', async () => {
  await open();
  mockTauriCommand('run_database_maintenance', () => 0);
  await act(async () => { fireEvent.click(tidyButton()); });
  expect(await screen.findByText('整理好了，沒有多餘的空間可以收回')).toBeInTheDocument();

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重新檢查' })); });
  expect(screen.queryByText(/整理好了/)).not.toBeInTheDocument();
});

it('整理失敗就說原因，不說整理好了，也不說修好了', async () => {
  await open(DAMAGED);
  mockTauriCommand('run_database_maintenance', () => { throw new Error('資料庫內容已損壞。沒有整理'); });
  await act(async () => { fireEvent.click(tidyButton()); });
  expect(await screen.findByText(/資料庫內容已損壞。沒有整理/)).toBeInTheDocument();
  expect(screen.queryByText(/整理好了|修復/)).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '有 1 個地方要處理' })).toBeInTheDocument();
  expect(tidyButton()).toBeEnabled();
});

it('備份和還原打開同一個備份視窗', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: '另存備份或還原' }));
  expect(await screen.findByRole('button', { name: '立即備份' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '選擇備份檔案' })).toBeInTheDocument();
});
