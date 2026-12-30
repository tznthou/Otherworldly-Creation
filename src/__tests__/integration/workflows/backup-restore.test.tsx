import React from 'react';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import BackupManagerModal from '../../../renderer/src/components/Modals/BackupManagerModal';
import { api } from '../../../renderer/src/api';

/**
 * 還原會換掉所有作品。以前選完檔案就直接執行，選錯檔案沒有機會反悔。
 */
describe('備份還原', () => {
  const BACKUP = '/backups/old.db';
  let restored: string[];

  beforeEach(() => {
    restored = [];
    // 檔案對話框是作業系統的，這裡只替換「使用者選了哪個檔案」
    jest.spyOn(api.system, 'showOpenDialog').mockResolvedValue({ canceled: false, filePaths: [BACKUP] });
    mockTauriCommand('restore_database', args => {
      restored.push(args?.path as string);
      return { safety_copy: '/backups/before-restore-1.db', keys_to_reenter: ['我的 Gemini'], address_changed: ['我的 OpenAI'] };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('確認之後才還原，並告訴使用者原本的資料存在哪', async () => {
    renderWithProviders(<BackupManagerModal />);

    fireEvent.click(screen.getByText('選擇備份檔案'));
    await screen.findByText('用備份取代目前的資料');
    expect(restored).toEqual([]);

    fireEvent.click(screen.getByText('還原'));
    await screen.findByRole('alertdialog', { name: '還原完成' });
    expect(restored).toEqual([BACKUP]);
    expect(screen.getByText('/backups/before-restore-1.db')).toBeInTheDocument();
    expect(screen.getByText(/重新輸入.*我的 Gemini/)).toBeInTheDocument();
    expect(screen.getByText(/位址和還原前不同.*我的 OpenAI/)).toBeInTheDocument();
    expect(screen.queryByText('立即備份')).not.toBeInTheDocument();
  });

  it('取消就什麼都不動', async () => {
    renderWithProviders(<BackupManagerModal />);
    fireEvent.click(screen.getByText('選擇備份檔案'));
    await screen.findByText('用備份取代目前的資料');
    fireEvent.click(screen.getByText('取消'));
    expect(screen.queryByText('用備份取代目前的資料')).not.toBeInTheDocument();
    expect(restored).toEqual([]);
  });

  it('還原失敗時顯示原因，不會假裝完成', async () => {
    mockTauriCommand('restore_database', () => {
      throw new Error('這不是創世紀元的資料庫');
    });
    renderWithProviders(<BackupManagerModal />);
    fireEvent.click(screen.getByText('選擇備份檔案'));
    fireEvent.click(await screen.findByText('還原'));
    await waitFor(() => expect(screen.getByText(/這不是創世紀元的資料庫/)).toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});
