import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { api } from '../../api';
import type { Character } from '../../api/models';

const initialState = {
  characters: [] as Character[],
  loading: false,
  error: null as string | null,
};

export const fetchCharactersByProjectId = createAsyncThunk(
  'characters/fetchCharactersByProjectId',
  (projectId: string) => api.characters.getByProjectId(projectId)
);

const charactersSlice = createSlice({
  name: 'characters',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchCharactersByProjectId.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchCharactersByProjectId.fulfilled, (state, action) => {
        state.loading = false;
        state.characters = action.payload;
      })
      .addCase(fetchCharactersByProjectId.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || '讀不到角色';
      });
  },
});

export default charactersSlice.reducer;
