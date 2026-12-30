import type { Descendant } from 'slate';
import api from '../api';
import type { Chapter, Character, Project } from '../api/models';
import { createLogger } from '../utils/logger';

const log = createLogger('oldBackup');

interface OldBackup {
  projects: Project[];
  chapters: Chapter[];
  characters: Character[];
}

export interface ImportResult {
  added: string[];
  failed: Array<{ name: string; reason: string }>;
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? value : []);

export function readOldBackup(text: string): OldBackup | null {
  try {
    const data = JSON.parse(text)?.data;
    if (!Array.isArray(data?.projects) || data.projects.length === 0) return null;
    return { projects: data.projects, chapters: list(data.chapters), characters: list(data.characters) };
  } catch {
    return null;
  }
}

/** 稿子可能是節點陣列、節點陣列的 JSON 字串，或純文字 */
const manuscript = (content: unknown): Descendant[] => {
  if (Array.isArray(content)) return content;
  if (typeof content !== 'string') return [];
  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) return parsed;
  } catch { /* 純文字 */ }
  return content.split('\n').map(text => ({ type: 'paragraph' as const, children: [{ text }] }));
};

async function addBook(projectId: string, project: Project, backup: OldBackup): Promise<void> {
  const chapters = backup.chapters
    .filter(chapter => chapter.projectId === project.id)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const chapter of chapters) {
    const id = await api.chapters.create({ ...chapter, projectId, content: manuscript(chapter.content) });
    if (chapter.metadata) await api.chapters.update({ id, metadata: chapter.metadata });
  }

  const people = backup.characters.filter(character => character.projectId === project.id);
  const newIds = new Map<string, string>();
  for (const { relationships: _oldIds, ...person } of people) {
    newIds.set(person.id, await api.characters.create({ ...person, projectId }));
  }
  for (const person of people) {
    for (const relation of person.relationships ?? []) {
      const from = newIds.get(person.id);
      const to = newIds.get(relation.targetId);
      if (!from || !to || from === to) continue;
      await api.characters.createRelationship({
        fromCharacterId: from, toCharacterId: to, relationshipType: relation.type, description: relation.description,
      });
    }
  }
}

/** 一律當成新書加進來，不碰書庫裡現有的書。某一本中途失敗就收掉那本，不留半本 */
export async function importOldBackup(backup: OldBackup): Promise<ImportResult> {
  const result: ImportResult = { added: [], failed: [] };
  for (const project of backup.projects) {
    let projectId: string | null = null;
    try {
      projectId = await api.projects.create(project);
      await addBook(projectId, project, backup);
      result.added.push(project.name);
    } catch (error) {
      if (projectId) await api.projects.delete(projectId).catch(e => log.error('半本書沒有收掉:', e));
      result.failed.push({ name: project.name, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}
