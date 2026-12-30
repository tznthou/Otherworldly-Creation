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
  defaultProviderId: string | null; // 新增：預設提供者ID
  defaultModel: string | null;      // 新增：預設模型
  autoUseDefault: boolean;          // 新增：是否自動使用預設提供者

  /** 正在等回應的那次連線。換了服務之後，前一次晚到的回答就不算數 */
  connectingRequest: string | null;
  /** 目前的服務為什麼連不上 */
  connectionError: string | null;
}

const initialState: AIState = {
  // Multi-provider support
  providers: [],
  currentProviderId: null,
  defaultProviderId: null,    // 預設提供者
  defaultModel: null,          // 預設模型
  autoUseDefault: true,        // 自動使用預設提供者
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

// 🛡️ 防止重複調用的全局變量
let lastFetchTime = 0;
let isCurrentlyFetching = false;
const FETCH_COOLDOWN = 2000; // 2秒冷卻時間

// Multi-provider async thunks
export const fetchAIProviders = createAsyncThunk(
  'ai/fetchAIProviders',
  async (_, { rejectWithValue }) => {
    try {
      const now = Date.now();

      // 🛡️ 防重複調用：檢查是否在冷卻期內或正在執行
      if (isCurrentlyFetching) {
        log.debug('🛡️ fetchAIProviders 已在執行中，跳過重複調用');
        return rejectWithValue('Already fetching');
      }

      if (now - lastFetchTime < FETCH_COOLDOWN) {
        log.debug('🛡️ fetchAIProviders 在冷卻期內，跳過調用');
        return rejectWithValue('Too frequent calls');
      }

      // 🔒 設置正在執行標誌
      isCurrentlyFetching = true;
      lastFetchTime = now;

      log.debug('✅ fetchAIProviders 正常執行');
      const response = await api.aiProviders.getAll();
      log.debug('Redux: AI 提供者列表結果:', response);

      if (response.success && response.providers) {
        // 🔓 成功後重置標誌
        isCurrentlyFetching = false;
        return response.providers;
      } else {
        // 🔓 失敗後重置標誌
        isCurrentlyFetching = false;
        throw new Error(response.error || '獲取提供者失敗');
      }
    } catch (error) {
      // 🔓 異常後重置標誌
      isCurrentlyFetching = false;
      log.error('Redux: 獲取 AI 提供者失敗:', error);
      return rejectWithValue([]);
    }
  }
);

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
function switchProvider(state: AIState, providerId: string) {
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
    
    // 預設提供者管理
    setDefaultProvider: (state, action: PayloadAction<string>) => {
      state.defaultProviderId = action.payload;
      
      // 保存到 localStorage
      try {
        localStorage.setItem('ai_default_provider', action.payload);
      } catch (error) {
        log.error('Failed to save default provider to localStorage:', error);
      }
      
      // 如果開啟自動使用預設，立即切換
      if (state.autoUseDefault) switchProvider(state, action.payload);
    },

    
    setDefaultModel: (state, action: PayloadAction<string>) => {
      state.defaultModel = action.payload;
      
      // 保存到 localStorage
      try {
        localStorage.setItem('ai_default_model', action.payload);
      } catch (error) {
        log.error('Failed to save default model to localStorage:', error);
      }
      
      // 如果開啟自動使用預設，立即切換
      if (state.autoUseDefault) {
        state.currentModel = action.payload;
      }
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
        
        // 僅在初始化時設定預設提供者，避免覆蓋用戶設定
        if (!state.defaultProviderId && action.payload.length > 0) {
          const enabledProvider = action.payload.find(p => p.is_enabled);
          if (enabledProvider && !localStorage.getItem('ai_default_provider')) {
            // 只有在沒有 localStorage 設定時才自動設定
            state.defaultProviderId = enabledProvider.id;
            if (state.autoUseDefault) {
              state.currentProviderId = enabledProvider.id;
            }
          }
        }
        
        // 確保當前提供者有效
        if (!state.currentProviderId && state.defaultProviderId) {
          state.currentProviderId = state.defaultProviderId;
        }
      })
      .addCase(fetchAIProviders.rejected, (state, action) => {
        state.error = action.error.message || '獲取 AI 提供者失敗';
        state.providers = [];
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
          state.currentModel = null;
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
  setDefaultProvider,
  setDefaultModel,
  providerAnswered,
} = aiSlice.actions;

/** 目前選的 AI 服務連得上，而且拿得到模型 */
export const selectAIReady = ({ ai }: { ai: AIState }) =>
  Boolean(ai.currentProviderId) && ai.availableModels.length > 0;

export default aiSlice.reducer;