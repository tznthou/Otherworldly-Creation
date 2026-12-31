import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { Descendant } from 'slate';
import { api } from '../../api';
import { Chapter } from '../../api/models';
import { inOrder } from '../../utils/chapterOrder';
import { deleteProject } from './projectsSlice';

/** 打了但還沒寫進資料庫的稿子。edit 用來分辨「寫完的是不是最新那一版」 */
export type UnsavedChapters = Record<string, { projectId: string; content: Descendant[]; edit: number }>;

interface ChaptersState {
  chapters: Chapter[];
  currentChapter: Chapter | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  saveError: string | null;
  lastSaved: string | null;
  unsaved: UnsavedChapters;
  edits: number;
}

const initialState: ChaptersState = {
  chapters: [],
  currentChapter: null,
  loading: false,
  saving: false,
  error: null,
  saveError: null,
  lastSaved: null,
  unsaved: {},
  edits: 0,
};

// 重新導出 Chapter 類型供其他組件使用
export type { Chapter } from '../../api/models';
export const fetchChaptersByProjectId = createAsyncThunk(
  'chapters/fetchByProjectId',
  (projectId: string) => api.chapters.getByProjectId(projectId)
);

export const createChapter = createAsyncThunk(
  'chapters/create',
  async (chapterData: {
    projectId: string;
    title: string;
    content?: Descendant[];
  }) => {
    const chapterId = await api.chapters.create({
      ...chapterData,
      content: chapterData.content || [{ type: 'paragraph', children: [{ text: '' }] }],
    });
    const chapter = await api.chapters.getById(chapterId);
    return chapter;
  }
);

/** 改名稱、狀態、筆記。不送稿子和順序：呼叫端手上的可能是舊的 */
export const updateChapter = createAsyncThunk(
  'chapters/update',
  async (chapter: Chapter) => {
    const { id, title, metadata } = chapter;
    await api.chapters.update({ id, title, metadata });
    return chapter;
  }
);

/** ids 要包含整本書的章節 */
export const reorderChapters = createAsyncThunk(
  'chapters/reorder',
  ({ projectId, ids }: { projectId: string; ids: string[] }) => api.chapters.reorder(projectId, ids)
);

/** 只由 store/chapterSaving.ts 呼叫，它負責排隊與重試 */
export const saveChapterContent = createAsyncThunk(
  'chapters/saveContent',
  ({ id, content }: { id: string; content: Descendant[]; edit: number }) => api.chapters.update({ id, content })
);

export const deleteChapter = createAsyncThunk(
  'chapters/delete',
  async (chapterId: string) => {
    await api.chapters.delete(chapterId);
    return chapterId;
  }
);

const withLatestContent = (chapter: Chapter, unsaved: UnsavedChapters): Chapter => {
  const content = unsaved[chapter.id]?.content ?? chapter.content;
  return { ...chapter, content, wordCount: calculateWordCount(content) };
};

const forgetUnsaved = (state: ChaptersState, id: string) => {
  delete state.unsaved[id];
  if (Object.keys(state.unsaved).length === 0) state.saveError = null;
};

const chaptersSlice = createSlice({
  name: 'chapters',
  initialState,
  reducers: {
    setCurrentChapter: (state, action: PayloadAction<Chapter | null>) => {
      state.currentChapter = action.payload && withLatestContent(action.payload, state.unsaved);
    },
    updateCurrentChapterContent: (state, action: PayloadAction<Descendant[]>) => {
      const current = state.currentChapter;
      if (!current) return;
      const content = action.payload;
      const wordCount = calculateWordCount(content);
      Object.assign(current, { content, wordCount });
      const listed = state.chapters.find(c => c.id === current.id);
      if (listed) Object.assign(listed, { content, wordCount });
      state.edits += 1;
      state.unsaved[current.id] = { projectId: current.projectId, content, edit: state.edits };
    },
  },
  extraReducers: (builder) => {
    builder
      // fetchChaptersByProjectId
      .addCase(fetchChaptersByProjectId.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchChaptersByProjectId.fulfilled, (state, action) => {
        state.loading = false;
        state.chapters = action.payload.map(chapter => withLatestContent(chapter, state.unsaved));
        // 上一本書的章節不能留在這一本的編輯器裡
        state.currentChapter = state.chapters.find(c => c.id === state.currentChapter?.id) ?? null;
      })
      .addCase(fetchChaptersByProjectId.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || '獲取章節列表失敗';
      })
      
      // createChapter
      .addCase(createChapter.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(createChapter.fulfilled, (state, action) => {
        state.loading = false;
        // 🔥 修復：新建章節時也要重新計算字數
        const newChapter = {
          ...action.payload,
          wordCount: calculateWordCount(action.payload.content)
        };
        state.chapters.push(newChapter);
        // 自動選擇新創建的章節
        state.currentChapter = newChapter;
      })
      .addCase(createChapter.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || '創建章節失敗';
      })
      
      // updateChapter
      .addCase(updateChapter.fulfilled, (state, { payload }) => {
        for (const chapter of [state.chapters.find(c => c.id === payload.id), state.currentChapter]) {
          if (chapter?.id === payload.id) {
            const { content, wordCount, order } = chapter;
            Object.assign(chapter, payload, { content, wordCount, order });
          }
        }
      })

      // reorderChapters
      .addCase(reorderChapters.fulfilled, (state, { meta }) => {
        for (const chapter of [...state.chapters, state.currentChapter]) {
          const index = chapter ? meta.arg.ids.indexOf(chapter.id) : -1;
          if (chapter && index >= 0) chapter.order = index + 1;
        }
      })

      // saveChapterContent
      .addCase(saveChapterContent.pending, (state) => {
        state.saving = true;
      })
      .addCase(saveChapterContent.fulfilled, (state, { meta }) => {
        const { id, edit } = meta.arg;
        state.saving = false;
        state.lastSaved = new Date().toISOString();
        if (state.unsaved[id]?.edit === edit) forgetUnsaved(state, id);
      })
      .addCase(saveChapterContent.rejected, (state, { meta, error }) => {
        state.saving = false;
        if (state.unsaved[meta.arg.id]) state.saveError = error.message || '儲存章節失敗';
      })
      
      // deleteChapter
      .addCase(deleteChapter.fulfilled, (state, action) => {
        state.chapters = state.chapters.filter(c => c.id !== action.payload);
        forgetUnsaved(state, action.payload);
        if (state.currentChapter?.id === action.payload) {
          state.currentChapter = null;
        }
      })

      // 整本刪掉後，那本還沒存的稿子也不用再存
      .addCase(deleteProject.fulfilled, (state, action) => {
        for (const [id, { projectId }] of Object.entries(state.unsaved)) {
          if (projectId === action.payload) forgetUnsaved(state, id);
        }
      });
  },
});

// 輔助函數：計算字數
const calculateWordCount = (content: Descendant[]): number => {
  const getText = (nodes: Descendant[]): string => {
    return nodes
      .map(node => {
        if ('text' in node) {
          return node.text;
        } else if ('children' in node) {
          return getText(node.children);
        }
        return '';
      })
      .join('');
  };

  const text = getText(content);
  // 中文字符計算
  const chineseChars = text.match(/[\u4e00-\u9fff]/g) || [];
  // 英文單詞計算
  const englishWords = text.match(/[a-zA-Z]+/g) || [];
  
  return chineseChars.length + englishWords.length;
};

export const {
  setCurrentChapter,
  updateCurrentChapterContent,
} = chaptersSlice.actions;

/** 使用中的這一章是第幾章。照現在的順序算，刪掉或搬動別章之後也對得上 */
export const selectCurrentPosition = ({ chapters: { chapters, currentChapter } }: { chapters: ChaptersState }): number =>
  inOrder(chapters).findIndex(chapter => chapter.id === currentChapter?.id) + 1;

export default chaptersSlice.reducer;