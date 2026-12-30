import { api } from './tauri';
import { createLogger } from '../utils/logger';

// 創建模組專用 logger
const log = createLogger('illustration');

export interface IllustrationGenerationParams {
  prompt: string;
  width?: number;
  height?: number;
  model?: string;
  seed?: number;
  enhance?: boolean;
  style?: string;
  projectId?: string;
  characterId?: string;
  [key: string]: unknown;
}

export interface ConfirmationResponse {
  success: boolean;
  confirmed_count: number;
  message: string;
}

export interface RenameRequest {
  id: string;
  new_name: string;
}

export interface RenameResponse {
  id: string;
  old_name: string;
  new_name: string;
  success: boolean;
  error?: string;
}

export interface BatchRenameResponse {
  results: RenameResponse[];
  success_count: number;
  failure_count: number;
}

export const illustrationAPI = {
  /**
   * Gemini 插畫生成
   */
  generateGeminiIllustration: async (params: IllustrationGenerationParams & {
    provider: string;
    apiKey: string;
  }) => {
    log.debug('🎨 [API] 生成 Gemini 圖片:', params);
    
    const result = await api.invoke('generate_gemini_illustration', {
      prompt: params.prompt,
      provider: params.provider,
      apiKey: params.apiKey,
      width: params.width,
      height: params.height,
      projectId: params.projectId,
      characterId: params.characterId,
      style: params.style,
    });
    
    log.debug('✅ [API] Gemini 圖片生成完成:', result);
    
    return result;
  },

  /**
   * 確認圖片：將選中的圖片標記為已確認
   */
  confirm: async (imageIds: string[]): Promise<ConfirmationResponse> => {
    log.debug('✅ [API] 確認圖片:', imageIds);
    
    if (imageIds.length === 0) {
      throw new Error('沒有選中的圖片');
    }
    
    const result = await api.invoke<ConfirmationResponse>('confirm_illustrations', {
      imageIds
    });
    
    log.debug('✅ [API] 圖片確認完成:', result);
    
    return result;
  },

  /**
   * 批次重命名插畫
   */
  batchRename: async (operations: RenameRequest[]): Promise<BatchRenameResponse> => {
    log.debug('🏷️ [API] 批次重命名插畫:', operations);
    
    if (operations.length === 0) {
      throw new Error('沒有重命名操作');
    }
    
    const result = await api.invoke<{success: boolean; data: BatchRenameResponse}>('batch_rename_illustrations', {
      operations
    });
    
    if (!result.success) {
      throw new Error('批次重命名失敗');
    }
    
    log.debug('✅ [API] 批次重命名完成:', result.data);
    return result.data;
  }
};