import { createSlice, createAsyncThunk, nanoid, PayloadAction } from '@reduxjs/toolkit';
import { api } from '../../api';
import type { Character } from '../../api/models';
import type { IllustrationHistoryItem, ImageModel, ImageProvider } from '../../types/illustration';
import {
  buildImagePrompt,
  type ArtStyle,
  type ColorMode,
  type SceneType,
} from '../../utils/imagePrompt';
import { loadDrawingPreferences } from '../../utils/drawingPreferences';
import { addNotification } from './notificationSlice';

/** 服務一直要我們等的話，等幾次就放棄 */
const MAX_WAITS = 3;

export interface DrawingRequest {
  id: string;
  projectId: string;
  description: string;
  characterIds: string[];
  sceneType: SceneType;
  status: 'ready' | 'drawing' | 'waiting' | 'failed';
  /** 服務要求等候時，還剩幾秒 */
  secondsLeft?: number;
  error?: string;
}

export interface VisualCreationState {
  activeTab: 'create' | 'gallery';
  /** 目前這份草稿屬於哪一本書 */
  projectId: string | null;

  // 畫圖設定，整份清單共用
  provider: ImageProvider;
  models: Partial<Record<ImageProvider, string>>;
  artStyle: ArtStyle;
  colorMode: ColorMode;
  hasPollinationsKey: boolean;

  // 目前服務能用的模型
  modelList: ImageModel[];
  modelListStatus: 'loading' | 'ready' | 'failed';
  modelListError: string | null;

  selectedCharacters: string[];
  sceneType: SceneType;
  description: string;

  requests: DrawingRequest[];
  isDrawing: boolean;
  stopRequested: boolean;

  /** 畫好但還沒採用的圖，新的在前 */
  drafts: IllustrationHistoryItem[];
  isPreviewOpen: boolean;

  /** 圖庫裡勾選的圖 */
  selectedImageIds: string[];
}

const initialState = (): VisualCreationState => ({
  activeTab: 'create',
  projectId: null,
  ...loadDrawingPreferences(),
  artStyle: 'anime',
  colorMode: 'color',
  hasPollinationsKey: false,
  modelList: [],
  modelListStatus: 'loading',
  modelListError: null,
  selectedCharacters: [],
  sceneType: 'scene',
  description: '',
  requests: [],
  isDrawing: false,
  stopRequested: false,
  drafts: [],
  isPreviewOpen: false,
  selectedImageIds: [],
});

interface StateWithDrawing {
  visualCreation: VisualCreationState;
  characters: { characters: Character[] };
}

const reasonOf = (error: unknown): string => error instanceof Error ? error.message : String(error);

/** 沒有金鑰的 Pollinations 由服務決定模型，其他服務一定要先選 */
export const needsModel = (state: VisualCreationState): boolean =>
  state.provider !== 'pollinations' || state.hasPollinationsKey;

/** 現在按下去為什麼還不能畫，可以畫就是 null */
export function drawingProblem(state: VisualCreationState): string | null {
  if (state.modelListStatus === 'loading') return '正在確認服務能不能用';
  if (state.modelListStatus === 'failed') return '讀不到這個服務的模型清單，還不能畫';
  if (needsModel(state) && !state.models[state.provider]) return '請先選一個模型';
  return null;
}

export const fetchImageModels = createAsyncThunk(
  'visualCreation/fetchImageModels',
  async (provider: ImageProvider) => {
    const hasPollinationsKey = provider === 'pollinations'
      && Boolean(await api.invoke('get_pollinations_token_info'));
    return { hasPollinationsKey, list: await api.illustration.listModels(provider) };
  }
);

export const fetchDrafts = createAsyncThunk(
  'visualCreation/fetchDrafts',
  async (projectId: string) =>
    (await api.illustration.getIllustrationHistory(projectId)).filter(image => image.status === 'draft')
);

/** 照順序畫完清單。一張失敗就記下原因，繼續畫下一張 */
export const drawRequests = createAsyncThunk<number, string, { state: StateWithDrawing }>(
  'visualCreation/drawRequests',
  async (projectId, { dispatch, getState }) => {
    const current = () => getState().visualCreation;
    const { requestStarted, requestWaiting, requestFailed, requestDrawn } = visualCreationSlice.actions;
    const ids = current().requests.filter(request => request.projectId === projectId).map(request => request.id);
    // 整份清單用同一組設定，畫到一半換服務不會混在一起
    const { provider, models, artStyle, colorMode } = current();
    const model = needsModel(current()) ? models[provider] ?? null : null;
    let drawn = 0;
    let failed = 0;

    for (const id of ids) {
      const request = current().requests.find(item => item.id === id);
      if (current().stopRequested) break;
      if (!request) continue;
      dispatch(requestStarted(id));

      const characters = getState().characters.characters.filter(({ id: characterId }) =>
        request.characterIds.includes(characterId));
      try {
        for (let waits = 0; ; waits++) {
          const outcome = await api.illustration.generate({
            provider,
            model,
            description: request.description,
            prompt: buildImagePrompt({ ...request, characters, artStyle, colorMode }),
            projectId,
            characterId: characters[0]?.id ?? null,
          });
          if (outcome.status === 'drawn') {
            drawn++;
            dispatch(requestDrawn({ id, illustration: outcome.illustration }));
            break;
          }
          if (waits >= MAX_WAITS) throw new Error(outcome.reason);
          for (let left = outcome.seconds + 1; left > 0 && !current().stopRequested; left--) {
            dispatch(requestWaiting({ id, secondsLeft: left }));
            await new Promise(resolve => setTimeout(resolve, 1000));
          }
          if (current().stopRequested) break;
          dispatch(requestStarted(id));
        }
      } catch (error) {
        failed++;
        dispatch(requestFailed({ id, error: reasonOf(error) }));
      }
    }
    // 視窗可能已經關掉，結果要在外面也看得到
    if (failed > 0) {
      dispatch(addNotification({
        type: 'error',
        title: `有 ${failed} 張沒有畫成`,
        message: `畫好 ${drawn} 張。沒畫成的留在插畫中心的清單，上面有原因`,
        duration: 0,
      }));
    } else if (drawn > 0) {
      dispatch(addNotification({ type: 'success', title: `畫好 ${drawn} 張`, message: '先存成草稿，到插畫中心決定要不要採用' }));
    }
    return drawn;
  },
  {
    condition: (_projectId, { getState }) => {
      const state = getState().visualCreation;
      return !state.isDrawing && drawingProblem(state) === null;
    },
  }
);

export const visualCreationSlice = createSlice({
  name: 'visualCreation',
  initialState,
  reducers: {
    setActiveTab: (state, action: PayloadAction<VisualCreationState['activeTab']>) => {
      state.activeTab = action.payload;
    },

    /** 換書時清掉上一本的選取，等著畫的清單留著，回到那本書還看得到 */
    enterProject: (state, action: PayloadAction<string>) => {
      if (state.projectId === action.payload) return;
      state.projectId = action.payload;
      state.selectedCharacters = [];
      state.sceneType = 'scene';
      state.description = '';
      state.drafts = [];
      state.isPreviewOpen = false;
      state.selectedImageIds = [];
    },

    setProvider: (state, action: PayloadAction<ImageProvider>) => {
      state.provider = action.payload;
    },
    setModel: (state, action: PayloadAction<string>) => {
      state.models[state.provider] = action.payload;
    },
    setArtStyle: (state, action: PayloadAction<ArtStyle>) => {
      state.artStyle = action.payload;
    },
    setColorMode: (state, action: PayloadAction<ColorMode>) => {
      state.colorMode = action.payload;
    },

    setSelectedCharacters: (state, action: PayloadAction<string[]>) => {
      state.selectedCharacters = action.payload;
    },
    toggleCharacterSelection: (state, action: PayloadAction<string>) => {
      state.selectedCharacters = state.selectedCharacters.includes(action.payload)
        ? state.selectedCharacters.filter(id => id !== action.payload)
        : [...state.selectedCharacters, action.payload];
    },
    setSceneType: (state, action: PayloadAction<SceneType>) => {
      state.sceneType = action.payload;
    },
    setDescription: (state, action: PayloadAction<string>) => {
      state.description = action.payload;
    },

    addRequest: {
      reducer: (state, action: PayloadAction<DrawingRequest>) => {
        state.requests.push(action.payload);
        state.description = '';
      },
      prepare: (request: Omit<DrawingRequest, 'id' | 'status'>) => ({
        payload: { ...request, id: nanoid(), status: 'ready' as const },
      }),
    },
    removeRequest: (state, action: PayloadAction<string>) => {
      state.requests = state.requests.filter(request =>
        request.id !== action.payload || request.status === 'drawing' || request.status === 'waiting');
    },
    requestStarted: (state, action: PayloadAction<string>) => {
      const request = state.requests.find(({ id }) => id === action.payload);
      if (request) Object.assign(request, { status: 'drawing', error: undefined, secondsLeft: undefined });
    },
    requestWaiting: (state, action: PayloadAction<{ id: string; secondsLeft: number }>) => {
      const request = state.requests.find(({ id }) => id === action.payload.id);
      if (request) Object.assign(request, { status: 'waiting', secondsLeft: action.payload.secondsLeft });
    },
    requestFailed: (state, action: PayloadAction<{ id: string; error: string }>) => {
      const request = state.requests.find(({ id }) => id === action.payload.id);
      if (request) Object.assign(request, { status: 'failed', error: action.payload.error, secondsLeft: undefined });
    },
    requestDrawn: (state, action: PayloadAction<{ id: string; illustration: IllustrationHistoryItem }>) => {
      const { id, illustration } = action.payload;
      state.requests = state.requests.filter(request => request.id !== id);
      if (illustration.project_id === state.projectId) state.drafts.unshift(illustration);
    },
    stopDrawing: (state) => {
      state.stopRequested = state.isDrawing;
    },

    /** 採用或丟掉之後，就不再是草稿 */
    draftsHandled: (state, action: PayloadAction<string[]>) => {
      state.drafts = state.drafts.filter(({ id }) => !action.payload.includes(id));
      if (state.drafts.length === 0) state.isPreviewOpen = false;
    },
    setPreviewOpen: (state, action: PayloadAction<boolean>) => {
      state.isPreviewOpen = action.payload && state.drafts.length > 0;
    },

    setSelectedImageIds: (state, action: PayloadAction<string[]>) => {
      state.selectedImageIds = action.payload;
    },
  },

  extraReducers: (builder) => {
    builder
      .addCase(fetchImageModels.pending, (state) => {
        state.modelList = [];
        state.modelListStatus = 'loading';
        state.modelListError = null;
      })
      .addCase(fetchImageModels.fulfilled, (state, { payload, meta }) => {
        if (meta.arg !== state.provider) return;
        state.modelList = payload.list;
        state.modelListStatus = 'ready';
        state.hasPollinationsKey = payload.hasPollinationsKey;
        // 選過的模型可能已經下架，留著會一直失敗
        const chosen = state.models[state.provider];
        if (chosen && !payload.list.some(({ id }) => id === chosen)) delete state.models[state.provider];
      })
      .addCase(fetchImageModels.rejected, (state, { error, meta }) => {
        if (meta.arg !== state.provider) return;
        state.modelListStatus = 'failed';
        state.modelListError = error.message ?? '讀不到模型清單';
      })

      .addCase(fetchDrafts.fulfilled, (state, { payload, meta }) => {
        if (meta.arg === state.projectId) state.drafts = payload;
      })

      .addCase(drawRequests.pending, (state) => {
        state.isDrawing = true;
        state.stopRequested = false;
      })
      .addCase(drawRequests.fulfilled, (state, { payload, meta }) => {
        state.isDrawing = false;
        state.stopRequested = false;
        for (const request of state.requests) {
          if (request.status !== 'failed') Object.assign(request, { status: 'ready', secondsLeft: undefined });
        }
        if (payload > 0 && meta.arg === state.projectId) state.isPreviewOpen = state.drafts.length > 0;
      })
      .addCase(drawRequests.rejected, (state, { meta }) => {
        if (meta.condition) return;
        state.isDrawing = false;
        state.stopRequested = false;
      });
  },
});

export const {
  setActiveTab,
  enterProject,
  setProvider,
  setModel,
  setArtStyle,
  setColorMode,
  setSelectedCharacters,
  toggleCharacterSelection,
  setSceneType,
  setDescription,
  addRequest,
  removeRequest,
  stopDrawing,
  draftsHandled,
  setPreviewOpen,
  setSelectedImageIds,
} = visualCreationSlice.actions;

export default visualCreationSlice.reducer;
