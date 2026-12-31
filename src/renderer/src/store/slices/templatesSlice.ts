import { createSlice, createAsyncThunk, PayloadAction, createSelector, isPending, isRejected } from '@reduxjs/toolkit';
import { defaultTemplates } from '../../data/defaultTemplates';
import { NovelTemplate, TemplateFilters, TemplateSortOptions, TemplateState } from '../../types/template';
import { templateService } from '../../services/templateService';

// 內建模板不用讀資料庫就有，讀不到之前存的時候照樣能用
const initialState: TemplateState = {
  templates: defaultTemplates,
  loading: false,
  error: null,
  filters: {},
  sortOptions: {
    field: 'name',
    direction: 'asc'
  }
};

export const fetchAllTemplates = createAsyncThunk('templates/fetchAll', () => templateService.getAllTemplates());

export const createCustomTemplate = createAsyncThunk(
  'templates/createCustom',
  (template: NovelTemplate) => templateService.createCustomTemplate(template)
);

export const setTemplateActive = createAsyncThunk(
  'templates/setActive',
  ({ id, isActive }: { id: string; isActive: boolean }) => templateService.setActive(id, isActive)
);

export const deleteTemplate = createAsyncThunk('templates/delete', async (id: string) => {
  await templateService.deleteTemplate(id);
  return id;
});

export const cloneTemplate = createAsyncThunk(
  'templates/clone',
  ({ id, newName }: { id: string; newName: string }) => templateService.cloneTemplate(id, newName)
);

// 輔助函數：過濾和排序模板
const filterAndSortTemplates = (
  templates: NovelTemplate[], 
  filters: TemplateFilters, 
  sortOptions: TemplateSortOptions
): NovelTemplate[] => {
  let filtered = [...templates];

  // 應用過濾器
  if (filters.type) {
    filtered = filtered.filter(template => template.type === filters.type);
  }

  if (filters.search) {
    const searchTerm = filters.search.toLowerCase();
    filtered = filtered.filter(template =>
      template.name.toLowerCase().includes(searchTerm) ||
      template.description.toLowerCase().includes(searchTerm)
    );
  }

  if (filters.isCustom !== undefined) {
    filtered = filtered.filter(template => template.isCustom === filters.isCustom);
  }

  if (filters.isActive !== undefined) {
    filtered = filtered.filter(template => template.isActive === filters.isActive);
  }

  // 應用排序
  filtered.sort((a, b) => {
    let aValue: string | number;
    let bValue: string | number;

    switch (sortOptions.field) {
      case 'name':
        aValue = a.name.toLowerCase();
        bValue = b.name.toLowerCase();
        break;
      case 'type':
        aValue = a.type;
        bValue = b.type;
        break;
      case 'createdAt':
        aValue = a.createdAt;
        bValue = b.createdAt;
        break;
      case 'updatedAt':
        aValue = a.updatedAt;
        bValue = b.updatedAt;
        break;
      default:
        return 0;
    }

    if (aValue < bValue) {
      return sortOptions.direction === 'asc' ? -1 : 1;
    }
    if (aValue > bValue) {
      return sortOptions.direction === 'asc' ? 1 : -1;
    }
    return 0;
  });

  return filtered;
};

const changes = [fetchAllTemplates, createCustomTemplate, setTemplateActive, deleteTemplate, cloneTemplate] as const;

const templatesSlice = createSlice({
  name: 'templates',
  initialState,
  reducers: {
    setFilters: (state, action: PayloadAction<TemplateFilters>) => {
      state.filters = action.payload;
    },
    setSortOptions: (state, action: PayloadAction<TemplateSortOptions>) => {
      state.sortOptions = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchAllTemplates.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchAllTemplates.fulfilled, (state, action) => {
        state.loading = false;
        state.templates = action.payload;
      })
      .addCase(fetchAllTemplates.rejected, (state) => {
        state.loading = false;
      })
      .addCase(createCustomTemplate.fulfilled, (state, action) => {
        state.templates.push(action.payload);
      })
      .addCase(cloneTemplate.fulfilled, (state, action) => {
        state.templates.push(action.payload);
      })
      .addCase(setTemplateActive.fulfilled, (state, action) => {
        state.templates = state.templates.map(template => (template.id === action.payload.id ? action.payload : template));
      })
      .addCase(deleteTemplate.fulfilled, (state, action) => {
        state.templates = state.templates.filter(template => template.id !== action.payload);
      })
      .addMatcher(isPending(...changes), (state) => {
        state.error = null;
      })
      .addMatcher(isRejected(...changes), (state, action) => {
        state.error = action.error.message ?? '不明原因';
      });
  },
});

export const {
  setFilters,
  setSortOptions,
} = templatesSlice.actions;

export default templatesSlice.reducer;
export const selectTemplateLoading = (state: { templates: TemplateState }) => state.templates.loading;
export const selectTemplateError = (state: { templates: TemplateState }) => state.templates.error;

// 使用 createSelector 進行 memoization 優化
export const selectFilteredAndSortedTemplates = createSelector(
  [(state: { templates: TemplateState }) => state.templates.templates,
   (state: { templates: TemplateState }) => state.templates.filters,
   (state: { templates: TemplateState }) => state.templates.sortOptions],
  (templates, filters, sortOptions) => {
    return filterAndSortTemplates(templates, filters, sortOptions);
  }
);