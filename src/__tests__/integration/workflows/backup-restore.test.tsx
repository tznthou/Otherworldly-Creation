import React from 'react';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';
import DatabaseMaintenance from '../../../renderer/src/pages/DatabaseMaintenance/DatabaseMaintenance';
import BackupManagerModal from '../../../renderer/src/components/Modals/BackupManagerModal';
import { api } from '../../../renderer/src/api';
import { open } from '@tauri-apps/plugin-dialog';

jest.mock('@tauri-apps/plugin-dialog', () => ({
  ...jest.requireActual('@tauri-apps/plugin-dialog'),
  open: jest.fn(),
}));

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

  it('還原完成後按下重新載入，頁面真的會重新載入', async () => {
    // jsdom 不支援換頁，呼叫 reload 時會回報 Not implemented: navigation
    const reported = jest.spyOn(console, 'error').mockImplementation(() => {});
    const reloads = () => reported.mock.calls.filter(([e]) => /not implemented: navigation/i.test(String(e?.message ?? e)));
    renderWithProviders(<BackupManagerModal />);
    fireEvent.click(screen.getByText('選擇備份檔案'));
    fireEvent.click(await screen.findByText('還原'));
    const reload = await screen.findByText('重新載入');
    expect(reloads()).toHaveLength(0);

    fireEvent.click(reload);
    expect(reloads()).toHaveLength(1);
  });

  it('從維護頁匯入備份也要確認，完成後一樣要重新載入', async () => {
    (open as jest.Mock).mockResolvedValue(BACKUP);
    renderWithProviders(<DatabaseMaintenance />);

    fireEvent.click(await screen.findByText('匯入備份'));
    await screen.findByText('確認匯入備份');
    expect(restored).toEqual([]);

    fireEvent.click(screen.getByText('匯入'));
    await screen.findByRole('alertdialog', { name: '還原完成' });
    expect(restored).toEqual([BACKUP]);
    expect(screen.getByText('/backups/before-restore-1.db')).toBeInTheDocument();
  });

  it('從維護頁還原失敗時說明原因', async () => {
    (open as jest.Mock).mockResolvedValue(BACKUP);
    mockTauriCommand('restore_database', () => {
      throw new Error('這不是創世紀元的資料庫');
    });
    renderWithProviders(<><DatabaseMaintenance /><NotificationContainer /></>);
    fireEvent.click(await screen.findByText('匯入備份'));
    fireEvent.click(await screen.findByText('匯入'));

    expect(await screen.findByText(/這不是創世紀元的資料庫/)).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});

describe('手動備份', () => {
  const TARGET = '/usb/novel.db';
  beforeEach(() => {
    jest.spyOn(api.system, 'showSaveDialog').mockResolvedValue({ canceled: false, filePath: TARGET });
  });
  afterEach(() => jest.restoreAllMocks());

  it('後端真的存好之後才說成功', async () => {
    const saved: unknown[] = [];
    let finish = () => {};
    mockTauriCommand('backup_database', args => {
      saved.push(args?.path);
      return new Promise<void>(resolve => { finish = resolve; });
    });
    renderWithProviders(<BackupManagerModal />);

    fireEvent.click(screen.getByText('立即備份'));
    await waitFor(() => expect(saved).toEqual([TARGET]));
    expect(screen.queryByText(/備份已成功/)).not.toBeInTheDocument();

    finish();
    expect(await screen.findByText(`備份已成功建立至：${TARGET}`)).toBeInTheDocument();
  });

  it('檔名用這台電腦的日期，半夜備份不會寫成昨天', async () => {
    jest.useFakeTimers({ now: new Date('2026-01-02T00:30:00+08:00'), doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick'] });
    try {
      mockTauriCommand('backup_database', () => undefined);
      renderWithProviders(<BackupManagerModal />);
      fireEvent.click(screen.getByText('立即備份'));
      await screen.findByText(/備份已成功/);
      expect(api.system.showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: '創世紀元備份_2026-01-02.db' }));
    } finally {
      jest.useRealTimers();
    }
  });

  it('存不進去時說明原因，不說成功', async () => {
    mockTauriCommand('backup_database', () => {
      throw new Error('磁碟空間不足');
    });
    renderWithProviders(<BackupManagerModal />);
    fireEvent.click(screen.getByText('立即備份'));

    expect(await screen.findByText(/磁碟空間不足/)).toBeInTheDocument();
    expect(screen.queryByText(/備份已成功/)).not.toBeInTheDocument();
  });
});
