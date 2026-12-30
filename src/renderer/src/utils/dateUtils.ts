import { createLogger } from './logger';

// 創建模組專用 logger
const log = createLogger('dateUtils');

/**
 * 日期格式化工具函數
 */

/**
 * 安全地解析日期字串
 * @param dateInput - 日期輸入，可能是字串、Date 物件或時間戳
 * @returns 有效的 Date 物件，如果解析失敗則返回當前日期
 */
export function safeParseDate(dateInput: string | Date | number | undefined | null): Date {
  if (!dateInput) {
    return new Date();
  }

  // 如果已經是 Date 物件
  if (dateInput instanceof Date) {
    return isNaN(dateInput.getTime()) ? new Date() : dateInput;
  }

  // 如果是數字（時間戳）
  if (typeof dateInput === 'number') {
    const date = new Date(dateInput);
    return isNaN(date.getTime()) ? new Date() : date;
  }

  // 如果是字串
  if (typeof dateInput === 'string') {
    // 處理 ISO 8601 格式（Rust/Tauri 常用格式）
    // 例如: "2024-01-15T10:30:00.000Z" 或 "2024-01-15T10:30:00"
    let date = new Date(dateInput);
    
    // 如果直接解析失敗，嘗試其他格式
    if (isNaN(date.getTime())) {
      // 嘗試替換 T 為空格（某些資料庫格式）
      const normalizedDate = dateInput.replace('T', ' ').replace(/\.\d{3}Z?$/, '');
      date = new Date(normalizedDate);
    }

    // 如果還是失敗，返回當前日期
    return isNaN(date.getTime()) ? new Date() : date;
  }

  return new Date();
}

/**
 * 格式化日期時間為本地化字串
 * JavaScript 會自動將 UTC 時間轉換為用戶的本地時區
 * @param dateInput - 日期輸入
 * @param options - Intl.DateTimeFormatOptions 選項
 * @returns 格式化的日期時間字串
 */
export function formatDateTime(
  dateInput: string | Date | number | undefined | null,
  options: Intl.DateTimeFormatOptions = {}
): string {
  const date = safeParseDate(dateInput);
  
  try {
    // 使用 undefined 讓瀏覽器自動檢測用戶的語言和時區設定
    // JavaScript 會自動處理 UTC 到本地時區的轉換
    return date.toLocaleString(undefined, options);
  } catch (error) {
    log.error('DateTime formatting error:', error);
    return '無效日期時間';
  }
}