import { useCallback, useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { createLogger } from '../utils/logger';

const log = createLogger('useFullscreen');

/**
 * 切換視窗全螢幕。macOS 的 webview 沒有開放網頁的 requestFullscreen，只能請視窗切換。
 * 離開模式時，只收掉由這裡打開的全螢幕，使用者自己開的不動。
 */
export const useFullscreen = (active: boolean) => {
  const openedHere = useRef(false);

  const toggle = useCallback(async () => {
    try {
      const window = getCurrentWindow();
      const next = !(await window.isFullscreen());
      await window.setFullscreen(next);
      openedHere.current = next;
    } catch (error) {
      log.error('無法切換全螢幕', error);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    return () => {
      if (!openedHere.current) return;
      openedHere.current = false;
      getCurrentWindow().setFullscreen(false).catch(error => log.error('無法離開全螢幕', error));
    };
  }, [active]);

  return toggle;
};
