import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link, Route, Routes } from 'react-router-dom';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriChapter, createMockTauriProject, mockTauriCommand } from '../setup';
import Dashboard from '../../../renderer/src/pages/Dashboard/Dashboard';
import ProjectEditor from '../../../renderer/src/pages/ProjectEditor/ProjectEditor';
import { ChapterStatusPage } from '../../../renderer/src/pages/ChapterStatus';
import { createProject, fetchProjects } from '../../../renderer/src/store/slices/projectsSlice';

const MALFORMED = 'database disk image is malformed';

/** 把「讀不到」顯示成「0」或「還沒有」，會讓人以為稿子全部不見了 */
describe('讀不到的時候要說讀不到', () => {
  let broken: Set<string>;
  const answer = (command: string, value: (args?: Record<string, unknown>) => unknown) =>
    mockTauriCommand(command, args => {
      if (broken.has(command) || broken.has(`${command}:${args?.projectId}`)) throw new Error(MALFORMED);
      return value(args);
    });

  beforeEach(() => {
    broken = new Set();
    answer('get_all_projects', () => [
      createMockTauriProject({ id: 'p1', name: '霧港' }), createMockTauriProject({ id: 'p2', name: '空島' }),
    ]);
    answer('get_project_by_id', () => createMockTauriProject({ id: 'p1', name: '霧港' }));
    answer('get_chapters_by_project_id', args => [
      createMockTauriChapter({ id: `${args?.projectId}-c1`, project_id: args?.projectId, title: '燈塔' }),
    ]);
  });

  const figure = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
  const figures = () => ['總專案數', '總章節數', '完成章節', '完成率'].map(figure);

  describe('專案總覽', () => {
    it('作品清單讀不到時說明原因，重新讀取之後恢復', async () => {
      broken.add('get_all_projects');
      renderWithProviders(<Dashboard />);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('讀不到作品清單');
      expect(alert).toHaveTextContent('存放作品的檔案已經損壞');
      expect(figures()).toEqual(['—', '—', '—', '—']);

      broken.clear();
      fireEvent.click(screen.getByRole('button', { name: '重新讀取' }));
      expect(await screen.findByText('霧港')).toBeInTheDocument();
      await waitFor(() => expect(figures()).toEqual(['2', '2', '0', '0.0%']));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('兩次讀取重疊，前一次失敗、後一次成功，就不再說讀不到', async () => {
      let fail = () => {};
      let succeed = () => {};
      const answers = [
        new Promise((_, reject) => { fail = () => reject(new Error(MALFORMED)); }),
        new Promise(resolve => { succeed = () => resolve([createMockTauriProject({ id: 'p1', name: '霧港' })]); }),
      ];
      mockTauriCommand('get_all_projects', () => answers.shift());
      const { store } = renderWithProviders(<Dashboard />);
      await act(async () => { void store.dispatch(fetchProjects()); });

      await act(async () => fail());
      await act(async () => succeed());

      expect(await screen.findByText('霧港')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('有一本的章節讀不到時點名是哪一本，不拿少算的數字當總數', async () => {
      broken.add('get_chapters_by_project_id:p2');
      renderWithProviders(<Dashboard />);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('讀不到《空島》的章節');
      expect(alert).toHaveTextContent('存放作品的檔案已經損壞');
      expect(figures()).toEqual(['2', '—', '—', '—']);
      expect(screen.getByText('霧港')).toBeInTheDocument();

      broken.clear();
      fireEvent.click(screen.getByRole('button', { name: '重新讀取' }));
      await waitFor(() => expect(figures()).toEqual(['2', '2', '0', '0.0%']));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  /** 總覽已經說讀不到了，點進去卻說「還沒有任何一本書，建立新書」，會以為作品真的沒了 */
  describe.each([
    ['英靈召喚', '霧港'],
    ['幻想具現', '霧港'],
    ['次元物語・零式記錄', '霧港'],
    ['絕對文書・完全具現化', '霧港'],
  ])('作品清單讀不到時點「%s」', (entry, book) => {
    it('也說讀不到，重新讀取之後可以選書', async () => {
      broken.add('get_all_projects');
      const { container } = renderWithProviders(<Dashboard />);
      await screen.findByRole('alert');
      fireEvent.click(screen.getByText(entry));
      await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));

      const inWindow = screen.getAllByRole('alert')[1];
      expect(inWindow).toHaveTextContent('讀不到作品清單');
      expect(inWindow).toHaveTextContent('存放作品的檔案已經損壞');
      expect(container.parentElement).not.toHaveTextContent(/還沒有任何一本書|還沒有書/);

      broken.clear();
      fireEvent.click(within(inWindow).getByRole('button', { name: '重新讀取' }));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(screen.getAllByText(book).length).toBeGreaterThan(1);
    });
  });

  describe('讀不到清單和建立新書是兩件事', () => {
    const NEW_BOOK = { name: '新書', description: '', type: 'blank' as const, settings: {} };
    const create = async (store: ReturnType<typeof renderWithProviders>['store']) => {
      await act(async () => { await store.dispatch(createProject(NEW_BOOK)); });
    };

    it('清單讀不到時建立了一本，不會變成只有這一本', async () => {
      broken.add('get_all_projects');
      answer('create_project', () => 'p1');
      const { store } = renderWithProviders(<Dashboard />);
      await screen.findByRole('alert');
      await create(store);
      expect(await screen.findByRole('alert')).toHaveTextContent('讀不到作品清單');
      expect(figure('總專案數')).toBe('—');
    });

    it('建立失敗不會說成清單讀不到', async () => {
      broken.add('create_project');
      answer('create_project', () => 'p1');
      const { store } = renderWithProviders(<Dashboard />);
      await screen.findByText('霧港');
      await create(store);
      await waitFor(() => expect(figure('總專案數')).toBe('2'));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it.each(['英靈召喚', '幻想具現'])('「%s」重新讀取還沒回來時，不先說沒有書', async entry => {
    broken.add('get_all_projects');
    renderWithProviders(<Dashboard />);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByText(entry));
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));

    let reply = (_: unknown[]) => {};
    mockTauriCommand('get_all_projects', () => new Promise(resolve => { reply = resolve; }));
    fireEvent.click(within(screen.getAllByRole('alert')[1]).getByRole('button', { name: '重新讀取' }));
    await screen.findByText('載入專案中...');
    expect(screen.queryByText(/還沒有任何一本書|還沒有書/)).not.toBeInTheDocument();
    await act(async () => reply([]));
    expect(await screen.findByText(/還沒有任何一本書|還沒有書/)).toBeInTheDocument();
  });

  it('真的一本都沒有時，照樣請人建立新書', async () => {
    answer('get_all_projects', () => []);
    renderWithProviders(<Dashboard />);
    fireEvent.click(await screen.findByText('英靈召喚'));
    expect(await screen.findByText('還沒有任何一本書。')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('最後一本刪掉之後，總覽的數字跟著歸零', async () => {
    const { store } = renderWithProviders(<Dashboard />);
    await waitFor(() => expect(figures()).toEqual(['2', '2', '0', '0.0%']));
    mockTauriCommand('get_all_projects', () => []);
    await act(async () => { await store.dispatch(fetchProjects()); });
    await waitFor(() => expect(figures()).toEqual(['0', '0', '0', '0.0%']));
  });

  describe('寫作編輯器', () => {
    const open = () => renderWithProviders(
      <Routes>
        <Route path="/project/:id" element={<ProjectEditor />} />
        <Route path="/" element={<p>總覽頁</p>} />
      </Routes>,
      { initialEntries: ['/project/p1'] },
    );

    it.each(['get_chapters_by_project_id', 'get_project_by_id'])(
      '%s 失敗時停在原地說明原因，不說沒有章節或專案不存在', async command => {
        jest.useFakeTimers({ advanceTimers: true });
        try {
          broken.add(command);
          open();

          const alert = await screen.findByRole('alert');
          expect(alert).toHaveTextContent('讀不到這本書');
          expect(alert).toHaveTextContent('存放作品的檔案已經損壞');
          await jest.advanceTimersByTimeAsync(10_000);
          expect(screen.getByRole('alert')).toBeInTheDocument();
          expect(screen.queryByText(/還沒有任何章節|專案不存在|共 0 章節/)).not.toBeInTheDocument();

          broken.clear();
          fireEvent.click(screen.getByRole('button', { name: '重新讀取' }));
          expect((await screen.findAllByText('燈塔')).length).toBeGreaterThan(0);
          expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        } finally {
          jest.useRealTimers();
        }
      });

    it('已經換到另一本時，上一本晚到的失敗不會蓋過來', async () => {
      let failSlowly: (() => void) | undefined;
      mockTauriCommand('get_project_by_id', args => args?.id === 'p1'
        ? new Promise((_, reject) => { failSlowly = () => reject(new Error(MALFORMED)); })
        : createMockTauriProject({ id: 'p2', name: '空島' }));
      renderWithProviders(
        <>
          <Link to="/project/p2">打開空島</Link>
          <Routes><Route path="/project/:id" element={<ProjectEditor />} /></Routes>
        </>,
        { initialEntries: ['/project/p1'] },
      );
      await waitFor(() => expect(failSlowly).toBeDefined());
      fireEvent.click(screen.getByText('打開空島'));
      expect((await screen.findAllByText('燈塔')).length).toBeGreaterThan(0);

      await act(async () => failSlowly?.());
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('可以自己回專案總覽', async () => {
      broken.add('get_chapters_by_project_id');
      open();
      fireEvent.click(await screen.findByRole('button', { name: '回專案總覽' }));
      expect(await screen.findByText('總覽頁')).toBeInTheDocument();
    });
  });

  it('章節管理說得出原因', async () => {
    broken.add('get_chapters_by_project_id');
    renderWithProviders(
      <Routes><Route path="/chapter-status/:projectId" element={<ChapterStatusPage />} /></Routes>,
      { initialEntries: ['/chapter-status/p1'] },
    );
    expect(await screen.findByText(/存放作品的檔案已經損壞/)).toBeInTheDocument();
  });
});
