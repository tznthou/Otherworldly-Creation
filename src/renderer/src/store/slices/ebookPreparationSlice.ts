import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import {
  EbookPreparationState,
  EbookPreparationConfig,
  EbookImagePosition,
  DEFAULT_EBOOK_PREPARATION_CONFIG
} from '../../types/ebookPreparation';

/**
 * 電子書排版預備 Redux Slice
 * 完全獨立於現有的 EPUB/PDF 相關 slice，不會影響現有功能
 */

const initialState: EbookPreparationState = {
  currentConfig: null,
  isProcessing: false,
  processingProgress: 0,
  processingStatus: '',
  lastResult: null,
  activeTab: 'organize',
  selectedImages: [],
  previewMode: false,
  previewDevice: 'tablet',
  error: null,
  warnings: []
};

const ebookPreparationSlice = createSlice({
  name: 'ebookPreparation',
  initialState,
  reducers: {
    // 配置管理
    initializeConfig: (state, action: PayloadAction<{
      projectId: string;
      bookTitle: string;
      bookAuthor: string;
    }>) => {
      const { projectId, bookTitle, bookAuthor } = action.payload;
      state.currentConfig = {
        projectId,
        bookTitle,
        bookAuthor,
        imageCategories: [],
        chapterConfigurations: [],
        ...DEFAULT_EBOOK_PREPARATION_CONFIG,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      } as EbookPreparationConfig;
    },

    /**
     * 以完整配置直接取代目前狀態（供 localStorage 還原使用）
     *
     * 不能改用 updateConfig：那是 patch 語意且帶 `if (state.currentConfig)` 守衛，
     * 冷啟動時 currentConfig 為 null，還原會靜默失效，接著被新建的空白配置覆寫。
     */
    hydrateConfig: (state, action: PayloadAction<EbookPreparationConfig>) => {
      state.currentConfig = action.payload;
    },

    resetConfig: (state) => {
      state.currentConfig = null;
      state.lastResult = null;
      state.error = null;
      state.warnings = [];
    },

    // 圖片分類管理
    addImageToCategory: (state, action: PayloadAction<{
      imageId: string;
      position: EbookImagePosition;
      chapterId?: string;
      order?: number;
    }>) => {
      if (!state.currentConfig) return;

      const { imageId, position, chapterId, order = 0 } = action.payload;

      // 全域位置（封面、封底、地圖等）目前沒有對應的儲存欄位。
      // 過去這裡會靜默略過卻照常更新 updatedAt，讓失敗看起來像成功，
      // 因此改為留下警告，日後擴充資料結構時能立刻發現。
      if (!chapterId) {
        const warning = `圖片 ${imageId} 的位置 ${position} 不屬於任何章節，目前尚未支援全域位置配置`;
        if (!state.warnings.includes(warning)) {
          state.warnings.push(warning);
        }
        return;
      }

      // 先清掉該圖片在所有章節的既有配置，否則跨章節搬移時舊章節會留下重複項
      state.currentConfig.chapterConfigurations.forEach(c => {
        c.images = c.images.filter(img => img.imageId !== imageId);
      });

      let chapterConfig = state.currentConfig.chapterConfigurations.find(c => c.chapterId === chapterId);
      if (!chapterConfig) {
        chapterConfig = {
          chapterId,
          chapterTitle: `章節 ${chapterId}`,
          chapterNumber: parseInt(chapterId.replace(/\D/g, '')) || 1,
          images: []
        };
        state.currentConfig.chapterConfigurations.push(chapterConfig);
      }

      // 添加到新位置
      chapterConfig.images.push({
        position,
        imageId,
        order
      });

      // 按順序排序
      chapterConfig.images.sort((a, b) => a.order - b.order);

      state.currentConfig.updatedAt = new Date().toISOString();
    },

    removeImageFromCategory: (state, action: PayloadAction<{
      imageId: string;
      chapterId?: string;
    }>) => {
      if (!state.currentConfig) return;

      const { imageId, chapterId } = action.payload;

      if (chapterId) {
        const chapterConfig = state.currentConfig.chapterConfigurations.find(c => c.chapterId === chapterId);
        if (chapterConfig) {
          chapterConfig.images = chapterConfig.images.filter(img => img.imageId !== imageId);
        }
      }

      state.currentConfig.updatedAt = new Date().toISOString();
    },

    // 章節配置管理
    addChapterConfiguration: (state, action: PayloadAction<{
      chapterId: string;
      chapterTitle: string;
      chapterNumber: number;
    }>) => {
      if (!state.currentConfig) return;

      const { chapterId, chapterTitle, chapterNumber } = action.payload;

      // 檢查是否已存在
      const existingIndex = state.currentConfig.chapterConfigurations.findIndex(c => c.chapterId === chapterId);
      if (existingIndex >= 0) {
        // 更新現有配置
        state.currentConfig.chapterConfigurations[existingIndex] = {
          ...state.currentConfig.chapterConfigurations[existingIndex],
          chapterTitle,
          chapterNumber
        };
      } else {
        // 添加新配置
        state.currentConfig.chapterConfigurations.push({
          chapterId,
          chapterTitle,
          chapterNumber,
          images: []
        });
      }

      state.currentConfig.updatedAt = new Date().toISOString();
    },

    // 錯誤和警告管理
    setError: (state, action: PayloadAction<string>) => {
      state.error = action.payload;
    },

    clearError: (state) => {
      state.error = null;
    },
  }
});

export const {
  // 配置管理
  initializeConfig,
  hydrateConfig,
  resetConfig,

  // 圖片分類管理
  addImageToCategory,
  removeImageFromCategory,

  // 章節配置管理
  addChapterConfiguration,

  // 錯誤和警告管理
  setError,
  clearError,
} = ebookPreparationSlice.actions;

export default ebookPreparationSlice.reducer;