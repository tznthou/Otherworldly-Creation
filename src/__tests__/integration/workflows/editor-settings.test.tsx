import { act, screen } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import SlateEditor from '../../../renderer/src/components/Editor/SlateEditor';
import ReadingModeOverlay from '../../../renderer/src/components/Editor/ReadingModeOverlay';
import { createAppStore } from '../../../renderer/src/store/store';
import {
  resetSettings, selectEditorSettings, selectIsReadingMode, setFontSize, setFontWeight, setLineHeight, setParagraphSpacing,
  setReadingModeWidth, setTheme, toggleReadingMode,
} from '../../../renderer/src/store/slices/editorSlice';
import { DEFAULT_EDITOR_SETTINGS } from '../../../renderer/src/types/editor';

const text = [{ type: 'paragraph' as const, children: [{ text: '起霧了' }] }];
const page = () => screen.getByRole('textbox');

describe('編輯器設定', () => {
  beforeEach(() => localStorage.clear());

  it('重開之後還在', () => {
    const store = createAppStore();
    store.dispatch(setFontSize(24));
    store.dispatch(setTheme('sepia'));

    const reopened = createAppStore().getState();
    expect(selectEditorSettings(reopened)).toMatchObject({ fontSize: 24, theme: 'sepia', backgroundColor: '#F7F3E9' });
  });

  it('重置之後不會又變回來，閱讀模式也不會跟著存', () => {
    const store = createAppStore();
    store.dispatch(setFontSize(24));
    store.dispatch(toggleReadingMode());
    store.dispatch(resetSettings());
    store.dispatch(toggleReadingMode());

    const reopened = createAppStore().getState();
    expect(selectEditorSettings(reopened)).toEqual(DEFAULT_EDITOR_SETTINGS);
    expect(selectIsReadingMode(reopened)).toBe(false);
  });

  it.each(['壞掉', 'null', '[]', '{"fontSize":"大","theme":"不存在","lineHeight":null}', '{"fontSize":9999}'])(
    '存壞的設定（%s）不會讓編輯器打不開', stored => {
      localStorage.setItem('genesis-editor-settings', stored);
      const settings = selectEditorSettings(createAppStore().getState());
      expect(settings.fontSize).toBeLessThanOrEqual(32);
      expect(settings).toMatchObject({ theme: 'cosmic', lineHeight: DEFAULT_EDITOR_SETTINGS.lineHeight });
    });

  it('粗細、行高與段落間距真的套用到稿子上', () => {
    const { store } = renderWithProviders(<SlateEditor value={text} onChange={() => {}} />);
    act(() => {
      store.dispatch(setFontWeight('semibold'));
      store.dispatch(setParagraphSpacing(40));
      store.dispatch(setLineHeight(2.4));
    });
    expect(page().style.fontWeight).toBe('600');
    expect(page().style.getPropertyValue('--paragraph-spacing')).toBe('40px');
    const paragraph = screen.getByText('起霧了').closest('p')!;
    expect(paragraph.style.marginBottom).toBe('var(--paragraph-spacing)');
    expect(page().style.lineHeight).toBe('2.4');
    expect(paragraph.className).not.toMatch(/leading-/);
  });
});

describe('閱讀模式', () => {
  const chapter = { id: 'c', title: '燈塔', content: text };

  it('不能打字：打進去的字不會存，所以不讓人打', () => {
    const store = createAppStore();
    store.dispatch(toggleReadingMode());
    const { container } = renderWithProviders(<ReadingModeOverlay currentChapter={chapter}>x</ReadingModeOverlay>, { store });
    expect(screen.getByText('起霧了')).toBeInTheDocument();
    expect(container.querySelector('[contenteditable="true"]')).toBeNull();
  });

  it('寬度調窄有作用', () => {
    const store = createAppStore();
    store.dispatch(toggleReadingMode());
    store.dispatch(setReadingModeWidth(620));
    const { container } = renderWithProviders(<ReadingModeOverlay currentChapter={chapter}>x</ReadingModeOverlay>, { store });
    expect([...container.querySelectorAll<HTMLElement>('[style*="max-width"]')].map(e => e.style.maxWidth)).toEqual(['620px']);
  });
});
