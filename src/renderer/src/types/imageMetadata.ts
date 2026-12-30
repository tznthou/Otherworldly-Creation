

/** 圖片命名規則配置 */
export interface ImageNamingConfig {
  template: string;                     // 命名模板，如: "{project}_{chapter}_{category}_{order}"
  includeTimestamp: boolean;            // 是否包含時間戳
  includeChapterInfo: boolean;          // 是否包含章節資訊
  includeCharacterInfo: boolean;        // 是否包含角色資訊
  customPrefix?: string;                // 自訂前綴
  customSuffix?: string;                // 自訂後綴
  maxLength: number;                    // 檔名最大長度
  sanitizeSpecialChars: boolean;        // 是否清理特殊字元
}