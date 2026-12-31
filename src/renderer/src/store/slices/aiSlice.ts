import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { api } from '../../api';
import type { AIGenerationRequestData, AIProvider } from '../../api/models';
import { createLogger } from '../../utils/logger';

// 創建模組專用 logger
const log = createLogger('aiSlice');

interface AIState {
  // Legacy single provider state
  isOllamaConnected: boolean;
  isInitializing: boolean;
  error: string | null;
  generating: boolean;
  currentModel: string | null;
  availableModels: string[];
  
  // Multi-provider state
  providers: AIProvider[];
  currentProviderId: string | null;

  /** 正在等回應的那次連線。換了服務之後，前一次晚到的回答就不算數 */
  connectingRequest: string | null;
  /** 目前的服務為什麼連不上 */
  connectionError: string | null;
}

const initialState: AIState = {
  // Multi-provider support
  providers: [],
  currentProviderId: null,
  connectingRequest: null,
  connectionError: null,
  
  // Legacy Ollama support (for backward compatibility)
  isOllamaConnected: false,
  isInitializing: false,
  
  // Model management
  availableModels: [],
  currentModel: null,
  
  // Generation state
  generating: false,
  error: null,
};

// 異步 thunks
export const checkOllamaService = createAsyncThunk(
  'ai/checkOllamaService',
  async (_, { rejectWithValue }) => {
    try {
      log.debug('Redux: 檢查 Ollama 服務...');
      log.debug('Redux: API 對象:', api);
      log.debug('Redux: AI API:', api.ai);
      
      const isConnected = await api.ai.checkOllamaService();
      log.debug('Redux: Ollama 服務結果:', isConnected);
      return isConnected;
    } catch (error) {
      log.error('Redux: 檢查 Ollama 服務失敗:', error);
      log.error('Redux: 錯誤詳情:', {
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined
      });
      return rejectWithValue(false);
    }
  }
);

export const fetchAIProviders = createAsyncThunk('ai/fetchAIProviders', async () => {
  const { success, providers, error } = await api.aiProviders.getAll();
  if (!success || !providers) throw new Error(error || '讀不到 AI 服務');
  return providers;
});

export const setActiveProvider = createAsyncThunk(
  'ai/setActiveProvider',
  async (providerId: string, { dispatch: _dispatch, getState: _getState }) => {
    try {
      log.debug('Redux: 設定活躍提供者:', providerId);
      
      // 🔥 修復：使用動態模型獲取而非測試連接
      const modelsResult = await api.aiProviders.getAvailableModels(providerId);
      
      if (modelsResult.success) {
        // 獲取該提供者的完整可用模型列表
        const models = modelsResult.models || [];
        return {
          providerId,
          models: models.map((model: unknown) => {
            const modelObj = model as Record<string, unknown>;
            const modelId = modelObj.id || modelObj.name || String(model);
            return typeof modelId === 'string' ? modelId : String(modelId);
          }),
          isConnected: true,
        };
      } else {
        throw new Error(modelsResult.error || '無法獲取模型列表');
      }
    } catch (error) {
      log.error('Redux: 設定活躍提供者失敗:', error);
      return {
        providerId,
        models: [],
        isConnected: false,
        error: error instanceof Error ? error.message : '獲取模型失敗',
      };
    }
  }
);

type WithAI = { ai: AIState };
const DEFAULT_PROVIDER_KEY = 'ai_default_provider';

/** 換到這個服務，用設定它時填的模型 */
export const switchToProvider = createAsyncThunk(
  'ai/switchToProvider',
  async ({ id, model }: Pick<AIProvider, 'id' | 'model'>, { dispatch }) => {
    const connected = dispatch(setActiveProvider(id));
    dispatch(setCurrentModel(model));
    await connected;
  }
);

/** 之後每次開啟程式都先用這個服務 */
export const setDefaultProvider = createAsyncThunk(
  'ai/setDefaultProvider',
  async (provider: Pick<AIProvider, 'id' | 'model'>, { dispatch }) => {
    localStorage.setItem(DEFAULT_PROVIDER_KEY, provider.id);
    await dispatch(switchToProvider(provider));
  }
);

/**
 * 重新讀取服務清單。使用中的服務還能用就不動它；沒有了或停用了，才改用預設的，再不然第一個啟用的。
 * 換了服務就回傳新的那個，畫面才能告訴使用者稿子接下來會送給誰。連線可能要等授權，不在這裡等。
 */
export const connectAI = createAsyncThunk('ai/connect', async (_: void, { dispatch, getState }) => {
  const usable = (await dispatch(fetchAIProviders()).unwrap()).filter(provider => provider.is_enabled);
  const find = (id: string | null) => usable.find(provider => provider.id === id);
  if (find((getState() as WithAI).ai.currentProviderId)) return null;

  const next = find(localStorage.getItem(DEFAULT_PROVIDER_KEY)) ?? usable[0];
  if (!next) {
    dispatch(leaveProvider());
    return null;
  }
  dispatch(setActiveProvider(next.id));
  return next;
});

export const generateTextWithProvider = createAsyncThunk(
  'ai/generateTextWithProvider',
  async (request: AIGenerationRequestData) => {
    const result = await api.aiProviders.generateText(request);
    if (!result.success || !result.generated_text) {
      throw new Error(result.error || 'AI 沒有回傳內容');
    }
    return result.generated_text;
  }
);

/** 沒開 Ollama 只影響沒有選服務的人，不能把其他服務的模型清掉 */
function forgetModelsWithoutProvider(state: AIState) {
  if (state.currentProviderId) return;
  state.availableModels = [];
  state.currentModel = null;
}

/** 換到另一個服務。本來就在用的話，已經讀到的模型不必丟掉 */
function switchProvider(state: AIState, providerId: string | null) {
  if (state.currentProviderId === providerId) return;
  state.currentProviderId = providerId;
  state.currentModel = null;
  state.availableModels = [];
  state.connectingRequest = null;
  state.connectionError = null;
}

const aiSlice = createSlice({
  name: 'ai',
  initialState,
  reducers: {
    // Legacy single model reducers
    setCurrentModel: (state, action: PayloadAction<string | null>) => {
      state.currentModel = action.payload;
    },
    
    // Multi-provider reducers
    setCurrentProvider: (state, action: PayloadAction<string>) => {
      switchProvider(state, action.payload);
    },

    /** 其他畫面自己問過模型清單，結果也算數 */
    providerAnswered: (state, action: PayloadAction<{ providerId: string; models?: string[]; error?: string }>) => {
      const { providerId, models = [], error = null } = action.payload;
      if (providerId !== state.currentProviderId) return;
      state.availableModels = models;
      state.connectionError = error;
    },

    /** 沒有服務可以用了 */
    leaveProvider: (state) => {
      switchProvider(state, null);
    },
  },
  extraReducers: (builder) => {
    builder
      // checkOllamaService
      .addCase(checkOllamaService.fulfilled, (state, action) => {
        state.isOllamaConnected = action.payload;
        if (!action.payload) forgetModelsWithoutProvider(state);
      })
      .addCase(checkOllamaService.rejected, (state) => {
        state.isOllamaConnected = false;
        forgetModelsWithoutProvider(state);
      })

      // Multi-provider reducers
      // fetchAIProviders
      .addCase(fetchAIProviders.fulfilled, (state, action) => {
        state.providers = action.payload;
        if (!state.currentProviderId) state.connectionError = null;
      })
      .addCase(fetchAIProviders.rejected, (state, action) => {
        // 正在用的服務不受影響，它連得上連不上另外記
        if (!state.currentProviderId) state.connectionError = `讀不到 AI 服務清單：${action.error.message}`;
      })

      // setActiveProvider
      .addCase(setActiveProvider.pending, (state, action) => {
        switchProvider(state, action.meta.arg);
        state.connectingRequest = action.meta.requestId;
        state.connectionError = null;
      })
      .addCase(setActiveProvider.fulfilled, (state, action) => {
        if (state.connectingRequest !== action.meta.requestId) return;
        state.connectingRequest = null;
        const { providerId, models, isConnected } = action.payload;
        state.currentProviderId = providerId;
        
        if (isConnected && Array.isArray(models)) {
          const modelList = models as string[]; // 明確類型轉換
          state.availableModels = modelList;
          // 🔧 修復：不自動選擇模型，讓用戶手動選擇
          if (modelList.length > 0) {
            // 如果當前模型在新的模型列表中，保持不變
            if (state.currentModel && modelList.includes(state.currentModel)) {
              // 用戶選擇的模型仍然可用，保持不變
              log.debug('Redux: 保持用戶選擇的模型:', state.currentModel);
            } else {
              // 🎯 關鍵修復：不自動選擇第一個模型，設為null讓用戶手動選擇
              log.debug('Redux: 清空模型選擇，讓用戶手動選擇');
              state.currentModel = null;
            }
          }
          state.error = null;
        } else {
          state.availableModels = [];
          state.connectionError = action.payload.error ?? null;
        }
      })
      // generateTextWithProvider
      .addCase(generateTextWithProvider.pending, (state) => {
        state.generating = true;
        state.error = null;
      })
      .addCase(generateTextWithProvider.fulfilled, (state) => {
        state.generating = false;
      })
      .addCase(generateTextWithProvider.rejected, (state, action) => {
        state.generating = false;
        state.error = action.error.message || 'AI 生成失敗';
      });
  },
});

export const {
  setCurrentModel,
  setCurrentProvider,
  leaveProvider,
  providerAnswered,
} = aiSlice.actions;

/** 使用中的 AI 服務 */
export const selectProvider = ({ ai }: WithAI) =>
  ai.providers.find(provider => provider.id === ai.currentProviderId);

/** 使用中的模型。沒有另外選的時候，用設定這個服務時填的那個 */
export const selectModel = (state: WithAI) => state.ai.currentModel || selectProvider(state)?.model || '';

/** 目前選的 AI 服務連得上，而且拿得到模型 */
export const selectAIReady = ({ ai }: WithAI) =>
  Boolean(ai.currentProviderId) && ai.availableModels.length > 0;

export default aiSlice.reducer;