import { mockTauriCommand } from '../setup';
import { createAppStore } from '../../../renderer/src/store/store';
import {
  checkOllamaService, selectAIReady, setActiveProvider, setCurrentModel,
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
});
