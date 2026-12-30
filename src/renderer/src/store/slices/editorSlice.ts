import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import {
  EditorSettings,
  EditorState,
  DEFAULT_EDITOR_SETTINGS,
  FONT_OPTIONS,
  FONT_WEIGHTS,
  THEME_OPTIONS,
} from '../../types/editor';

const STORAGE_KEY = 'genesis-editor-settings';

const LIMITS = {
  fontSize: [12, 32],
  lineHeight: [1, 3],
  letterSpacing: [-2, 5],
  paragraphSpacing: [0, 50],
  readingModeWidth: [600, 1200],
} as const;

type NumberSetting = keyof typeof LIMITS;

const within = (key: NumberSetting, value: unknown): number => {
  const [min, max] = LIMITS[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : DEFAULT_EDITOR_SETTINGS[key];
};

const oneOf = <T,>(options: readonly T[], value: unknown, fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

const themeFor = (value: unknown) => THEME_OPTIONS.find(theme => theme.value === value) ?? THEME_OPTIONS[0];

const colorsOf = (theme: ReturnType<typeof themeFor>) => ({
  theme: theme.value,
  backgroundColor: theme.colors.background,
  textColor: theme.colors.text,
});

function readSettings(): EditorSettings {
  let stored: Partial<Record<keyof EditorSettings, unknown>> = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch { /* 存壞了就用預設值 */ }
  const preset = DEFAULT_EDITOR_SETTINGS;
  return {
    fontFamily: oneOf(FONT_OPTIONS.map(font => font.value), stored.fontFamily, preset.fontFamily),
    fontWeight: oneOf(Object.keys(FONT_WEIGHTS) as EditorSettings['fontWeight'][], stored.fontWeight, preset.fontWeight),
    textAlign: oneOf(['left', 'center', 'right', 'justify'], stored.textAlign, preset.textAlign),
    fontSize: within('fontSize', stored.fontSize),
    lineHeight: within('lineHeight', stored.lineHeight),
    letterSpacing: within('letterSpacing', stored.letterSpacing),
    paragraphSpacing: within('paragraphSpacing', stored.paragraphSpacing),
    readingModeWidth: within('readingModeWidth', stored.readingModeWidth),
    spellCheck: oneOf([true, false], stored.spellCheck, preset.spellCheck),
    wordWrap: oneOf([true, false], stored.wordWrap, preset.wordWrap),
    ...colorsOf(themeFor(stored.theme)),
  };
}

/** 設定一有變就存起來。`store.subscribe` 的寫法，reducer 才能保持沒有副作用 */
export function keepEditorSettings(store: { getState: () => { editor: EditorState }; subscribe: (listener: () => void) => void }) {
  let kept = store.getState().editor.settings;
  store.subscribe(() => {
    const { settings } = store.getState().editor;
    if (settings === kept) return;
    kept = settings;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  });
}

const initialState = (): EditorState => ({
  settings: readSettings(),
  isSettingsOpen: false,
  isReadingMode: false,
  isFocusWritingMode: false,
});

const editorSlice = createSlice({
  name: 'editor',
  initialState,
  reducers: {
    toggleSettings: (state) => {
      state.isSettingsOpen = !state.isSettingsOpen;
    },
    toggleReadingMode: (state) => {
      state.isReadingMode = !state.isReadingMode;
    },
    toggleFocusWritingMode: (state) => {
      state.isFocusWritingMode = !state.isFocusWritingMode;
      if (state.isFocusWritingMode) {
        state.isReadingMode = false;
        state.isSettingsOpen = false;
      }
    },
    resetSettings: (state) => {
      state.settings = DEFAULT_EDITOR_SETTINGS;
    },
    setTheme: (state, action: PayloadAction<EditorSettings['theme']>) => {
      Object.assign(state.settings, colorsOf(themeFor(action.payload)));
    },
    setFontFamily: (state, action: PayloadAction<string>) => {
      state.settings.fontFamily = action.payload;
    },
    setFontWeight: (state, action: PayloadAction<EditorSettings['fontWeight']>) => {
      state.settings.fontWeight = action.payload;
    },
    setTextAlign: (state, action: PayloadAction<EditorSettings['textAlign']>) => {
      state.settings.textAlign = action.payload;
    },
    setFontSize: (state, action: PayloadAction<number>) => {
      state.settings.fontSize = within('fontSize', action.payload);
    },
    setLineHeight: (state, action: PayloadAction<number>) => {
      state.settings.lineHeight = within('lineHeight', action.payload);
    },
    setLetterSpacing: (state, action: PayloadAction<number>) => {
      state.settings.letterSpacing = within('letterSpacing', action.payload);
    },
    setParagraphSpacing: (state, action: PayloadAction<number>) => {
      state.settings.paragraphSpacing = within('paragraphSpacing', action.payload);
    },
    setReadingModeWidth: (state, action: PayloadAction<number>) => {
      state.settings.readingModeWidth = within('readingModeWidth', action.payload);
    },
    toggleSpellCheck: (state) => {
      state.settings.spellCheck = !state.settings.spellCheck;
    },
    toggleWordWrap: (state) => {
      state.settings.wordWrap = !state.settings.wordWrap;
    },
  },
});

export const {
  toggleSettings,
  toggleReadingMode,
  toggleFocusWritingMode,
  setTheme,
  resetSettings,
  setFontFamily,
  setFontSize,
  setFontWeight,
  setLineHeight,
  setLetterSpacing,
  setParagraphSpacing,
  setTextAlign,
  setReadingModeWidth,
  toggleSpellCheck,
  toggleWordWrap,
} = editorSlice.actions;

export default editorSlice.reducer;

export const selectEditorSettings = (state: { editor: EditorState }) => state.editor.settings;
export const selectIsSettingsOpen = (state: { editor: EditorState }) => state.editor.isSettingsOpen;
export const selectIsReadingMode = (state: { editor: EditorState }) => state.editor.isReadingMode;
export const selectIsFocusWritingMode = (state: { editor: EditorState }) => state.editor.isFocusWritingMode;
