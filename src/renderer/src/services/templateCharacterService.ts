// 模板角色原型創建服務
import { CharacterArchetypeTemplate, NovelTemplate } from '../types/template';
import { Character, CharacterFormData } from '../types/character';
import { api } from '../api';
import { createLogger } from '../utils/logger';

const log = createLogger('templateCharacterService');

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class TemplateCharacterService {

  /** 一個角色沒建成，其他的照樣建；沒建成的連同原因放進 problems */
  async createCharactersFromTemplate(
    template: NovelTemplate,
    projectId: string
  ): Promise<{ characters: Character[]; problems: string[] }> {
    const characters: Character[] = [];
    const problems: string[] = [];
    for (const archetype of template.characterArchetypes) {
      try {
        characters.push(await this.createCharacterFromArchetype(archetype, projectId, template));
      } catch (error) {
        log.error(`創建角色「${archetype.name}」失敗:`, error);
        problems.push(`角色「${archetype.name}」：${reasonOf(error)}`);
      }
    }
    return { characters, problems };
  }

  /**
   * 從單個角色原型創建角色
   */
  private async createCharacterFromArchetype(
    archetype: CharacterArchetypeTemplate,
    projectId: string,
    template: NovelTemplate
  ): Promise<Character> {
    // 構建角色資料
    const characterData: CharacterFormData = {
      name: archetype.name,
      archetype: archetype.name,
      age: this.generateAgeFromArchetype(archetype),
      gender: this.selectGenderFromArchetype(archetype),
      appearance: archetype.appearance || this.generateAppearanceFromArchetype(archetype, template),
      personality: archetype.personality,
      background: archetype.background || this.generateBackgroundFromArchetype(archetype, template),
      relationships: [] // 初始沒有關係，後續可以建立
    };

    // 驗證角色資料
    this.validateCharacterData(characterData);

    const id = await api.characters.create({ ...characterData, projectId });
    const now = new Date().toISOString();
    return { ...characterData, id, projectId, createdAt: now, updatedAt: now };
  }

  /**
   * 從原型生成年齡
   */
  private generateAgeFromArchetype(archetype: CharacterArchetypeTemplate): number | undefined {
    if (archetype.suggestedAge) {
      const { min, max } = archetype.suggestedAge;
      return Math.floor(Math.random() * (max - min + 1)) + min;
    }
    return undefined;
  }

  /**
   * 從原型選擇性別
   */
  private selectGenderFromArchetype(archetype: CharacterArchetypeTemplate): string {
    if (archetype.suggestedGender && archetype.suggestedGender.length > 0) {
      const randomIndex = Math.floor(Math.random() * archetype.suggestedGender.length);
      return archetype.suggestedGender[randomIndex];
    }
    return '';
  }

  /**
   * 從原型生成外觀描述
   */
  private generateAppearanceFromArchetype(
    archetype: CharacterArchetypeTemplate,
    template: NovelTemplate
  ): string {
    if (archetype.appearance) {
      return archetype.appearance;
    }

    // 根據模板類型和角色標籤生成基本外觀描述
    const baseDescriptions: Record<string, string[]> = {
      isekai: [
        '擁有現代人的氣質，在異世界顯得與眾不同',
        '眼神中透露著來自另一個世界的智慧',
        '穿著異世界的服裝，但保持著現代人的習慣'
      ],
      school: [
        '清爽的學生氣質，穿著整潔的校服',
        '青春洋溢的外表，充滿活力',
        '符合高中生年齡的可愛外貌'
      ],
      scifi: [
        '未來感的外表，可能有科技改造的痕跡',
        '精幹的外表，適應太空環境',
        '現代化的服裝和裝備'
      ],
      fantasy: [
        '帶有奇幻色彩的外表特徵',
        '符合種族特色的外貌',
        '古典奇幻風格的服裝'
      ]
    };

    const descriptions = baseDescriptions[template.type] || baseDescriptions.isekai;
    const randomIndex = Math.floor(Math.random() * descriptions.length);
    return descriptions[randomIndex];
  }

  /**
   * 從原型生成背景故事
   */
  private generateBackgroundFromArchetype(
    archetype: CharacterArchetypeTemplate,
    template: NovelTemplate
  ): string {
    if (archetype.background) {
      return archetype.background;
    }

    // 根據角色類型和模板生成基本背景
    const roleBasedBackgrounds: Record<string, string> = {
      '主角': `作為${template.name.replace('模板', '')}世界的主角，擁有特殊的命運和使命。`,
      '女主角': `在${template.name.replace('模板', '')}的世界中，是重要的女性角色，與主角有著特殊的關係。`,
      '夥伴': `主角的重要夥伴，在冒險中提供支援和友情。`,
      '導師': `經驗豐富的指導者，為主角提供知識和指導。`,
      '反派': `故事的對立角色，有著複雜的動機和目標。`
    };

    // 根據角色的典型角色來生成背景
    if (archetype.typicalRoles && archetype.typicalRoles.length > 0) {
      const primaryRole = archetype.typicalRoles[0];
      return roleBasedBackgrounds[primaryRole] || `${archetype.name}在故事中扮演重要角色。`;
    }

    return `${archetype.name}是${template.name.replace('模板', '')}世界中的重要角色。`;
  }

  /**
   * 驗證角色資料
   */
  private validateCharacterData(characterData: CharacterFormData): void {
    if (!characterData.name || characterData.name.trim().length === 0) {
      throw new Error('角色名稱不能為空');
    }

    if (characterData.name.length > 50) {
      throw new Error('角色名稱不能超過 50 個字符');
    }

    if (characterData.appearance && characterData.appearance.length > 500) {
      throw new Error('外觀描述不能超過 500 個字符');
    }

    if (characterData.personality && characterData.personality.length > 500) {
      throw new Error('性格描述不能超過 500 個字符');
    }

    if (characterData.background && characterData.background.length > 1000) {
      throw new Error('背景故事不能超過 1000 個字符');
    }

    if (characterData.age !== undefined && (characterData.age < 0 || characterData.age > 1000)) {
      throw new Error('年齡必須在 0-1000 之間');
    }
  }

  /** 回傳沒連上的關係與原因 */
  async establishCharacterRelationships(characters: Character[], template: NovelTemplate): Promise<string[]> {
    const withRole = (role: string) => characters.find(character =>
      template.characterArchetypes.some(archetype => archetype.name === character.archetype && archetype.typicalRoles.includes(role))
    );
    const problems: string[] = [];
    for (const pattern of this.getRelationshipPatterns(template.type)) {
      const source = withRole(pattern.sourceRole);
      const target = withRole(pattern.targetRole);
      if (!source || !target || source.id === target.id) continue;
      try {
        await api.characters.createRelationship({
          fromCharacterId: source.id,
          toCharacterId: target.id,
          relationshipType: pattern.relationType,
          description: pattern.description
        });
      } catch (error) {
        log.warn(`建立角色關係失敗: ${source.name} -> ${target.name}`, error);
        problems.push(`「${source.name}」和「${target.name}」的關係：${reasonOf(error)}`);
      }
    }
    return problems;
  }

  /**
   * 獲取不同模板類型的關係模式
   */
  private getRelationshipPatterns(templateType: string) {
    const patterns: Record<string, Array<{
      sourceRole: string;
      targetRole: string;
      relationType: string;
      description: string;
    }>> = {
      isekai: [
        {
          sourceRole: '主角',
          targetRole: '女主角',
          relationType: '戀人',
          description: '在異世界冒險中逐漸產生的感情'
        },
        {
          sourceRole: '主角',
          targetRole: '夥伴',
          relationType: '朋友',
          description: '一起冒險的可靠夥伴'
        },
        {
          sourceRole: '主角',
          targetRole: '導師',
          relationType: '師父',
          description: '指導主角成長的導師'
        }
      ],
      school: [
        {
          sourceRole: '主角',
          targetRole: '女主角',
          relationType: '戀人',
          description: '校園中的青春戀愛'
        },
        {
          sourceRole: '主角',
          targetRole: '青梅竹馬',
          relationType: '朋友',
          description: '從小一起長大的好朋友'
        }
      ],
      scifi: [
        {
          sourceRole: '主角',
          targetRole: '夥伴',
          relationType: '同事',
          description: '共同執行任務的戰友'
        }
      ],
      fantasy: [
        {
          sourceRole: '主角',
          targetRole: '導師',
          relationType: '師父',
          description: '傳授魔法和戰鬥技巧的導師'
        },
        {
          sourceRole: '主角',
          targetRole: '夥伴',
          relationType: '朋友',
          description: '冒險路上的忠實夥伴'
        }
      ]
    };

    return patterns[templateType] || patterns.isekai;
  }
}

// 創建單例實例
export const templateCharacterService = new TemplateCharacterService();