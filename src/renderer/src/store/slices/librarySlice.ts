import { createAction, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { RestoreResult } from '../../api/models';

/** 從備份還原，由 chapterSaving 執行：它要先停下存稿 */
export const restoreLibrary = createAction<string>('library/restore');

interface LibraryState {
  isRestoring: boolean;
  /** 換好了，畫面上卻還是還原前的內容。唯一的出口是重新載入 */
  restored: RestoreResult | null;
}

const initialState: LibraryState = { isRestoring: false, restored: null };

const librarySlice = createSlice({
  name: 'library',
  initialState,
  reducers: {
    restoreFinished: (state, action: PayloadAction<RestoreResult>) => {
      state.isRestoring = false;
      state.restored = action.payload;
    },
    restoreFailed: state => { state.isRestoring = false; },
  },
  extraReducers: builder => {
    builder.addCase(restoreLibrary, state => { state.isRestoring = state.restored === null; });
  },
});

export const { restoreFinished, restoreFailed } = librarySlice.actions;
export default librarySlice.reducer;
