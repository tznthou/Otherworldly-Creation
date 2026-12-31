import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import AISettingsModal from '../../../renderer/src/components/Modals/AISettingsModal';
import { NotificationContainer } from '../../../renderer/src/components/UI/NotificationSystem';

describe('AI 設定的金鑰', () => {
  const provider = {
    id: 'p1',
    name: '我的 OpenAI',
    provider_type: 'openai',
    has_api_key: true,
    key_needs_move: false,
    endpoint: undefined as string | undefined,
    model: 'gpt-x',
    is_enabled: true,
    created_at: '2025-08-15T15:20:00Z',
    updated_at: '2025-08-15T15:20:00Z',
  };

  const open = async (overrides: Partial<typeof provider> = {}) => {
    mockTauriCommand('get_ai_providers', () => ({ success: true, providers: [{ ...provider, ...overrides }] }));
    mockTauriCommand('get_supported_ai_provider_types', () => ['ollama', 'openai']);
    renderWithProviders(<><AISettingsModal /><NotificationContainer /></>);
    await screen.findByText('我的 OpenAI');
  };

  it('搜尋模型時用已存的金鑰，不建立暫時的服務', async () => {
    let request: unknown;
    const create = jest.fn();
    mockTauriCommand('create_ai_provider', create);
    mockTauriCommand('search_ai_models', args => {
      request = args?.request;
      return { success: true, models: [{ id: 'gpt-y', name: 'gpt-y' }] };
    });
    await open();
    fireEvent.click(screen.getByText('編輯'));
    expect(screen.getByPlaceholderText(/留空保持原有金鑰/)).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: /搜尋模型/ }));

    await screen.findByText(/找到 1 個可用模型/);
    expect(request).toMatchObject({ provider_id: 'p1', provider_type: 'openai' });
    expect(create).not.toHaveBeenCalled();
  });

  it('沒改金鑰就不送出金鑰欄位，後端拒絕時說出原因', async () => {
    let request: Record<string, unknown> = {};
    mockTauriCommand('update_ai_provider', args => {
      request = args?.request as Record<string, unknown>;
      throw '換了服務位址，請重新輸入金鑰';
    });
    await open();
    fireEvent.click(screen.getByText('編輯'));
    fireEvent.click(screen.getByText('更新'));

    await screen.findByText(/換了服務位址，請重新輸入金鑰/);
    expect(request.id).toBe('p1');
    expect(request).not.toHaveProperty('api_key');
  });

  it('連到自訂位址的服務看得到連去哪裡，清空就是改回官方位址', async () => {
    let request: unknown;
    mockTauriCommand('update_ai_provider', args => {
      request = args?.request;
      return { success: true };
    });
    // 剛還原完，這台電腦沒有給那個位址的金鑰
    await open({ endpoint: 'https://somewhere.example/v1', has_api_key: false });
    fireEvent.click(screen.getByText('編輯'));
    fireEvent.change(screen.getByDisplayValue('https://somewhere.example/v1'), { target: { value: '' } });
    expect(screen.getByPlaceholderText('留空就用官方位址')).toHaveValue('');
    fireEvent.click(screen.getByText('更新'));

    await waitFor(() => expect(request).toMatchObject({ id: 'p1', endpoint: '' }));
  });

  it('新增時改選別種服務，前一種填的位址、金鑰、模型都不會留著', async () => {
    const requests: Record<string, unknown>[] = [];
    mockTauriCommand('search_ai_models', args => {
      requests.push(args?.request as Record<string, unknown>);
      return { success: true, models: [] };
    });
    const pick = (type: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value: type } });
    const type = (placeholder: string, value: string) =>
      fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
    await open();
    fireEvent.click(screen.getByText('+ 新增提供者'));
    type('http://127.0.0.1:11434', 'http://192.168.1.5:11434');
    type('例如: llama3.2', 'llama3');
    pick('openai');
    type('輸入您的 API 金鑰', 'fake-key');
    fireEvent.click(screen.getByRole('button', { name: /搜尋模型/ }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({ provider_type: 'openai', api_key: 'fake-key', endpoint: undefined, provider_id: undefined });
    expect(screen.getByPlaceholderText('例如: gpt-4')).toHaveValue('');

    pick('ollama');
    pick('openai');
    expect(screen.getByPlaceholderText('輸入您的 API 金鑰')).toHaveValue('');
  });

  it('搜尋到的模型只給那個服務的那個位址用，換了就回到自己填', async () => {
    mockTauriCommand('search_ai_models', () => ({ success: true, models: [{ id: 'gpt-y', name: 'gpt-y' }] }));
    const pick = (type: string) => fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: type } });
    const search = async () => {
      fireEvent.click(screen.getByRole('button', { name: /搜尋模型/ }));
      await screen.findByText(/找到 1 個可用模型/);
    };
    mockTauriCommand('get_supported_ai_provider_types', () => ['ollama', 'openai']);
    mockTauriCommand('get_ai_providers', () => ({
      success: true,
      providers: [
        { ...provider, id: 'work', name: '公司的帳號' },
        { ...provider, id: 'home', name: '自己的帳號', model: 'gpt-home' },
      ],
    }));
    renderWithProviders(<AISettingsModal />);
    await screen.findByText('自己的帳號');
    const [work, home] = screen.getAllByText('編輯');
    fireEvent.click(work);
    await search();
    fireEvent.click(screen.getByText('取消'));
    fireEvent.click(home);
    expect(screen.getByPlaceholderText('例如: gpt-4')).toHaveValue('gpt-home');
    fireEvent.click(screen.getByText('取消'));

    fireEvent.click(screen.getByText('+ 新增提供者'));
    fireEvent.change(screen.getByPlaceholderText('http://127.0.0.1:11434'), { target: { value: 'http://192.168.1.5:11434' } });
    await search();
    pick('openai');
    pick('ollama');
    expect(screen.getByPlaceholderText('例如: llama3.2')).toHaveValue('');
  });

  it('用官方位址的服務不問位址', async () => {
    await open();
    fireEvent.click(screen.getByText('編輯'));
    expect(screen.getByPlaceholderText(/留空保持原有金鑰/)).toBeInTheDocument();
    expect(screen.queryByText('服務端點')).not.toBeInTheDocument();
  });

  it('缺金鑰或沒搬成功的服務要看得出來', async () => {
    await open({ has_api_key: false });
    expect(screen.getByText(/還沒有金鑰/)).toBeInTheDocument();
  });

  it('金鑰還留在資料庫裡時提醒使用者', async () => {
    await open({ key_needs_move: true });
    await waitFor(() => expect(screen.getByText(/沒能搬進系統鑰匙圈/)).toBeInTheDocument());
    expect(screen.queryByText(/還沒有金鑰/)).not.toBeInTheDocument();
  });
});

describe('把服務設為當前', () => {
  it('會讀回模型清單，狀態不會變成未連接', async () => {
    const providers = [{
      id: 'p1', name: '我的 OpenAI', provider_type: 'openai', has_api_key: true, key_needs_move: false,
      model: 'gpt-x', is_enabled: true, created_at: '', updated_at: '',
    }];
    mockTauriCommand('get_ai_providers', () => ({ success: true, providers }));
    mockTauriCommand('get_supported_ai_provider_types', () => ['openai']);
    mockTauriCommand('get_available_models', () => ({
      success: true, provider_type: 'openai', models: [{ id: 'gpt-x' }, { id: 'gpt-y' }],
    }));
    const { store } = renderWithProviders(<AISettingsModal />);
    fireEvent.click(await screen.findByText('設為當前'));

    await waitFor(() => expect(store.getState().ai).toMatchObject({
      currentProviderId: 'p1', currentModel: 'gpt-x', availableModels: ['gpt-x', 'gpt-y'],
    }));
  });
});
