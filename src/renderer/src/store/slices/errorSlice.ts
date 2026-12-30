import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { 
  AppError, 
  ErrorState, 
  ProgressState,
  ERROR_MESSAGES,
  ErrorSuggestion
} from '../../types/error';

// 初始狀態
const initialErrorState: ErrorState = {
  errors: [],
  activeErrors: [],
  dismissedErrors: [],
  globalErrorHandler: true
};

const initialProgressState: ProgressState = {
  indicators: [],
  activeIndicators: []
};

// 錯誤處理 slice
const errorSlice = createSlice({
  name: 'error',
  initialState: initialErrorState,
  reducers: {
    addError: (state, action: PayloadAction<Omit<AppError, 'id' | 'timestamp'>>) => {
      const error: AppError = {
        ...action.payload,
        id: `error-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
        timestamp: new Date(),
        suggestions: action.payload.suggestions || generateSuggestions(action.payload.code)
      };
      
      state.errors.push(error);
      state.activeErrors.push(error.id);
    },
  }
});

// 進度指示器 slice
const progressSlice = createSlice({
  name: 'progress',
  initialState: initialProgressState,
  reducers: {
    
    cancelProgress: (state, action: PayloadAction<string>) => {
      const id = action.payload;
      const indicator = state.indicators.find(i => i.id === id);
      
      if (indicator) {
        indicator.status = 'cancelled';
        indicator.endTime = new Date();
      }
      
      state.activeIndicators = state.activeIndicators.filter(activeId => activeId !== id);
    },
    
    removeProgress: (state, action: PayloadAction<string>) => {
      const id = action.payload;
      state.indicators = state.indicators.filter(i => i.id !== id);
      state.activeIndicators = state.activeIndicators.filter(activeId => activeId !== id);
    },
  }
});

// 輔助函數：根據錯誤代碼生成建議
function generateSuggestions(errorCode: string): ErrorSuggestion[] {
  const errorTemplate = ERROR_MESSAGES[errorCode];
  if (!errorTemplate) return [];
  
  return errorTemplate.suggestions.map((suggestion, index) => ({
    ...suggestion,
    id: `suggestion-${errorCode}-${index}`
  }));
}

// 導出 actions
export const {
  addError,
} = errorSlice.actions;

export const {
  cancelProgress,
  removeProgress,
} = progressSlice.actions;

// 導出 reducers
export const errorReducer = errorSlice.reducer;
export const progressReducer = progressSlice.reducer;
export const selectActiveProgress = (state: { progress: ProgressState }) =>
  state.progress.indicators.filter(indicator => state.progress.activeIndicators.includes(indicator.id));