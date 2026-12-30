import { createAction, type Middleware } from '@reduxjs/toolkit';
import { saveChapterContent, updateCurrentChapterContent, type UnsavedChapters } from './slices/chaptersSlice';
import { addNotification } from './slices/notificationSlice';

const PAUSE = 500;
const LONGEST_WAIT = 2000;
const RETRY = 5000;

/** 立刻把還沒存的稿子寫進去；全部寫成功才回 true */
export const flushChapters = createAction('chapters/flush');

type FlushDispatch = { (action: ReturnType<typeof flushChapters>): Promise<boolean> };
type StateWithChapters = { chapters: { unsaved: UnsavedChapters; saveError: string | null } };

/**
 * 全 app 唯一會把稿子寫進資料庫的地方。
 *
 * 一次只送一筆：後端的指令是平行執行的，同時送兩筆，舊的那筆可能後寫完。
 */
export const chapterSaving: Middleware<FlushDispatch, StateWithChapters> = api => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waitingSince: number | undefined;
  let writing: Promise<boolean> = Promise.resolve(true);
  let warned = false;

  const chapters = () => api.getState().chapters;
  const dispatch = api.dispatch as (action: unknown) => Promise<unknown>;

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

  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    waitingSince = undefined;
    writing = writing.then(writeAll).then(saved => {
      if (!saved && timer === undefined) timer = setTimeout(save, RETRY);
      return saved;
    });
    return writing;
  };

  const saveSoon = () => {
    waitingSince ??= Date.now();
    clearTimeout(timer);
    timer = setTimeout(save, Math.max(0, Math.min(PAUSE, waitingSince + LONGEST_WAIT - Date.now())));
  };

  return next => action => {
    const result = next(action);
    if (updateCurrentChapterContent.match(action)) saveSoon();
    return flushChapters.match(action) ? save() : result;
  };
};
