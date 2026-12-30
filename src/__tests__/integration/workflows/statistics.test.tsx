import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriChapter, createMockTauriProject, mockTauriCommand } from '../setup';
import Statistics from '../../../renderer/src/pages/Statistics/Statistics';

const paragraph = (text: string) => JSON.stringify([{ type: 'paragraph', children: [{ text }] }]);
const status = (value: string) => JSON.stringify({ status: value });

describe('創作統計', () => {
  it('讀不到資料時說出原因，不拿別的數字頂替', async () => {
    mockTauriCommand('get_all_projects', () => { throw new Error('database is locked'); });
    const { container } = renderWithProviders(<Statistics />);

    expect(await screen.findByText(/database is locked/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d+\s*字|分鐘|小時/);
    expect(screen.getByRole('button', { name: '重新讀取' })).toBeInTheDocument();
  });

  it('其中一本讀不到也一樣，不把它當成零', async () => {
    mockTauriCommand('get_all_projects', () => [createMockTauriProject()]);
    mockTauriCommand('get_chapters_by_project_id', () => { throw new Error('章節表損壞'); });
    renderWithProviders(<Statistics />);

    expect(await screen.findByText(/章節表損壞/)).toBeInTheDocument();
  });

  it('只列出真的算得出來的數字', async () => {
    mockTauriCommand('get_all_projects', () => [createMockTauriProject({ name: '霧港' })]);
    mockTauriCommand('get_chapters_by_project_id', () => [
      createMockTauriChapter({ id: 'a', title: '燈塔', content: paragraph('海上起霧了 hello world'), metadata: status('completed') }),
      createMockTauriChapter({ id: 'b', title: '碼頭', content: paragraph('船靠岸'), metadata: status('writing') }),
      createMockTauriChapter({ id: 'c', title: '巷口', content: paragraph('雨'), metadata: null }),
      createMockTauriChapter({ id: 'd', title: '井', content: paragraph('水'), metadata: status('completed') }),
    ]);
    const { container } = renderWithProviders(<Statistics />);

    expect(await screen.findByTestId('total-words')).toHaveTextContent('12');
    expect(screen.getByTestId('completed-chapters')).toHaveTextContent('2 / 4');
    expect(screen.getAllByText(/燈塔/).length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/寫作時間|每日|最高產/);

    fireEvent.click(screen.getByRole('button', { name: '各本書' }));
    expect(screen.getByText('霧港')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('沒有任何章節時，不會冒出活動紀錄', async () => {
    mockTauriCommand('get_all_projects', () => [createMockTauriProject()]);
    mockTauriCommand('get_chapters_by_project_id', () => []);
    renderWithProviders(<Statistics />);

    expect(await screen.findByText('還沒有寫過章節')).toBeInTheDocument();
    expect(screen.getByTestId('total-words')).toHaveTextContent('0');
  });
});
