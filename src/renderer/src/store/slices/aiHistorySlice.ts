import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { api } from '../../api';
import { AIGenerationHistory } from '../../api/models';

// AI 歷史記錄狀態
export interface AIHistoryState {
  histories: AIGenerationHistory[];
  isLoading: boolean;
  error: string | null;
}

// 初始狀態
const initialState: AIHistoryState = {
  histories: [],
  isLoading: false,
  error: null,
};

// 異步 thunks
export const queryAIHistory = createAsyncThunk(
  'aiHistory/query',
  async (params: {
    projectId?: string;
    chapterId?: string;
    selectedOnly?: boolean;
    limit?: number;
    offset?: number;
  }) => {
    const results = await api.aiHistory.query(params);
    return results;
  }
);

export const markHistorySelected = createAsyncThunk(
  'aiHistory/markSelected',
  async ({ historyId, projectId, selected }: { historyId: string; projectId: string; selected: boolean }) => {
    await api.aiHistory.markSelected(historyId, projectId, selected);
    return { historyId, projectId, selected };
  }
);

export const deleteAIHistory = createAsyncThunk(
  'aiHistory/delete',
  async (historyId: string) => {
    await api.aiHistory.delete(historyId);
    return historyId;
  }
);

export const cleanupAIHistory = createAsyncThunk(
  'aiHistory/cleanup',
  async ({ projectId, keepCount }: { projectId: string; keepCount: number }) => {
    const deletedCount = await api.aiHistory.cleanup(projectId, keepCount);
    return { projectId, deletedCount };
  }
);

// Slice
const aiHistorySlice = createSlice({
  name: 'aiHistory',
  initialState,
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    // 查詢歷史記錄
    builder
      .addCase(queryAIHistory.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(queryAIHistory.fulfilled, (state, action) => {
        state.isLoading = false;
        state.histories = action.payload;
      })
      .addCase(queryAIHistory.rejected, (state, action) => {
        state.isLoading = false;
        state.error = `讀不到生成歷史：${action.error.message}`;
      });

    // 標記選擇
    builder
      .addCase(markHistorySelected.pending, (state) => {
        state.error = null;
      })
      .addCase(markHistorySelected.fulfilled, (state, action) => {
        const { historyId, projectId, selected } = action.payload;
        state.histories.forEach((history) => {
          if (history.projectId === projectId) {
            history.selected = selected && history.id === historyId;
          }
        });
      })
      .addCase(markHistorySelected.rejected, (state, action) => {
        state.error = action.error.message || '標記歷史記錄失敗';
      });

    // 刪除歷史記錄
    builder
      .addCase(deleteAIHistory.pending, (state) => {
        state.error = null;
      })
      .addCase(deleteAIHistory.fulfilled, (state, action) => {
        const historyId = action.payload;
        state.histories = state.histories.filter((h) => h.id !== historyId);
      })
      .addCase(deleteAIHistory.rejected, (state, action) => {
        state.error = action.error.message || '刪除歷史記錄失敗';
      });

    // 清理歷史記錄
    builder
      .addCase(cleanupAIHistory.pending, (state) => {
        state.error = null;
      })
      .addCase(cleanupAIHistory.fulfilled, (state, _action) => {
        // 清理完成後，可能需要重新查詢
        state.error = null;
      })
      .addCase(cleanupAIHistory.rejected, (state, action) => {
        state.error = action.error.message || '清理歷史記錄失敗';
      });
  },
});

// 導出 actions 和 reducer
export const { clearError } = aiHistorySlice.actions;

export default aiHistorySlice.reducer;