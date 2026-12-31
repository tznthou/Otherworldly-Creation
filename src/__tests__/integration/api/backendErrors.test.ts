import { mockTauriCommand } from '../setup';
import { api } from '../../../renderer/src/api';

/**
 * 後端失敗時，前端要拿得到原因，而且不能拿假資料頂替。
 */
const fail = (command: string, reason: unknown) =>
  mockTauriCommand(command, () => {
    throw reason;
  });

describe('後端錯誤', () => {
  it('原因保留在 Error 裡，畫面用 message 或直接印都讀得到', async () => {
    fail('restore_database', '備份檔案已損壞：database disk image is malformed');

    const error = await api.database.restore('/tmp/x.db').catch(e => e);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('備份檔案已損壞：database disk image is malformed');
    expect(`還原失敗: ${error}`).toBe('還原失敗: 備份檔案已損壞：database disk image is malformed');
  });

  it.each(['資料庫暫時不可用', 'undefined is not an object', 'invalid callbackId', 'model not available'])(
    '讀章節失敗（%s）不會變成「沒有章節」',
    async reason => {
      fail('get_chapters_by_project_id', reason);
      await expect(api.chapters.getByProjectId('p1')).rejects.toThrow(reason);
    }
  );

  // 資料庫的原文是英文，使用者看不懂，也不知道接下來要做什麼
  it.each([
    ['database disk image is malformed', /已經損壞.*從備份還原/],
    ['file is not a database', /已經損壞.*從備份還原/],
    ['database is locked', /另一個程式正在使用/],
    ['database or disk is full', /磁碟沒有空間/],
    ['attempt to write a readonly database', /沒有權限/],
    ['disk I/O error', /磁碟可能有問題/],
  ])('資料庫的原文「%s」換成看得懂的話', async (raw, expected) => {
    fail('update_chapter', raw);
    await expect(api.chapters.update({ id: 'c1', title: '燈塔' })).rejects.toThrow(expected);
  });

  it('結構化的錯誤也讀得到內容', async () => {
    fail('delete_project', { message: '資料庫被鎖住' });
    await expect(api.projects.delete('p1')).rejects.toThrow('資料庫被鎖住');
  });
});
