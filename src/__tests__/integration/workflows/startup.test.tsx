import React, { useEffect } from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import { api } from '../../../renderer/src/api';
import { SettingsService } from '../../../renderer/src/services/settingsService';
import { DEFAULT_SETTINGS } from '../../../renderer/src/store/slices/settingsSlice';
import RestoreGate from '../../../renderer/src/components/Startup/RestoreGate';
import StartupGate from '../../../renderer/src/components/Startup/StartupGate';

const BROKEN = {
  damaged: true,
  in_use: false,
  reason: '存放作品的檔案已經損壞',
  detail: 'file is not a database',
  path: '/data/genesis-chronicle.db',
  backup_dir: '/data/backups',
};
const FULL = { ...BROKEN, damaged: false, reason: '磁碟沒有空間了，請先清出一些空間', detail: 'database or disk is full' };
const IN_USE = { ...FULL, in_use: true, reason: '另一個程式正在使用這個檔案，請先關掉其他開著的創世紀元', detail: 'database is locked' };
const BACKUP = '/data/backups/genesis-chronicle-backup-20261230-090000.db';

/** 主程式一掛上就會開始讀寫資料庫 */
const MainApp: React.FC = () => {
  useEffect(() => { void api.projects.getAll(); }, []);
  return <p>專案總覽</p>;
};

describe('開啟程式', () => {
  let reads: number;
  let restored: unknown[];
  let openedAt: unknown[];

  beforeEach(() => {
    reads = 0;
    restored = [];
    openedAt = [];
    document.body.insertAdjacentHTML('beforeend', '<div id="loading">創世紀元</div>');
    mockTauriCommand('get_all_projects', () => { reads += 1; return []; });
    mockTauriCommand('show_open_dialog', args => {
      openedAt.push((args?.options as { defaultPath?: string }).defaultPath);
      return { canceled: false, filePaths: [BACKUP] };
    });
    mockTauriCommand('get_default_backup_dir', () => '/data/backups');
    mockTauriCommand('restore_database', args => {
      restored.push(args?.path);
      return { safety_copy: '/data/backups/damaged-1.db', can_restore_again: false, keys_to_reenter: [], addresses_to_check: [] };
    });
  });
  afterEach(() => {
    document.getElementById('loading')?.remove();
    jest.restoreAllMocks();
  });

  const start = () => renderWithProviders(<RestoreGate><StartupGate><MainApp /></StartupGate></RestoreGate>);

  it('資料庫打得開才進主程式，確認完之前什麼都不讀', async () => {
    let answer = (_: null) => {};
    mockTauriCommand('open_database', () => new Promise(resolve => { answer = resolve; }));
    start();
    await waitFor(() => expect(document.getElementById('loading')).toBeInTheDocument());
    expect(screen.queryByText('專案總覽')).not.toBeInTheDocument();
    expect(reads).toBe(0);

    answer(null);
    expect(await screen.findByText('專案總覽')).toBeInTheDocument();
    expect(document.getElementById('loading')).not.toBeInTheDocument();
    expect(reads).toBe(1);
  });

  it('檔案壞了就說清楚，並帶使用者從備份還原', async () => {
    mockTauriCommand('open_database', () => BROKEN);
    start();

    expect(await screen.findByRole('heading', { name: '打不開你的作品' })).toBeInTheDocument();
    expect(screen.getByText(/存放作品的檔案已經損壞/)).toBeInTheDocument();
    expect(screen.getByText(BROKEN.path)).toBeInTheDocument();
    expect(screen.getByText(BROKEN.backup_dir)).toBeInTheDocument();
    expect(screen.getByText(/file is not a database/)).toBeInTheDocument();
    expect(screen.getByText(/請選一份最近的備份還原/)).toBeInTheDocument();
    expect(screen.getByText(/-wal.*一起移到別的資料夾/)).toBeInTheDocument();
    expect(document.getElementById('loading')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '從備份還原' }));
    expect(await screen.findByText(new RegExp(BACKUP))).toBeInTheDocument();
    expect(openedAt).toEqual(['/data/backups']);
    expect(restored).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: '還原' }));
    await screen.findByRole('alertdialog', { name: '還原完成' });
    expect(restored).toEqual([BACKUP]);
    expect(screen.getByText('/data/backups/damaged-1.db')).toBeInTheDocument();
    expect(reads).toBe(0);
  });

  it('選了備份又取消，什麼都不換', async () => {
    mockTauriCommand('open_database', () => BROKEN);
    start();
    fireEvent.click(await screen.findByRole('button', { name: '從備份還原' }));
    await screen.findByText('用備份取代打不開的資料');
    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    expect(screen.queryByText('用備份取代打不開的資料')).not.toBeInTheDocument();
    expect(screen.queryByText('正在還原備份')).not.toBeInTheDocument();
    expect(restored).toEqual([]);
    expect(screen.getByRole('button', { name: '從備份還原' })).toBeEnabled();
  });

  it('備份存在別的資料夾時，選檔案的視窗就停在那裡', async () => {
    jest.spyOn(SettingsService, 'loadSettings').mockResolvedValue({
      ...DEFAULT_SETTINGS,
      backup: { ...DEFAULT_SETTINGS.backup, backupLocation: '/usb/novels' },
    });
    mockTauriCommand('open_database', () => BROKEN);
    start();
    fireEvent.click(await screen.findByRole('button', { name: '從備份還原' }));

    await waitFor(() => expect(openedAt).toEqual(['/usb/novels']));
  });

  it('問不到備份資料夾在哪，照樣可以選檔案', async () => {
    mockTauriCommand('open_database', () => BROKEN);
    mockTauriCommand('get_default_backup_dir', () => { throw new Error('找不到家目錄'); });
    start();
    fireEvent.click(await screen.findByRole('button', { name: '從備份還原' }));

    expect(await screen.findByText(new RegExp(BACKUP))).toBeInTheDocument();
    expect(openedAt).toEqual([undefined]);
  });

  it('還原失敗時說明原因，畫面留在原地可以再選一次', async () => {
    let fail = () => {};
    mockTauriCommand('open_database', () => BROKEN);
    mockTauriCommand('restore_database', () => new Promise((_, reject) => {
      fail = () => reject(new Error('這個檔案不是創世紀元的備份'));
    }));
    start();
    fireEvent.click(await screen.findByRole('button', { name: '從備份還原' }));
    fireEvent.click(await screen.findByRole('button', { name: '還原' }));
    expect(await screen.findByText('正在還原備份')).toBeInTheDocument();
    expect(screen.queryByText('用備份取代打不開的資料')).not.toBeInTheDocument();

    fail();
    expect(await screen.findByText(/這個檔案不是創世紀元的備份/)).toBeInTheDocument();
    expect(screen.queryByText('正在還原備份')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '從備份還原' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: '再試一次' }));
    await waitFor(() => expect(screen.queryByText(/這個檔案不是創世紀元的備份/)).not.toBeInTheDocument());
  });

  it('檔案沒壞時說明原因，排除之後再試一次就能進去', async () => {
    let answer = (_: typeof FULL) => {};
    const answers = [FULL, new Promise(resolve => { answer = resolve; }), null];
    mockTauriCommand('open_database', () => answers.shift());
    start();
    expect(await screen.findByText(/磁碟沒有空間了/)).toBeInTheDocument();
    expect(screen.getByText(/處理好之後按「再試一次」/)).toBeInTheDocument();
    expect(screen.queryByText(/損壞|請選一份最近的備份還原|移到別的資料夾|還是打不開/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '再試一次' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '再試一次' })).toBeDisabled());
    expect(screen.getByRole('button', { name: '從備份還原' })).toBeDisabled();
    answer(FULL);
    await waitFor(() => expect(screen.getByRole('button', { name: '再試一次' })).toBeEnabled());
    expect(screen.getByText(/還是打不開/)).toBeInTheDocument();
    expect(reads).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: '再試一次' }));
    expect(await screen.findByText('專案總覽')).toBeInTheDocument();
  });

  it('只是被別的程式占用時不提供還原，換掉的會是一份好好的作品', async () => {
    mockTauriCommand('open_database', () => IN_USE);
    start();
    expect(await screen.findByText(/另一個程式正在使用這個檔案/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '從備份還原' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '再試一次' })).toBeEnabled();
  });

  it('連狀態都問不到時也要說，不能停在開場畫面', async () => {
    mockTauriCommand('open_database', () => { throw new Error('程式內部出錯'); });
    start();

    expect(await screen.findByRole('heading', { name: '打不開你的作品' })).toBeInTheDocument();
    expect(screen.getByText(/程式內部出錯/)).toBeInTheDocument();
    expect(screen.queryByText(/作品存放的檔案|錯誤訊息/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '從備份還原' })).toBeEnabled();
    expect(document.getElementById('loading')).not.toBeInTheDocument();
  });

  it('可以打開檔案所在的資料夾；打不開也說一聲', async () => {
    const shown: unknown[] = [];
    mockTauriCommand('open_database', () => BROKEN);
    mockTauriCommand('show_in_folder', args => { shown.push(args?.path); });
    start();
    fireEvent.click(await screen.findByRole('button', { name: '打開所在的資料夾' }));
    await waitFor(() => expect(shown).toEqual([BROKEN.path]));

    mockTauriCommand('show_in_folder', () => { throw new Error('找不到這個檔案，可能已經被移走'); });
    fireEvent.click(screen.getByRole('button', { name: '打開所在的資料夾' }));
    expect(await screen.findByText(/可能已經被移走/)).toBeInTheDocument();
  });
});
