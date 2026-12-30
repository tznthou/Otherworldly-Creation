import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import ReadingModeOverlay from '../../../renderer/src/components/Editor/ReadingModeOverlay';
import FocusWritingModeOverlay from '../../../renderer/src/components/Editor/FocusWritingModeOverlay';
import { toggleFocusWritingMode, toggleReadingMode } from '../../../renderer/src/store/slices/editorSlice';

let fullscreen = false;
const mockSetFullscreen = jest.fn(async (next: boolean) => { fullscreen = next; });
jest.mock('@tauri-apps/api/window', () => ({
  ...jest.requireActual('@tauri-apps/api/window'),
  getCurrentWindow: () => ({ isFullscreen: async () => fullscreen, setFullscreen: mockSetFullscreen }),
}));

const chapter = {
  id: 'c1', title: '霧', chapterNumber: 1,
  content: [{ type: 'paragraph' as const, children: [{ text: '起霧了。「走吧！」' }] }],
};

describe.each([
  ['閱讀模式', ReadingModeOverlay, toggleReadingMode],
  ['專注模式', FocusWritingModeOverlay, toggleFocusWritingMode],
])('%s', (_name, Overlay, toggleMode) => {
  beforeEach(() => { fullscreen = false; mockSetFullscreen.mockClear(); });

  const open = () => {
    const view = renderWithProviders(<Overlay currentChapter={chapter}>稿子</Overlay>);
    act(() => { view.store.dispatch(toggleMode()); });
    return view;
  };

  it('字數和章節列表同一種算法，不把標點算進去', () => {
    open();
    expect(screen.getByText('5 字')).toBeInTheDocument();
  });

  it('全螢幕按鈕與 F11 切換視窗，離開時收回來', async () => {
    const { store } = open();
    fireEvent.click(screen.getByTitle('全螢幕 (F11)'));
    await waitFor(() => expect(fullscreen).toBe(true));
    fireEvent.keyDown(document, { key: 'F11' });
    await waitFor(() => expect(fullscreen).toBe(false));
    fireEvent.keyDown(document, { key: 'F11' });
    await waitFor(() => expect(fullscreen).toBe(true));

    act(() => { store.dispatch(toggleMode()); });
    await waitFor(() => expect(fullscreen).toBe(false));
  });

  it('使用者自己開的全螢幕，離開模式時不動它', () => {
    fullscreen = true;
    const { store } = open();
    act(() => { store.dispatch(toggleMode()); });
    expect(mockSetFullscreen).not.toHaveBeenCalled();
  });
});
