import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import SimpleErrorBoundary from '../../../renderer/src/components/UI/SimpleErrorBoundary';

const Broken = () => { throw new Error('讀不到章節'); };

describe('畫面壞掉時', () => {
  beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { jest.restoreAllMocks(); });

  const open = () => renderWithProviders(<SimpleErrorBoundary context="統計"><Broken /></SimpleErrorBoundary>);

  it('說清楚哪裡壞了，不宣稱已經送出報告', () => {
    open();
    expect(screen.getByRole('alert')).toHaveTextContent('統計');
    expect(screen.getByText('讀不到章節')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '回報錯誤' })).not.toBeInTheDocument();
    expect(screen.getByText(/不會自動送出任何資料/)).toBeInTheDocument();
  });

  it('回報是打開 GitHub，網址裡不帶錯誤內容', async () => {
    const opened: unknown[] = [];
    mockTauriCommand('open_external', args => { opened.push(args); });
    open();
    fireEvent.click(screen.getByRole('button', { name: '到 GitHub 回報' }));
    await waitFor(() => expect(opened).toHaveLength(1));
    expect(opened[0]).toMatchObject({ url: 'https://github.com/tznthou/Otherworldly-Creation/issues/new' });
  });
});
