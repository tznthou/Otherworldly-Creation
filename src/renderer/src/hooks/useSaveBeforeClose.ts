import { useEffect } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useAppDispatch } from './redux';
import { flushChapters } from '../store/chapterSaving';
import { confirmAction } from '../utils/confirmAction';
import { createLogger } from '../utils/logger';

const log = createLogger('useSaveBeforeClose');

const PATIENCE = 5000;

/** 關視窗（含 Cmd+Q）前先把稿子寫完。寫不進去時問使用者，不替他決定丟掉 */
export const useSaveBeforeClose = () => {
  const dispatch = useAppDispatch();

  useEffect(() => {
    const listening = getCurrentWindow().onCloseRequested(async event => {
      const saved = await Promise.race([
        dispatch(flushChapters()),
        new Promise<boolean>(resolve => setTimeout(() => resolve(false), PATIENCE)),
      ]);
      if (saved) return;
      const leave = await confirmAction('有稿子還沒存進去。現在關掉，最近打的字會不見。', '還是要關閉');
      if (!leave) event.preventDefault();
    });
    listening.catch(error => log.error('無法在關閉前先存檔', error));
    return () => {
      listening.then(stop => stop(), () => undefined);
    };
  }, [dispatch]);
};
