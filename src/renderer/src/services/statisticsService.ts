import { api } from '../api';
import type { Chapter } from '../api/models';
import { countWords, plainText } from '../utils/wordCount';
import { chapterStatusService } from './chapterStatusService';

export interface BookStatistics {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  chapters: number;
  completed: number;
  words: number;
  characters: number;
}

export interface ChapterSummary {
  id: string;
  title: string;
  book: string;
  words: number;
  updatedAt: Date;
}

export interface Statistics {
  books: BookStatistics[];
  longest: ChapterSummary | null;
  recent: ChapterSummary[];
}

const RECENT_COUNT = 10;

/** 只算得出現在有多少，沒有記錄每天寫了多少。讀不到就往外丟，不能當成零 */
export async function loadStatistics(): Promise<Statistics> {
  const projects = await api.projects.getAll();
  const all: ChapterSummary[] = [];
  const books = await Promise.all(projects.map(async (project): Promise<BookStatistics> => {
    const [chapters, characters] = await Promise.all([
      api.chapters.getByProjectId(project.id),
      api.characters.getByProjectId(project.id),
    ]);
    const summaries = chapters.map((chapter: Chapter): ChapterSummary => ({
      id: chapter.id,
      title: chapter.title,
      book: project.name,
      words: countWords(plainText(chapter.content)),
      updatedAt: new Date(chapter.updatedAt),
    }));
    all.push(...summaries);
    return {
      id: project.id,
      name: project.name,
      createdAt: new Date(project.createdAt),
      updatedAt: new Date(Math.max(Date.parse(project.updatedAt), ...summaries.map(c => c.updatedAt.getTime()))),
      chapters: chapters.length,
      completed: chapterStatusService.calculateCompletedCount(chapters),
      words: summaries.reduce((sum, chapter) => sum + chapter.words, 0),
      characters: characters.length,
    };
  }));

  return {
    books: books.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()),
    longest: all.reduce<ChapterSummary | null>((top, c) => (c.words > (top?.words ?? 0) ? c : top), null),
    recent: all.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, RECENT_COUNT),
  };
}
