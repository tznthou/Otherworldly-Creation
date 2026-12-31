import { useState } from 'react';
import { useAppDispatch } from './redux';
import { createProject } from '../store/slices/projectsSlice';
import { NovelTemplate } from '../types/template';
import api from '../api';
import { describeBook } from '../utils/newBook';

export interface TemplateApplicationOptions {
  projectName: string;
  projectDescription?: string;
  applyWorldSetting: boolean;
  createCharacters: boolean;
  selectedArchetypes: string[]; // 選中的角色原型 ID
}

export const useTemplateApplication = () => {
  const dispatch = useAppDispatch();
  const [isApplying, setIsApplying] = useState(false);

  /** 專案沒建成會丟出原因；專案建好之後才失敗的放在 problems */
  const applyTemplateToProject = async (template: NovelTemplate, options: TemplateApplicationOptions) => {
    setIsApplying(true);
    const problems: string[] = [];
    const attempt = async (what: string, work: () => Promise<unknown>) => {
      try {
        await work();
      } catch (error) {
        problems.push(`${what}：${(error as Error).message}`);
      }
    };

    try {
      const { era, technology, society, specialElements } = template.worldSetting;
      const { id: projectId } = await dispatch(createProject({
        name: options.projectName,
        type: template.type,
        description: describeBook(options.projectDescription || template.description, options.applyWorldSetting ? [
          ['時代背景', era],
          ['科技水平', technology],
          ['社會結構', society],
          ['特殊元素', specialElements.join('、')],
        ] : []),
        novelLength: 'medium',
        settings: {},
      })).unwrap();

      const archetypes = options.createCharacters
        ? template.characterArchetypes.filter((_, index) => options.selectedArchetypes.includes(String(index)))
        : [];
      for (const archetype of archetypes) {
        await attempt(`角色「${archetype.name}」`, () => api.characters.create({
          projectId,
          name: archetype.name,
          background: archetype.description,
          personality: archetype.personality,
          appearance: archetype.appearance || '',
          age: archetype.suggestedAge ? Math.round((archetype.suggestedAge.min + archetype.suggestedAge.max) / 2) : undefined,
          gender: archetype.suggestedGender?.[0] || '未設定',
          archetype: archetype.name
        }));
      }

      const opening = template.sampleContent?.opening;
      if (opening) {
        await attempt('第一章', () => api.chapters.create({
          projectId,
          title: '第一章：開始的故事',
          content: [{ type: 'paragraph' as const, children: [{ text: opening }] }],
          order: 1
        }));
      }

      return { projectId, problems };
    } finally {
      setIsApplying(false);
    }
  };

  return { applyTemplateToProject, isApplying };
};

export default useTemplateApplication;
