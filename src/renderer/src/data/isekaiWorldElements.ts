// 異世界模板的詳細世界觀要素定義
import { WorldSetting, MagicSystem, LevelSystem } from '../types/template';

// 等級系統詳細定義
export const isekaiLevelSystem: LevelSystem = {
  type: '數值成長系統',
  maxLevel: 100,
  attributes: [
    '力量 (STR)',
    '敏捷 (AGI)', 
    '智力 (INT)',
    '體力 (VIT)',
    '魔力 (MP)',
    '幸運 (LUK)'
  ],
  skills: [
    '劍術',
    '魔法',
    '弓術',
    '盜賊技能',
    '鍛造',
    '煉金術',
    '料理',
    '語言理解',
    '鑑定',
    '治療'
  ]
};

// 魔法系統詳細定義
export const isekaiMagicSystem: MagicSystem = {
  type: '元素魔法系統',
  rules: [
    '魔力來源於個人的魔力值 (MP)',
    '需要詠唱咒語或手勢來發動',
    '魔法有屬性相剋關係',
    '魔力會隨使用而消耗，需要休息恢復',
    '魔法威力與智力和魔力值相關',
    '高級魔法需要更長的詠唱時間'
  ],
  limitations: [
    '魔力有限，過度使用會導致魔力枯竭',
    '某些強大魔法需要特殊道具或材料',
    '魔法抗性可以減少魔法傷害',
    '詠唱時間限制了戰鬥中的應用',
    '環境因素會影響魔法效果',
    '某些魔法有使用次數限制'
  ],
  schools: [
    '火系魔法 - 攻擊性強，適合戰鬥',
    '水系魔法 - 治療和防禦為主',
    '風系魔法 - 速度和範圍攻擊',
    '土系魔法 - 防禦和建築',
    '光系魔法 - 治療和淨化',
    '暗系魔法 - 詛咒和召喚',
    '無屬性魔法 - 萬能但威力較低'
  ]
};

// 異世界地理環境
export const isekaiGeography = {
  continentName: '阿爾卡迪亞大陸',
  majorRegions: [
    '人類王國 - 中央平原地帶',
    '精靈森林 - 西部森林區域',
    '矮人山脈 - 北部山區',
    '獸人草原 - 東部草原',
    '魔族領域 - 南部黑暗地帶',
    '龍族聖地 - 遠古龍族居住地'
  ],
  dangerousAreas: [
    '魔境 - 魔物聚集地',
    '迷宮 - 地下城',
    '禁忌森林 - 危險的深林',
    '死亡沙漠 - 極端環境',
    '魔王城 - 最終目標地點'
  ],
  importantCities: [
    '王都 - 政治中心',
    '商業都市 - 貿易中心',
    '學園都市 - 教育中心',
    '港口都市 - 交通樞紐',
    '要塞都市 - 軍事重鎮'
  ]
};

// 完整的異世界世界觀設定
export const enhancedIsekaiWorldSetting: WorldSetting = {
  era: '中世紀奇幻時代',
  technology: '魔法與劍的世界，少量煉金術科技',
  society: '王國制度，多種族共存，階級分明',
  specialElements: [
    '等級系統與數值成長',
    '元素魔法系統',
    '轉生者特權',
    '冒險者公會制度',
    '魔物討伐與迷宮探索',
    '多種族文化交流',
    '神明與信仰系統',
    '煉金術與魔法道具',
    '狀態視窗與技能樹',
    '魔王與勇者傳說'
  ],
  geography: `${isekaiGeography.continentName}是一個廣闊的大陸，包含${isekaiGeography.majorRegions.length}個主要區域。中央是人類王國，周圍分布著不同種族的領域。`,
  culture: '多元種族文化融合，以人類文化為主體，融入精靈的自然崇拜、矮人的工匠精神、獸人的戰士文化',
  magic: isekaiMagicSystem,
  levelSystem: isekaiLevelSystem
};