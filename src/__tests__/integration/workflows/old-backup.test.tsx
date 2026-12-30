import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import ImportOldBackup from '../../../renderer/src/components/Backup/ImportOldBackup';

const paragraph = (text: string) => [{ type: 'paragraph', children: [{ text }] }];

const backup = () => ({
  version: '1.0.0',
  data: {
    projects: [{ id: 'old-p1', name: '霧港', type: 'fantasy' }, { id: 'old-p2', name: '空島', type: 'scifi' }],
    chapters: [
      { id: 'c2', projectId: 'old-p1', title: '碼頭', content: paragraph('船靠岸'), order: 2, chapterNumber: 2 },
      { id: 'c1', projectId: 'old-p1', title: '燈塔', content: paragraph('起霧'), order: 1, chapterNumber: 1, metadata: '{"status":"completed"}' },
      { id: 'c3', projectId: 'old-p2', title: '序', content: paragraph('雲'), order: 1 },
    ],
    characters: [
      { id: 'h1', projectId: 'old-p1', name: '阿澄', relationships: [{ id: 'r1', targetId: 'h2', type: '兄妹', description: '' }] },
      { id: 'h2', projectId: 'old-p1', name: '阿渡', relationships: [] },
    ],
  },
});

const pick = async (content: string) => {
  const file = new File([content], 'full.gcbackup');
  Object.defineProperty(file, 'text', { value: async () => content });
  fireEvent.change(screen.getByLabelText(/選擇舊備份檔/), { target: { files: [file] } });
};

/** 後端會自己發新編號，舊編號的書不存在 */
const library = () => {
  const books = new Map<string, { name: string; chapters: Record<string, unknown>[]; people: string[] }>();
  const relations: unknown[] = [];
  let next = 0;
  const book = (id: unknown) => {
    const found = books.get(id as string);
    if (!found) throw new Error('FOREIGN KEY constraint failed');
    return found;
  };
  mockTauriCommand('get_all_projects', () => [...books].map(([id, b]) => ({ id, name: b.name })));
  mockTauriCommand('create_project', args => {
    const id = `new-${++next}`;
    books.set(id, { name: (args!.project as { name: string }).name, chapters: [], people: [] });
    return id;
  });
  mockTauriCommand('delete_project', args => { books.delete(args!.id as string); });
  mockTauriCommand('create_chapter', args => {
    const chapter = args!.chapter as Record<string, unknown>;
    const id = `ch-${++next}`;
    book(chapter.project_id).chapters.push({ ...chapter, id });
    return id;
  });
  mockTauriCommand('update_chapter', args => {
    const change = args!.chapter as Record<string, unknown>;
    for (const b of books.values()) for (const c of b.chapters) if (c.id === change.id) c.metadata = change.metadata;
  });
  mockTauriCommand('create_character', args => {
    const person = args!.character as { project_id: string; name: string };
    book(person.project_id).people.push(person.name);
    return `person-${person.name}`;
  });
  mockTauriCommand('create_character_relationship', args => { relations.push(args); return 'rel'; });
  return { books, relations };
};

describe('匯入舊版備份', () => {
  it('書庫是空的也救得回來：章節、狀態、角色和關係都在', async () => {
    const { books, relations } = library();
    renderWithProviders(<ImportOldBackup />);
    await pick(JSON.stringify(backup()));

    expect(await screen.findByText(/已加入 2 本書/)).toBeInTheDocument();
    const [first, second] = [...books.values()];
    expect(first).toMatchObject({ name: '霧港', people: ['阿澄', '阿渡'] });
    expect(first.chapters.map(c => [c.title, c.order_index])).toEqual([['燈塔', 1], ['碼頭', 2]]);
    expect(first.chapters[0].metadata).toContain('completed');
    expect(JSON.stringify(first.chapters[1].content)).toContain('船靠岸');
    expect(second.chapters).toHaveLength(1);
    expect(relations).toEqual([expect.objectContaining({
      fromCharacterId: 'person-阿澄', toCharacterId: 'person-阿渡', relationshipType: '兄妹',
    })]);
  });

  it('中途失敗時收掉寫一半的那本，已經完成的留著，並說出是哪一本', async () => {
    const { books } = library();
    const data = backup();
    renderWithProviders(<ImportOldBackup />);
    const { invoke } = jest.requireMock('@tauri-apps/api/core');
    const real = invoke.getMockImplementation();
    invoke.mockImplementation((command: string, args: Record<string, unknown>) =>
      command === 'create_chapter' && (args.chapter as { title: string }).title === '序'
        ? Promise.reject('磁碟已滿') : real(command, args));
    try {
      await pick(JSON.stringify(data));
      expect(await screen.findByText(/空島.*磁碟已滿/)).toBeInTheDocument();
    } finally {
      invoke.mockImplementation(real);
    }
    expect([...books.values()].map(b => b.name)).toEqual(['霧港']);
  });

  it.each(['不是 JSON', '{}', '{"data":{"projects":"x"}}', 'null'])('看不懂的檔案（%s）直說，什麼都不寫', async content => {
    const { books } = library();
    renderWithProviders(<ImportOldBackup />);
    await pick(content);
    expect(await screen.findByText(/不是舊版備份檔/)).toBeInTheDocument();
    await waitFor(() => expect(books.size).toBe(0));
  });
});
