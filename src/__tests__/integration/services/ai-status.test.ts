import { mockTauriCommand } from '../setup';
import { createAppStore } from '../../../renderer/src/store/store';
import {
  checkOllamaService, providerAnswered, selectAIReady, setActiveProvider, setCurrentModel,
} from '../../../renderer/src/store/slices/aiSlice';

describe('AI 可不可用', () => {
  it('看目前選的服務，和有沒有開 Ollama 無關', async () => {
    mockTauriCommand('get_available_models', () => ({ success: true, models: [{ id: 'gpt-x' }] }));
    mockTauriCommand('check_ollama_service', () => false);
    const store = createAppStore();
    expect(selectAIReady(store.getState())).toBe(false);

    await store.dispatch(setActiveProvider('svc'));
    store.dispatch(setCurrentModel('gpt-x'));
    await store.dispatch(checkOllamaService());
    expect(selectAIReady(store.getState())).toBe(true);
    expect(store.getState().ai.currentModel).toBe('gpt-x');

    mockTauriCommand('get_available_models', () => ({ success: false, error: '金鑰不正確' }));
    await store.dispatch(setActiveProvider('svc'));
    expect(selectAIReady(store.getState())).toBe(false);
  });

  it('別的服務有回應，不代表目前這個連上了', async () => {
    mockTauriCommand('get_available_models', () => ({ success: false, error: '金鑰不正確' }));
    const store = createAppStore();
    await store.dispatch(setActiveProvider('svc'));
    store.dispatch(providerAnswered({ providerId: 'other', models: ['gpt-x'] }));
    expect(selectAIReady(store.getState())).toBe(false);
    expect(store.getState().ai.connectionError).toBe('金鑰不正確');
  });
});
