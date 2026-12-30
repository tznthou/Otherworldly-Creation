/**
 * 風格模板系統類型定義
 */

// 風格類別
export type StyleCategory = 'anime' | 'realistic' | 'fantasy' | 'watercolor' | 'digital_art' | 'custom';

// 預設風格模板介面
export interface StyleTemplate {
  id: string;
  name: string;
  category: StyleCategory;
  description: string;
  preview?: string; // 預覽圖像 URL
  isBuiltIn: boolean; // 是否為內建模板
  createdAt: string;
  updatedAt: string;
  
  // 風格參數
  parameters: {
    // Pollinations 相關設定
    pollinationsStyle?: 'anime' | 'realistic' | 'fantasy' | 'watercolor' | 'digital_art';
    pollinationsModel?: 'flux' | 'gptimage' | 'kontext' | 'sdxl';
    
    // 通用圖像設定
    width?: number;
    height?: number;
    aspectRatio?: 'square' | 'portrait' | 'landscape' | '16:9' | '9:16' | '4:3' | '3:4';
    quality?: number; // 1-100
    
    // 風格關鍵字
    positivePrompts: string[]; // 正面提示詞
    negativePrompts: string[]; // 負面提示詞
    
    // 進階設定
    colorPalette?: string[]; // 顏色調色盤 (hex colors)
    mood?: string; // 情緒描述
    lighting?: string; // 光照風格
    composition?: string; // 構圖風格
  };
  
  // 使用統計
  usage: {
    count: number; // 使用次數
    lastUsed?: string; // 最後使用時間
    rating?: number; // 用戶評分 (1-5)
  };
  
  // 標籤和分類
  tags: string[];
  
  // 兼容性
  supportedProviders: ('pollinations' | 'imagen' | 'gemini-free' | 'gemini-paid')[];
}