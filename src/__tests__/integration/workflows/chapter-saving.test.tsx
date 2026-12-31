import React from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import type { Descendant, Editor } from 'slate';
import { createMockTauriChapter, createMockTauriProject, mockTauriCommand } from '../setup';
import { renderWithProviders } from '../utils/renderWithProviders';
import ProjectEditor from '../../../renderer/src/pages/ProjectEditor/ProjectEditor';
import { createAppStore } from '../../../renderer/src/store/store';
import { flushChapters } from '../../../renderer/src/store/chapterSaving';
import { restoreLibrary } from '../../../renderer/src/store/slices/librarySlice';
import {
  deleteChapter, fetchChaptersByProjectId, setCurrentChapter, updateChapter, updateCurrentChapterContent,
} from '../../../renderer/src/store/slices/chaptersSlice';

const mockEditors: Editor[] = [];
jest.mock('slate', () => {
  const actual = jest.requireActual('slate');
  return {
    ...actual,
    createEditor: () => {
      const editor = actual.createEditor();
      mockEditors.push(editor);
      return editor;
    },
  };
});

type Write = { id: string; title?: string; content?: string; metadata?: string };

const text = (value: string): Descendant[] => [{ type: 'paragraph', children: [{ text: value }] }];
const chapter = (id: string, project: string, value: string, order = 1) => createMockTauriChapter({
  id, project_id: project, title: `${id} 標題`, content: JSON.stringify(text(value)), order_index: order,
});

/** 假的資料庫：記下每次寫入。hold() 之後的寫入會停住，直到測試放行 */
function database() {
  const writes: Write[] = [];
  const stored: Record<string, string> = {};
  let gate: Promise<void> | null = null;
  let failure: string | null = null;
  mockTauriCommand('update_chapter', async args => {
    const write = args?.chapter as Write;
    writes.push(write);
    if (gate) await gate;
    if (failure) throw new Error(failure);
    if (write.content) stored[write.id] = write.content;
  });
  return {
    writes,
    stored,
    hold() {
      let release = () => {};
      gate = new Promise(resolve => { release = () => { gate = null; resolve(); }; });
      return release;
    },
    fail(message: string | null) { failure = message; },
  };
}

async function openStore(books: Record<string, ReturnType<typeof chapter>[]>, project = 'p1') {
  mockTauriCommand('get_chapters_by_project_id', args => books[args?.projectId as string]);
  const store = createAppStore();
  await store.dispatch(fetchChaptersByProjectId(project));
  store.dispatch(setCurrentChapter(store.getState().chapters.chapters[0]));
  return { store, type: (value: string) => store.dispatch(updateCurrentChapterContent(text(value))) };
}

const contentOf = (store: ReturnType<typeof createAppStore>, id: string) =>
  JSON.stringify(store.getState().chapters.chapters.find(c => c.id === id)?.content);

beforeEach(() => {
  jest.useFakeTimers();
  mockEditors.length = 0;
});
afterEach(() => jest.useRealTimers());

const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

describe('稿子存檔', () => {
  it('一口氣打很多字只寫一次，寫的是最後的樣子，而且只帶稿子', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    for (const value of ['甲乙', '甲乙丙', '甲乙丙丁']) {
      type(value);
      await pass(100);
    }
    expect(db.writes).toHaveLength(0);
    await pass(500);
    expect(db.writes).toEqual([{ id: 'c1', content: JSON.stringify(text('甲乙丙丁')) }]);
    expect(store.getState().chapters.unsaved).toEqual({});
  });

  it('一直打不停也會定時存', async () => {
    const db = database();
    const { type } = await openStore({ p1: [chapter('c1', 'p1', '')] });
    for (let i = 1; i <= 50; i++) {
      type('字'.repeat(i));
      await pass(100);
    }
    expect(db.writes.length).toBeGreaterThanOrEqual(2);
    expect(db.writes.length).toBeLessThan(6);
  });

  it('前一次還沒寫完就不送下一次，寫完也不會把畫面倒退回舊稿', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    const release = db.hold();
    type('甲乙');
    await pass(600);
    type('甲乙丙');
    await pass(3000);
    expect(db.writes).toHaveLength(1);

    release();
    await pass(1000);
    expect(contentOf(store, 'c1')).toBe(JSON.stringify(text('甲乙丙')));
    expect(JSON.stringify(store.getState().chapters.currentChapter?.content)).toBe(JSON.stringify(text('甲乙丙')));
    expect(db.stored.c1).toBe(JSON.stringify(text('甲乙丙')));
  });

  it('改章節名稱不帶稿子，剛打的字也不會被蓋掉', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    const old = store.getState().chapters.chapters[0];
    type('甲乙');
    await act(async () => { await store.dispatch(updateChapter({ ...old, title: '新名字' })); });

    expect(db.writes[0]).toMatchObject({ id: 'c1', title: '新名字' });
    expect(db.writes[0].content).toBeUndefined();
    expect(contentOf(store, 'c1')).toBe(JSON.stringify(text('甲乙')));
    expect(store.getState().chapters.currentChapter?.title).toBe('新名字');
  });

  it('寫不進去就說原因、留著稿子，之後自己再試', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    db.fail('磁碟空間不足');
    type('甲乙');
    await pass(600);
    expect(store.getState().chapters.saveError).toContain('磁碟空間不足');
    expect(Object.keys(store.getState().chapters.unsaved)).toEqual(['c1']);
    await pass(6000);
    const failures = store.getState().notification.notifications.filter(n => n.type === 'error');
    expect(failures).toHaveLength(1);
    expect(failures[0].message).toContain('磁碟空間不足');

    db.fail(null);
    await pass(6000);
    expect(db.stored.c1).toBe(JSON.stringify(text('甲乙')));
    expect(store.getState().chapters.saveError).toBeNull();
  });

  it('要離開時立刻存，存不進去會回報', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    type('甲乙');
    await expect(store.dispatch(flushChapters())).resolves.toBe(true);
    expect(db.stored.c1).toBe(JSON.stringify(text('甲乙')));

    db.fail('唯讀');
    type('甲乙丙');
    await expect(store.dispatch(flushChapters())).resolves.toBe(false);
  });

  it('換章之後，上一章還沒存的字照樣存進上一章', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲'), chapter('c2', 'p1', '乙', 2)] });
    type('甲甲');
    store.dispatch(setCurrentChapter(store.getState().chapters.chapters[1]));
    type('乙乙');
    await pass(600);
    expect(db.stored).toEqual({ c1: JSON.stringify(text('甲甲')), c2: JSON.stringify(text('乙乙')) });
  });

  it('重新載入時，還沒存進去的字不會被資料庫裡的舊稿蓋掉', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    db.fail('忙碌');
    type('甲乙');
    await pass(600);
    await store.dispatch(fetchChaptersByProjectId('p1'));
    expect(contentOf(store, 'c1')).toBe(JSON.stringify(text('甲乙')));
  });

  it('刪掉的章節不會一直重試', async () => {
    const db = database();
    mockTauriCommand('delete_chapter', () => undefined);
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    type('甲乙');
    await store.dispatch(deleteChapter('c1'));
    await pass(20_000);
    expect(db.writes).toHaveLength(0);
  });
});

/** 手上沒存進去的是還原前的稿子。還原之後再寫進去，會蓋掉剛還原的那一章 */
describe('從備份還原時', () => {
  const RESULT = { safety_copy: '/backups/before-restore-1.db', can_restore_again: true, keys_to_reenter: [], addresses_to_check: [] };
  const BACKUP = '/backups/old.db';

  it('還原開始之後，存不進去的舊稿不再重試；還原完關視窗也不寫、不攔', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    db.fail('存放作品的檔案已經損壞');
    type('甲乙');
    await pass(600);
    let finish = () => {};
    mockTauriCommand('restore_database', () => new Promise(resolve => { finish = () => resolve(RESULT); }));
    const restoring = store.dispatch(restoreLibrary(BACKUP));
    await pass(0);
    const tried = db.writes.length;

    db.fail(null);
    await pass(20_000);
    expect(db.writes).toHaveLength(tried);

    finish();
    await expect(restoring).resolves.toEqual(RESULT);
    await pass(20_000);
    await expect(store.dispatch(flushChapters())).resolves.toBe(true);
    expect(db.writes).toHaveLength(tried);
    expect(db.stored).toEqual({});
  });

  it('正在寫的那一筆寫完才開始還原，還原前另存的那一份才會有它', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    const release = db.hold();
    type('甲乙');
    await pass(600);
    const restored: unknown[] = [];
    mockTauriCommand('restore_database', args => { restored.push(args?.path); return RESULT; });
    const restoring = store.dispatch(restoreLibrary(BACKUP));
    await pass(1000);
    expect(restored).toEqual([]);

    release();
    await pass(0);
    await restoring;
    expect(restored).toEqual([BACKUP]);
    expect(db.stored.c1).toBe(JSON.stringify(text('甲乙')));
  });

  it('等最後一次存稿的時候又要求存稿（例如按了關閉），不會排到還原後面去寫', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    db.fail('另一個程式正在使用這個檔案');
    type('甲乙');
    await pass(600);
    let finish = () => {};
    mockTauriCommand('restore_database', () => {
      db.fail(null);
      return new Promise(resolve => { finish = () => resolve(RESULT); });
    });
    const release = db.hold();
    const restoring = store.dispatch(restoreLibrary(BACKUP));
    const closing = store.dispatch(flushChapters());
    await pass(0);
    const tried = db.writes.length;

    release();
    await pass(1000);
    expect(db.writes).toHaveLength(tried);

    finish();
    await expect(restoring).resolves.toEqual(RESULT);
    await expect(closing).resolves.toBe(true);
    expect(db.stored).toEqual({});
  });

  it('連續要求兩次只還原一次，兩邊拿到同一個結果', async () => {
    database();
    const { store } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    const restored: unknown[] = [];
    mockTauriCommand('restore_database', async args => { restored.push(args?.path); return RESULT; });

    const both = [store.dispatch(restoreLibrary(BACKUP)), store.dispatch(restoreLibrary(BACKUP))];
    await pass(0);

    await expect(Promise.all(both)).resolves.toEqual([RESULT, RESULT]);
    await expect(store.dispatch(restoreLibrary(BACKUP))).resolves.toEqual(RESULT);
    expect(restored).toEqual([BACKUP]);
    expect(store.getState().library.isRestoring).toBe(false);
  });

  it('還原失敗就照常存稿，之前存不進去的也會再試', async () => {
    const db = database();
    const { store, type } = await openStore({ p1: [chapter('c1', 'p1', '甲')] });
    db.fail('存放作品的檔案已經損壞');
    type('甲乙');
    await pass(600);
    mockTauriCommand('restore_database', () => {
      db.fail(null);
      throw new Error('這個檔案不是創世紀元的備份');
    });

    const restoring = store.dispatch(restoreLibrary(BACKUP));
    const closing = store.dispatch(flushChapters());
    await expect(restoring).rejects.toThrow('這個檔案不是創世紀元的備份');
    await expect(closing).resolves.toBe(true);
    expect(db.stored.c1).toBe(JSON.stringify(text('甲乙')));
    expect(store.getState().chapters.unsaved).toEqual({});

    type('甲乙丙');
    await pass(600);
    expect(db.stored.c1).toBe(JSON.stringify(text('甲乙丙')));
  });
});

describe('寫作編輯器', () => {
  const book = (id: string, chapters: ReturnType<typeof chapter>[]) => ({ id, chapters });
  const books = [
    book('p1', [chapter('c1', 'p1', '第一本的內容')]),
    book('p2', [chapter('d1', 'p2', '第二本的內容')]),
  ];

  function open(project: string, store = createAppStore()) {
    mockTauriCommand('get_project_by_id', args => createMockTauriProject({ id: args?.id }));
    mockTauriCommand('get_chapters_by_project_id', args => books.find(b => b.id === args?.projectId)!.chapters);
    return renderWithProviders(
      <Routes><Route path="/project/:id" element={<ProjectEditor />} /></Routes>,
      { store, initialEntries: [`/project/${project}`] },
    );
  }

  it('打開來看看、什麼都沒改，就什麼都不寫', async () => {
    const db = database();
    open('p1');
    expect(await screen.findByText('第一本的內容')).toBeInTheDocument();
    await pass(10_000);
    expect(db.writes).toEqual([]);
  });

  it('在編輯器打的字會存進這一章；移動游標不算修改', async () => {
    const db = database();
    open('p1');
    await screen.findByText('第一本的內容');
    const editor = mockEditors[mockEditors.length - 1];
    await act(async () => editor.select({ path: [0, 0], offset: 0 }));
    await pass(3000);
    expect(db.writes).toEqual([]);

    await act(async () => editor.insertText('新字'));
    await pass(600);
    expect(db.writes).toEqual([{ id: 'c1', content: JSON.stringify(text('新字第一本的內容')) }]);
  });

  it('狀態列的字數和行數跟畫面上的稿子一致，不會慢一拍', async () => {
    database();
    const { store } = open('p1');
    await screen.findByText('第一本的內容');
    const bar = () => store.getState().editorStats.stats;
    const editor = mockEditors[mockEditors.length - 1];
    await act(async () => editor.select({ path: [0, 0], offset: 6 }));
    for (const char of '起霧。') await act(async () => editor.insertText(char));
    await pass(100);
    expect(bar()).toMatchObject({
      wordCount: 8, characterCount: 9, lineCount: 1, cursorPosition: { line: 1, column: 10 },
    });

    await act(async () => editor.insertBreak());
    await pass(100);
    expect(bar()).toMatchObject({ lineCount: 2, cursorPosition: { line: 2, column: 1 } });

    await act(async () => editor.deleteBackward('character'));
    await pass(100);
    expect(bar()).toMatchObject({ wordCount: 8, lineCount: 1 });
  });

  it('看完一本再開另一本，打開的是另一本的章節', async () => {
    database();
    const { store, unmount } = open('p1');
    await screen.findByText('第一本的內容');
    unmount();
    open('p2', store);
    await waitFor(() => expect(store.getState().chapters.currentChapter?.id).toBe('d1'));
    expect(await screen.findByText('第二本的內容')).toBeInTheDocument();
    expect(screen.queryByText('第一本的內容')).not.toBeInTheDocument();
  });

  it('打字時，沒動到的段落不會重畫', async () => {
    database();
    books[0].chapters[0].content = JSON.stringify([...text('第一段'), ...text('第二段')]);
    open('p1');
    const untouched = await screen.findByText('第二段');
    const editor = mockEditors[mockEditors.length - 1];
    await act(async () => editor.select({ path: [0, 0], offset: 0 }));
    await act(async () => editor.insertText('改'));
    expect(screen.getByText('第二段')).toBe(untouched);
  });
});
