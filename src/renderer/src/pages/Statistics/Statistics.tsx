import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookStatistics, loadStatistics, Statistics as Numbers } from '../../services/statisticsService';
import { createLogger } from '../../utils/logger';

const log = createLogger('Statistics');

const CARD = 'bg-bg-light border border-warm-gold/20 rounded-lg p-6';

const day = (date: Date) => date.toLocaleDateString('zh-TW');
const sum = (books: BookStatistics[], key: 'chapters' | 'completed' | 'words' | 'characters') =>
  books.reduce((total, book) => total + book[key], 0);

const Figure: React.FC<{ label: string; value: string; testId?: string }> = ({ label, value, testId }) => (
  <div className="text-center">
    <div className="text-2xl font-bold text-warm-gold" data-testid={testId}>{value}</div>
    <div className="text-sm text-text-secondary mt-1">{label}</div>
  </div>
);

const Overview: React.FC<{ numbers: Numbers }> = ({ numbers: { books, longest, recent } }) => (
  <div className="space-y-6">
    <div className={`${CARD} grid grid-cols-2 lg:grid-cols-4 gap-6`}>
      <Figure label="作品" value={books.length.toLocaleString()} />
      <Figure label="已完成／全部章節" value={`${sum(books, 'completed')} / ${sum(books, 'chapters')}`} testId="completed-chapters" />
      <Figure label="總字數" value={sum(books, 'words').toLocaleString()} testId="total-words" />
      <Figure label="角色" value={sum(books, 'characters').toLocaleString()} />
    </div>

    {longest && (
      <div className={CARD}>
        <h2 className="text-lg font-serif-tc text-warm-gold mb-2">最長的一章</h2>
        <p className="text-text-primary">
          《{longest.book}》{longest.title}
          <span className="text-text-secondary ml-3">{longest.words.toLocaleString()} 字</span>
        </p>
      </div>
    )}

    <div className={CARD}>
      <h2 className="text-lg font-serif-tc text-warm-gold mb-2">最近修改的章節</h2>
      {recent.length === 0 ? (
        <p className="text-text-secondary">還沒有寫過章節</p>
      ) : (
        <ul className="divide-y divide-warm-gold/10">
          {recent.map(chapter => (
            <li key={chapter.id} className="py-3 flex items-baseline justify-between gap-4">
              <span className="text-text-primary">《{chapter.book}》{chapter.title}</span>
              <span className="text-sm text-text-secondary whitespace-nowrap">
                {day(chapter.updatedAt)}，全章 {chapter.words.toLocaleString()} 字
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  </div>
);

const Books: React.FC<{ books: BookStatistics[] }> = ({ books }) => (
  books.length === 0 ? <p className="text-text-secondary">還沒有作品</p> : (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {books.map(book => {
        const progress = book.chapters === 0 ? 0 : Math.round((book.completed / book.chapters) * 100);
        return (
          <div key={book.id} className={CARD}>
            <div className="flex justify-between items-start mb-4">
              <div>
                <h2 className="text-lg font-serif-tc text-text-primary">{book.name}</h2>
                <p className="text-sm text-text-secondary mt-1">
                  {day(book.createdAt)} 建立，{day(book.updatedAt)} 最後修改
                </p>
              </div>
              <div className="text-right">
                <div className="text-sm text-text-secondary">標為完成</div>
                <div className="text-lg font-bold text-warm-gold">{progress}%</div>
              </div>
            </div>
            <div className="w-full bg-bg-dark rounded-full h-2 mb-4 overflow-hidden">
              <div className="bg-warm-gold h-2 rounded-full" style={{ width: `${progress}%` }} />
            </div>
            <div className="grid grid-cols-3 gap-4">
              <Figure label="章節" value={book.chapters.toLocaleString()} />
              <Figure label="字數" value={book.words.toLocaleString()} />
              <Figure label="角色" value={book.characters.toLocaleString()} />
            </div>
          </div>
        );
      })}
    </div>
  )
);

const TABS = [{ id: 'overview', label: '總覽' }, { id: 'books', label: '各本書' }] as const;

const Statistics: React.FC = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('overview');
  const [numbers, setNumbers] = useState<Numbers | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    setNumbers(null);
    loadStatistics().then(setNumbers).catch(error => {
      log.error('統計讀不到:', error);
      setFailure(error instanceof Error ? error.message : String(error));
    });
  }, []);

  useEffect(load, [load]);

  return (
    <div className="p-8 h-full overflow-y-auto">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-3xl font-serif-tc text-warm-gold">創作統計</h1>
        <button onClick={() => navigate('/')} className="btn-secondary text-sm">返回首頁</button>
      </div>

      <nav className="mb-8 flex space-x-8">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-current={tab === id}
            className={`pb-3 border-b-2 font-medium transition-colors ${
              tab === id ? 'border-warm-gold text-warm-gold' : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {failure !== null && (
        <div role="alert" className={CARD}>
          <p className="text-red-400 mb-4">統計讀不到：{failure}</p>
          <button onClick={load} className="btn-secondary text-sm">重新讀取</button>
        </div>
      )}
      {failure === null && !numbers && <p className="text-text-secondary">讀取中…</p>}
      {numbers && (tab === 'overview' ? <Overview numbers={numbers} /> : <Books books={numbers.books} />)}
    </div>
  );
};

export default Statistics;
