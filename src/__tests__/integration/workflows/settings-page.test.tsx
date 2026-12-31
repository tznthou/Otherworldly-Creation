import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import SettingsMain from '../../../renderer/src/pages/Settings/SettingsMain';
import { AutoBackupService } from '../../../renderer/src/services/autoBackupService';
import { SettingsService } from '../../../renderer/src/services/settingsService';
import { updateUISettings } from '../../../renderer/src/store/slices/settingsSlice';

const openTab = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('設定頁', () => {
  beforeEach(() => jest.spyOn(SettingsService, 'saveSettings').mockResolvedValue(undefined));
  afterEach(() => { AutoBackupService.destroy(); jest.restoreAllMocks(); });

  it('每一頁都沒有按不動的開關，也沒有「開發中」', () => {
    const { container } = renderWithProviders(<SettingsMain />);
    const tabs = [...container.querySelectorAll('nav button')].map(b => b.textContent!);
    expect(tabs).not.toContain('隱私');
    for (const tab of tabs) {
      openTab(tab);
      expect(container.textContent).not.toMatch(/開發中|未實作|已遷移|已實現/);
      expect(container.querySelectorAll('input:disabled, select:disabled')).toHaveLength(0);
    }
  });

  it('備份間隔清空再離開，回到原本的數字；打太大也不會存進去', async () => {
    const { store } = renderWithProviders(<SettingsMain />);
    openTab('備份');
    const hours = screen.getByLabelText(/備份間隔/) as HTMLInputElement;
    const stored = () => store.getState().settings.settings.backup.backupInterval;

    fireEvent.change(hours, { target: { value: '' } });
    expect(stored()).toBe(24);
    fireEvent.change(hours, { target: { value: '9999' } });
    expect(stored()).toBe(24);
    fireEvent.blur(hours);
    expect(hours.value).toBe('24');
    fireEvent.change(hours, { target: { value: '48' } });
    expect(stored()).toBe(48);
  });

  it('還沒儲存的修改，離開再回來還在', async () => {
    const { store, unmount } = renderWithProviders(<SettingsMain />);
    store.dispatch(updateUISettings({ showStatusBar: false }));
    unmount();
    renderWithProviders(<SettingsMain />, { store });
    openTab('介面');
    expect(await screen.findByLabelText(/顯示狀態列/)).not.toBeChecked();
    expect(screen.getByRole('button', { name: /儲存設定/ })).toBeEnabled();
  });

  it('檢查更新會說出結果：有新版、已是最新、失敗', async () => {
    mockTauriCommand('get_app_version', () => '2.0.1');
    renderWithProviders(<SettingsMain />);
    openTab('更新');
    const check = () => fireEvent.click(screen.getByRole('button', { name: '檢查更新' }));

    mockTauriCommand('check_for_updates', () => ({ hasUpdate: true, currentVersion: '2.0.1', latestVersion: '2.1.0' }));
    check();
    expect(await screen.findByText(/2\.1\.0/)).toBeInTheDocument();

    mockTauriCommand('check_for_updates', () => ({ hasUpdate: false, currentVersion: '2.0.1', latestVersion: '2.0.1' }));
    check();
    expect(await screen.findByText(/已經是最新版本/)).toBeInTheDocument();

    mockTauriCommand('check_for_updates', () => ({ hasUpdate: false, currentVersion: '2.0.1', error: '連不上 GitHub' }));
    check();
    expect(await screen.findByText(/連不上 GitHub/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/已經是最新版本/)).not.toBeInTheDocument());
  });
});
