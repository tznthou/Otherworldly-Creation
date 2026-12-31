import { nanoid } from '@reduxjs/toolkit';
import { defaultTemplates } from '../data/defaultTemplates';
import { api } from '../api';
import { createLogger } from '../utils/logger';
import { templateCharacterService } from './templateCharacterService';
import type { NovelTemplate } from '../types/template';

const log = createLogger('templateService');

type NewTemplate = Omit<NovelTemplate, 'id' | 'createdAt' | 'updatedAt'>;

const NO_GUIDELINES = { tone: '', style: '', pacing: '', themes: [], commonTropes: [], avoidances: [] };

/** 匯入的 JSON 可能少幾欄，補成空的，畫面才打得開 */
export const fillGaps = (template: NewTemplate): NewTemplate => ({
  ...template,
  version: template.version || '1.0.0',
  worldSetting: { ...template.worldSetting, specialElements: template.worldSetting?.specialElements ?? [] },
  characterArchetypes: (template.characterArchetypes ?? []).map(archetype => ({
    ...archetype,
    commonTraits: archetype.commonTraits ?? [],
    typicalRoles: archetype.typicalRoles ?? [],
    tags: archetype.tags ?? [],
  })),
  plotFramework: template.plotFramework ?? [],
  writingGuidelines: { ...NO_GUIDELINES, ...template.writingGuidelines },
});

const missingParts = ({ name, type, description, worldSetting }: NewTemplate): string[] =>
  Object.entries({
    模板名稱: name,
    模板類型: type,
    模板描述: description,
    時代背景: worldSetting?.era,
    科技水平: worldSetting?.technology,
    社會結構: worldSetting?.society,
  }).filter(([, value]) => !value?.trim()).map(([label]) => label);

export class TemplateService {
  private readonly templates = new Map(defaultTemplates.map(template => [template.id, template]));
  private loading: Promise<void> | null = null;

  /** 讀不到之前存的就不能改，不然存回去會把它們蓋掉 */
  private load(): Promise<void> {
    return (this.loading ??= api.templates.getSaved().then(
      saved => {
        saved?.custom.forEach(template => this.templates.set(template.id, template));
        saved?.disabled.forEach(id => {
          const template = this.templates.get(id);
          if (template) this.templates.set(id, { ...template, isActive: false });
        });
      },
      error => {
        this.loading = null;
        throw error;
      },
    ));
  }

  /** 存不進去就改回來，畫面和資料庫才會一致 */
  private async change(id: string, next?: NovelTemplate): Promise<void> {
    const put = (template?: NovelTemplate) => (template ? this.templates.set(id, template) : this.templates.delete(id));
    const before = this.templates.get(id);
    put(next);
    const all = [...this.templates.values()];
    try {
      await api.templates.save({
        custom: all.filter(template => template.isCustom),
        disabled: all.filter(template => !template.isCustom && template.isActive === false).map(template => template.id),
      });
    } catch (error) {
      put(before);
      throw error;
    }
  }

  private async find(id: string): Promise<NovelTemplate> {
    await this.load();
    const template = this.templates.get(id);
    if (!template) throw new Error('找不到這個模板');
    return template;
  }

  async getAllTemplates(): Promise<NovelTemplate[]> {
    await this.load();
    return [...this.templates.values()];
  }

  async createCustomTemplate(data: NewTemplate): Promise<NovelTemplate> {
    await this.load();
    const missing = missingParts(data);
    if (missing.length > 0) throw new Error(`還缺少${missing.join('、')}`);

    const now = new Date().toISOString();
    const template: NovelTemplate = {
      ...fillGaps(data),
      id: `custom-${nanoid()}`,
      createdAt: now,
      updatedAt: now,
      isCustom: true,
      isActive: true,
    };
    await this.change(template.id, template);
    return template;
  }

  async cloneTemplate(id: string, name: string): Promise<NovelTemplate> {
    return this.createCustomTemplate({ ...(await this.find(id)), name });
  }

  async setActive(id: string, isActive: boolean): Promise<NovelTemplate> {
    const template = { ...(await this.find(id)), isActive };
    await this.change(id, template);
    return template;
  }

  async deleteTemplate(id: string): Promise<void> {
    if (!(await this.find(id)).isCustom) throw new Error('內建模板不能刪除');
    await this.change(id);
  }

  /** 把模板的角色放進已經建好的專案，回傳沒建成的項目 */
  async addCharacters(templateId: string, projectId: string): Promise<string[]> {
    await this.load().catch(error => log.warn('讀不到模板有沒有停用，照內建的用', error));
    const template = this.templates.get(templateId);
    if (!template || template.isActive === false) return [];

    const { characters, problems } = await templateCharacterService.createCharactersFromTemplate(template, projectId);
    return [...problems, ...(await templateCharacterService.establishCharacterRelationships(characters, template))];
  }
}

export const templateService = new TemplateService();
