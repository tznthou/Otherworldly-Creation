import { createAction, type Middleware } from '@reduxjs/toolkit';
import { api } from '../api';
import type { RestoreResult } from '../api/models';
import { saveChapterContent, updateCurrentChapterContent, type UnsavedChapters } from './slices/chaptersSlice';
import { restoreFailed, restoreFinished, restoreLibrary } from './slices/librarySlice';
import { addNotification } from './slices/notificationSlice';

const PAUSE = 500;
const LONGEST_WAIT = 2000;
const RETRY = 5000;

/** 立刻把還沒存的稿子寫進去；全部寫成功才回 true */
export const flushChapters = createAction('chapters/flush');

type SavingDispatch = {
  (action: ReturnType<typeof flushChapters>): Promise<boolean>;
  (action: ReturnType<typeof restoreLibrary>): Promise<RestoreResult>;
};
type StateWithChapters = {
  chapters: { unsaved: UnsavedChapters; saveError: string | null };
  ai: { generating: boolean };
  visualCreation: { isDrawing: boolean };
};

/**
 * 全 app 唯一會把稿子寫進資料庫的地方。
 *
 * 一次只送一筆：後端的指令是平行執行的，同時送兩筆，舊的那筆可能後寫完。
 */
export const chapterSaving: Middleware<SavingDispatch, StateWithChapters> = store => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waitingSince: number | undefined;
  let writing: Promise<boolean> = Promise.resolve(true);
  let warned = false;
  let restoring: Promise<RestoreResult> | undefined;

  const chapters = () => store.getState().chapters;
  const dispatch = store.dispatch as (action: unknown) => Promise<unknown>;

  const writeAll = async () => {
    for (const [id, { content, edit }] of Object.entries(chapters().unsaved)) {
      await dispatch(saveChapterContent({ id, content, edit }));
    }
    const { saveError } = chapters();
    if (saveError && !warned) {
      dispatch(addNotification({
        type: 'error',
        title: '稿子還沒存進去',
        message: `${saveError}。內容還在，會繼續重試，先不要關掉程式。`,
      }));
    }
    warned = saveError !== null;
    return saveError === null;
  };

  const write = () => {
    clearTimeout(timer);
    timer = undefined;
    waitingSince = undefined;
    writing = writing.then(writeAll).then(saved => {
      if (!saved && timer === undefined) timer = setTimeout(save, RETRY);
      return saved;
    });
    return writing;
  };

  const save = (): Promise<boolean> => (restoring ? restoring.then(() => true, save) : write());

  const saveSoon = () => {
    waitingSince ??= Date.now();
    clearTimeout(timer);
    timer = setTimeout(save, Math.max(0, Math.min(PAUSE, waitingSince + LONGEST_WAIT - Date.now())));
  };

  /** 還沒做完的會在還原之後才寫回來，混進剛還原的作品裡 */
  const unfinishedWork = () => {
    const { ai, visualCreation } = store.getState();
    if (visualCreation.isDrawing) return '插畫還在畫，現在不能還原。等它畫完，或到插畫中心按「畫完這張就停」，再試一次';
    return ai.generating ? 'AI 還在寫，現在不能還原。等它寫完再試一次；剛才按了取消的，也要等它回來' : null;
  };

  /**
   * 手上沒存進去的是還原前的稿子，之後再寫進去會蓋掉剛還原的內容，
   * 所以寫完最後一次就不再存稿，還原失敗才繼續。
   */
  const restore = async (path: string) => {
    await write();
    try {
      const result = await api.database.restore(path);
      dispatch(restoreFinished(result));
      return result;
    } catch (error) {
      restoring = undefined;
      dispatch(restoreFailed());
      throw error;
    }
  };

  return next => action => {
    const reason = restoreLibrary.match(action) && !restoring ? unfinishedWork() : null;
    if (reason) return Promise.reject(new Error(reason));

    const result = next(action);
    if (updateCurrentChapterContent.match(action)) saveSoon();
    if (restoreLibrary.match(action)) return (restoring ??= restore(action.payload));
    return flushChapters.match(action) ? save() : result;
  };
};
