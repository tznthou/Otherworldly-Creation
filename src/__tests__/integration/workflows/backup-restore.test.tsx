import React from 'react';
import { act, screen, waitFor, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriChapter, mockTauriCommand } from '../setup';
import DatabaseMaintenance from '../../../renderer/src/pages/DatabaseMaintenance/DatabaseMaintenance';
import BackupManagerModal from '../../../renderer/src/components/Modals/BackupManagerModal';
import RestoreGate from '../../../renderer/src/components/Startup/RestoreGate';
import { api } from '../../../renderer/src/api';
import { createAppStore } from '../../../renderer/src/store/store';
import { flushChapters } from '../../../renderer/src/store/chapterSaving';
import {
  fetchChaptersByProjectId, setCurrentChapter, updateCurrentChapterContent,
} from '../../../renderer/src/store/slices/chaptersSlice';
import { generateTextWithProvider } from '../../../renderer/src/store/slices/aiSlice';
import { drawRequests } from '../../../renderer/src/store/slices/visualCreationSlice';
import type { AIGenerationRequestData } from '../../../renderer/src/api/models';

/** 還原中與還原完成的畫面在最外層，和程式裡一樣包起來 */
const showModal = (store = createAppStore()) =>
  renderWithProviders(<RestoreGate><BackupManagerModal /></RestoreGate>, { store });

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
      return { safety_copy: '/backups/before-restore-1.db', can_restore_again: true, keys_to_reenter: ['我的 Gemini'], addresses_to_check: ['我的 OpenAI'] };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('確認之後才還原，並告訴使用者原本的資料存在哪', async () => {
    showModal();

    fireEvent.click(screen.getByText('選擇備份檔案'));
    await screen.findByText('用備份取代目前的資料');
    expect(restored).toEqual([]);

    fireEvent.click(screen.getByText('還原'));
    await screen.findByRole('alertdialog', { name: '還原完成' });
    expect(restored).toEqual([BACKUP]);
    expect(screen.getByText('/backups/before-restore-1.db')).toBeInTheDocument();
    expect(screen.getByText(/用這個檔案再還原一次就能回到剛才/)).toBeInTheDocument();
    expect(screen.getByText(/重新輸入.*我的 Gemini/)).toBeInTheDocument();
    expect(screen.getByText(/確認服務端點.*我的 OpenAI/)).toBeInTheDocument();
    expect(screen.queryByText('立即備份')).not.toBeInTheDocument();
  });

  it('原本的資料庫壞掉時，不能說那一份可以拿來還原', async () => {
    mockTauriCommand('restore_database', () => (
      { safety_copy: '/backups/damaged-1.db', can_restore_again: false, keys_to_reenter: [], addresses_to_check: [] }
    ));
    showModal();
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
    showModal();
    fireEvent.click(screen.getByText('選擇備份檔案'));

    await waitFor(() => expect(pick).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: '/data/backups' })));
    await waitFor(() => expect(screen.queryByText(/正在選擇/)).not.toBeInTheDocument());
    expect(screen.queryByText('用備份取代目前的資料')).not.toBeInTheDocument();
  });

  it('取消就什麼都不動', async () => {
    showModal();
    fireEvent.click(screen.getByText('選擇備份檔案'));
    await screen.findByText('用備份取代目前的資料');
    fireEvent.click(screen.getByText('取消'));
    expect(screen.queryByText('用備份取代目前的資料')).not.toBeInTheDocument();
    expect(screen.queryByText('正在還原備份')).not.toBeInTheDocument();
    expect(restored).toEqual([]);
  });

  it('插畫還在畫、AI 還在寫的時候不還原：做完才寫回來的會混進剛還原的作品', async () => {
    const store = createAppStore();
    const writing = {} as AIGenerationRequestData;
    const work = [
      [drawRequests.pending('r1', 'p1'), drawRequests.fulfilled(0, 'r1', 'p1'), /插畫還在畫/],
      [generateTextWithProvider.pending('r2', writing), generateTextWithProvider.fulfilled('', 'r2', writing), /AI 還在寫/],
    ] as const;
    showModal(store);
    for (const [started, finished, reason] of work) {
      act(() => { store.dispatch(started); });
      fireEvent.click(screen.getByText('選擇備份檔案'));
      fireEvent.click(await screen.findByText('還原'));
      expect(await screen.findByText(reason)).toBeInTheDocument();
      expect(screen.queryByText('正在還原備份')).not.toBeInTheDocument();
      expect(restored).toEqual([]);
      act(() => { store.dispatch(finished); });
    }

    fireEvent.click(screen.getByText('選擇備份檔案'));
    fireEvent.click(await screen.findByText('還原'));
    await screen.findByRole('alertdialog', { name: '還原完成' });
    expect(restored).toEqual([BACKUP]);
  });

  it('還原失敗時顯示原因，不會假裝完成', async () => {
    mockTauriCommand('restore_database', () => {
      throw new Error('這不是創世紀元的資料庫');
    });
    showModal();
    fireEvent.click(screen.getByText('選擇備份檔案'));
    fireEvent.click(await screen.findByText('還原'));
    await waitFor(() => expect(screen.getByText(/這不是創世紀元的資料庫/)).toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('還原進行中整個畫面都不能操作，失敗才放開', async () => {
    let finish = () => {};
    mockTauriCommand('restore_database', () => new Promise((_, reject) => {
      finish = () => reject(new Error('這不是創世紀元的資料庫'));
    }));
    showModal();
    const isUsable = () => screen.getByText('備份還原功能').closest('[inert]') === null;
    fireEvent.click(screen.getByText('選擇備份檔案'));
    const confirm = await screen.findByText('還原');
    expect(isUsable()).toBe(true);

    fireEvent.click(confirm);
    expect(await screen.findByRole('status')).toHaveTextContent('正在還原備份');
    expect(isUsable()).toBe(false);

    finish();
    await screen.findByText(/這不是創世紀元的資料庫/);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(isUsable()).toBe(true);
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

  it('還原之後，存不進去的舊稿不會寫進剛還原的作品', async () => {
    const store = await withUnsavedChapter();
    showModal(store);
    fireEvent.click(screen.getByText('選擇備份檔案'));
    fireEvent.click(await screen.findByText('還原'));
    await screen.findByRole('alertdialog', { name: '還原完成' });

    const written: unknown[] = [];
    mockTauriCommand('update_chapter', args => { written.push(args?.chapter); });
    await store.dispatch(flushChapters());
    expect(written).toEqual([]);
  });

  it('有稿子還沒存進去時，確認之前先點名是哪一章', async () => {
    const store = await withUnsavedChapter();
    showModal(store);
    fireEvent.click(screen.getByText('選擇備份檔案'));
    const warning = await screen.findByText(/還沒存進去/);
    expect(warning).toHaveTextContent('〈燈塔〉');
    expect(warning).toHaveTextContent('還原後會不見');
    expect(warning).not.toHaveTextContent('退潮');
    expect(restored).toEqual([]);
  });

  it('稿子都存好了就不提', async () => {
    showModal();
    fireEvent.click(screen.getByText('選擇備份檔案'));
    await screen.findByText('用備份取代目前的資料');
    expect(screen.queryByText(/還沒存進去/)).not.toBeInTheDocument();
  });

  it('還原完成後按下重新載入，頁面真的會重新載入', async () => {
    // jsdom 不支援換頁，呼叫 reload 時會回報 Not implemented: navigation
    const reported = jest.spyOn(console, 'error').mockImplementation(() => {});
    const reloads = () => reported.mock.calls.filter(([e]) => /not implemented: navigation/i.test(String(e?.message ?? e)));
    showModal();
    fireEvent.click(screen.getByText('選擇備份檔案'));
    fireEvent.click(await screen.findByText('還原'));
    const reload = await screen.findByText('重新載入');
    expect(reloads()).toHaveLength(0);

    fireEvent.click(reload);
    expect(reloads()).toHaveLength(1);
  });

  it('從維護頁匯入備份走同一個視窗：先確認，換好之後只剩重新載入', async () => {
    renderWithProviders(<RestoreGate><DatabaseMaintenance /></RestoreGate>);
    fireEvent.click(await screen.findByText('匯入備份'));
    fireEvent.click(await screen.findByText('選擇備份檔案'));
    await screen.findByText('用備份取代目前的資料');
    expect(restored).toEqual([]);

    fireEvent.click(screen.getByText('還原'));
    await screen.findByRole('alertdialog', { name: '還原完成' });
    expect(restored).toEqual([BACKUP]);
    expect(screen.queryByText('匯入備份')).not.toBeInTheDocument();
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
