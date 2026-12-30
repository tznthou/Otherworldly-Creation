import type { Character } from '../api/models';

export type SceneType = 'portrait' | 'interaction' | 'scene';
export type ArtStyle = 'none' | 'anime' | 'realistic' | 'fantasy' | 'watercolor' | 'digital_art';
export type ColorMode = 'color' | 'manga' | 'sketch';

type Portrayed = Pick<Character, 'name' | 'age' | 'gender' | 'appearance' | 'personality'>;

const SCENES: Record<SceneType, { min: number; max: number; words: string }> = {
  portrait: { min: 1, max: 1, words: 'portrait, close-up' },
  interaction: { min: 2, max: 4, words: 'character interaction' },
  scene: { min: 0, max: 6, words: 'full scene, detailed environment' },
};

const STYLES: Record<ArtStyle, string> = {
  none: '',
  anime: 'anime style illustration',
  realistic: 'photorealistic, highly detailed',
  fantasy: 'fantasy art, magical atmosphere',
  watercolor: 'watercolor painting, soft colors',
  digital_art: 'digital art, detailed illustration',
};

const COLORS: Record<ColorMode, string> = {
  color: '',
  manga: 'black and white manga, line art, screentone',
  sketch: 'grayscale pencil sketch, soft shading',
};

/** 角色數量不適合這種場景時說明原因，適合就是 null */
export function sceneProblem(sceneType: SceneType, characterCount: number): string | null {
  const { min, max } = SCENES[sceneType];
  if (characterCount < min) return `至少要選 ${min} 個角色`;
  if (characterCount > max) return `最多 ${max} 個角色`;
  return null;
}

/** 只帶畫得出來的資料。背景故事畫不出來，沒有必要交給外部服務 */
function describeCharacter({ name, age, gender, appearance, personality }: Portrayed): string {
  const details = [
    gender,
    age ? `${age} 歲` : '',
    appearance && `外貌：${appearance}`,
    personality && `個性：${personality}`,
  ].filter(Boolean);
  return details.length > 0 ? `${name}（${details.join('；')}）` : name;
}

export function buildImagePrompt({ description, characters, sceneType, artStyle, colorMode }: {
  description: string;
  characters: Portrayed[];
  sceneType: SceneType;
  artStyle: ArtStyle;
  colorMode: ColorMode;
}): string {
  const cast = characters.map(describeCharacter);
  return [
    description.trim(),
    cast.length > 0 ? `角色：\n${cast.join('\n')}` : '',
    [SCENES[sceneType].words, STYLES[artStyle], COLORS[colorMode]].filter(Boolean).join(', '),
  ].filter(Boolean).join('\n\n');
}

export const translationRequest = (description: string): string =>
  `把下面這段插畫描述翻成給 AI 繪圖用的英文提示詞。保留所有細節，不要加入原文沒有的東西。只回覆英文提示詞本身，不要解釋。\n\n${description.trim()}`;
