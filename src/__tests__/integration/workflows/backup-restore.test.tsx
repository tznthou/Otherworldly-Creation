import React from 'react';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriChapter, mockTauriCommand } from '../setup';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';
import DatabaseMaintenance from '../../../renderer/src/pages/DatabaseMaintenance/DatabaseMaintenance';
import BackupManagerModal from '../../../renderer/src/components/Modals/BackupManagerModal';
import { api } from '../../../renderer/src/api';
import { createAppStore } from '../../../renderer/src/store/store';
import { flushChapters } from '../../../renderer/src/store/chapterSaving';
import {
  fetchChaptersByProjectId, setCurrentChapter, updateCurrentChapterContent,
} from '../../../renderer/src/store/slices/chaptersSlice';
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
      return { safety_copy: '/backups/before-restore-1.db', can_restore_again: true, keys_to_reenter: ['我的 Gemini'], address_changed: ['我的 OpenAI'] };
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
    expect(screen.getByText(/用這個檔案再還原一次就能回到剛才/)).toBeInTheDocument();
    expect(screen.getByText(/重新輸入.*我的 Gemini/)).toBeInTheDocument();
    expect(screen.getByText(/位址和還原前不同.*我的 OpenAI/)).toBeInTheDocument();
    expect(screen.queryByText('立即備份')).not.toBeInTheDocument();
  });

  it('原本的資料庫壞掉時，不能說那一份可以拿來還原', async () => {
    mockTauriCommand('restore_database', () => (
      { safety_copy: '/backups/damaged-1.db', can_restore_again: false, keys_to_reenter: [], address_changed: [] }
    ));
    renderWithProviders(<BackupManagerModal />);
    fireEvent.click(screen.getByText('選擇備份檔案'));
    fireEvent.click(await screen.findByText('還原'));

    await screen.findByRole('alertdialog', { name: '還原完成' });
    expect(screen.getByText('/backups/damaged-1.db')).toBeInTheDocument();
    expect(screen.queryByText(/再還原一次就能回到剛才/)).not.toBeInTheDocument();
    expect(screen.getByText(/先不要刪掉/)).toBeInTheDocument();
    expect(screen.getByText(/不要傳給別人/)).toBeInTheDocument();
  });

  it('選檔案的視窗停在備份資料夾，取消選擇就什麼都不做', async () => {
    mockTauriCommand('get_default_backup_dir', () => '/data/backups');
    const pick = jest.spyOn(api.system, 'showOpenDialog').mockResolvedValue({ canceled: true, filePaths: [] });
    renderWithProviders(<BackupManagerModal />);
    fireEvent.click(screen.getByText('選擇備份檔案'));

    await waitFor(() => expect(pick).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: '/data/backups' })));
    await waitFor(() => expect(screen.queryByText(/正在選擇/)).not.toBeInTheDocument());
    expect(screen.queryByText('用備份取代目前的資料')).not.toBeInTheDocument();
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

  it('還原進行中不能關掉視窗，不然看不到結果，也不會重新載入', async () => {
    let finish = () => {};
    mockTauriCommand('restore_database', () => new Promise((_, reject) => {
      finish = () => reject(new Error('這不是創世紀元的資料庫'));
    }));
    renderWithProviders(<BackupManagerModal />);
    const closing = () => [screen.getByRole('button', { name: '關閉' }), screen.getByRole('button', { name: '關閉視窗' })];
    closing().forEach(button => expect(button).toBeEnabled());

    fireEvent.click(screen.getByText('選擇備份檔案'));
    fireEvent.click(await screen.findByText('還原'));
    await screen.findByText('還原中...');
    closing().forEach(button => expect(button).toBeDisabled());

    finish();
    await screen.findByText(/這不是創世紀元的資料庫/);
    closing().forEach(button => expect(button).toBeEnabled());
  });

  /** 〈燈塔〉最後寫的字存不進去，〈退潮〉存好了 */
  const withUnsavedChapter = async () => {
    mockTauriCommand('get_chapters_by_project_id', () => [
      createMockTauriChapter({ id: 'c1', project_id: 'p1', title: '燈塔' }),
      createMockTauriChapter({ id: 'c2', project_id: 'p1', title: '退潮' }),
    ]);
    mockTauriCommand('update_chapter', args => {
      if ((args?.chapter as { id: string }).id === 'c1') throw new Error('存放作品的檔案已經損壞');
    });
    const store = createAppStore();
    await store.dispatch(fetchChaptersByProjectId('p1'));
    for (const written of store.getState().chapters.chapters) {
      store.dispatch(setCurrentChapter(written));
      store.dispatch(updateCurrentChapterContent([{ type: 'paragraph', children: [{ text: '最後寫的' }] }]));
    }
    await store.dispatch(flushChapters());
    return store;
  };

  it.each([
    ['備份視窗', <BackupManagerModal />, '選擇備份檔案', '還原'],
    ['維護頁', <DatabaseMaintenance />, '匯入備份', '匯入'],
  ])('從%s還原之後，存不進去的舊稿不會寫進剛還原的作品', async (_, entry, chooseFile, confirm) => {
    (open as jest.Mock).mockResolvedValue(BACKUP);
    const store = await withUnsavedChapter();
    renderWithProviders(entry, { store });
    fireEvent.click(await screen.findByText(chooseFile));
    fireEvent.click(await screen.findByText(confirm));
    await screen.findByRole('alertdialog', { name: '還原完成' });

    const written: unknown[] = [];
    mockTauriCommand('update_chapter', args => { written.push(args?.chapter); });
    await store.dispatch(flushChapters());
    expect(written).toEqual([]);
  });

  it('有稿子還沒存進去時，確認之前先點名是哪一章', async () => {
    const store = await withUnsavedChapter();
    renderWithProviders(<BackupManagerModal />, { store });
    fireEvent.click(screen.getByText('選擇備份檔案'));
    const warning = await screen.findByText(/還沒存進去/);
    expect(warning).toHaveTextContent('〈燈塔〉');
    expect(warning).toHaveTextContent('還原後會不見');
    expect(warning).not.toHaveTextContent('退潮');
    expect(restored).toEqual([]);
  });

  it('稿子都存好了就不提', async () => {
    renderWithProviders(<BackupManagerModal />);
    fireEvent.click(screen.getByText('選擇備份檔案'));
    await screen.findByText('用備份取代目前的資料');
    expect(screen.queryByText(/還沒存進去/)).not.toBeInTheDocument();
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
