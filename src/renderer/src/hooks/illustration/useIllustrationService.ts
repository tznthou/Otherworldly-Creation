import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import type { RootState, AppDispatch } from '../../store/store';
import { setCurrentProvider } from '../../store/slices/visualCreationSlice';
import { api } from '../../api';
import { createLogger } from '../../utils/logger';

// 創建模組專用 logger
const log = createLogger('useIllustrationService');

// 向後兼容的插圖服務提供者類型
export type IllustrationProvider =
  | 'pollinations'          // 免費，無需 API Key
  | 'gemini'               // Gemini API (免費/付費額度)
  | 'openrouter';          // OpenRouter API (用於 Gemini 2.5 Flash Image Preview)
export type PollinationsModel = 'flux' | 'gptimage' | 'kontext' | 'sdxl';
export type PollinationsStyle = 'anime' | 'realistic' | 'fantasy' | 'watercolor' | 'digital_art';
export type ColorMode = 'color' | 'manga' | 'sketch';

export interface UseIllustrationServiceReturn {
  // 服務配置
  illustrationProvider: IllustrationProvider;
  setIllustrationProvider: (provider: IllustrationProvider) => void;
  
  // Pollinations 配置
  pollinationsModel: PollinationsModel;
  setPollinationsModel: (model: PollinationsModel) => void;
  pollinationsStyle: PollinationsStyle;
  setPollinationsStyle: (style: PollinationsStyle) => void;
  
  // 通用配置
  globalColorMode: ColorMode;
  setGlobalColorMode: (mode: ColorMode) => void;
  
  /** 目前選的服務有沒有設定金鑰。金鑰本身留在後端 */
  hasApiKey: boolean;
  
  // 功能函數
  validateConfiguration: () => { isValid: boolean; errors: string[] };
  detectAvailableServices: () => Promise<{
    availableServices: IllustrationProvider[];
    serviceCapabilities: Record<string, unknown>;
  }>;
  
  // 計算值
  isPollinationsFree: boolean;
  requiresApiKey: boolean;
  supportsOptionalApiKey: boolean;
  serviceDisplayName: string;
  configurationSummary: string;
}

/**
 * 插畫服務管理 Hook
 * 
 * 功能：
 * - 管理插畫服務提供商選擇
 * - 配置 Pollinations 和 Imagen 參數
 * - 檢查需要的金鑰設定了沒
 * - 服務配置驗證
 * 
 * @returns 插畫服務相關狀態和函數
 */
export const useIllustrationService = (): UseIllustrationServiceReturn => {
  const dispatch = useDispatch<AppDispatch>();
  const currentProject = useSelector((state: RootState) => state.projects.currentProject);
  
  // 從 Redux 讀取 currentProvider 而不是維護內部狀態
  const illustrationProvider = useSelector((state: RootState) => state.visualCreation.currentProvider);
  
  // 創建 setIllustrationProvider 函數來 dispatch Redux action
  const setIllustrationProvider = useCallback((provider: IllustrationProvider) => {
    dispatch(setCurrentProvider(provider));
  }, [dispatch]);
  
  // Pollinations 配置
  const [pollinationsModel, setPollinationsModel] = useState<PollinationsModel>('flux');
  const [pollinationsStyle, setPollinationsStyle] = useState<PollinationsStyle>('anime');
  
  // 通用配置
  const [globalColorMode, setGlobalColorMode] = useState<ColorMode>('color');
  
  const [hasApiKey, setHasApiKey] = useState(false);
  // 使用者可能在 AI 設定視窗裡新增或刪除金鑰，關掉視窗後要重新檢查
  const isEditingProviders = useSelector((state: RootState) => state.ui.modals.aiSettings);

  // 智能API檢測 - 分析可用的插畫服務
  const detectAvailableServices = useCallback(async () => {
    if (!currentProject) {
      log.debug('⚠️ 沒有當前專案，跳過服務檢測');
      return {
        availableServices: ['pollinations'] as IllustrationProvider[], // 預設免費服務
        serviceCapabilities: {
          pollinations: { isFree: true, requiresApiKey: false, quality: 'good' }
        }
      };
    }

    try {
      log.debug('🔍 開始檢測可用的插畫服務...');
      const response = await api.aiProviders.getAll();

      if (!response.success || !response.providers) {
        log.debug('❌ 無法獲取 AI Providers，僅提供免費服務');
        return {
          availableServices: ['pollinations'] as IllustrationProvider[],
          serviceCapabilities: {
            pollinations: { isFree: true, requiresApiKey: false, quality: 'good' }
          }
        };
      }

      const availableServices: IllustrationProvider[] = ['pollinations']; // 始終可用
      const serviceCapabilities: Record<string, unknown> = {
        pollinations: { isFree: true, requiresApiKey: false, quality: 'good' }
      };

      // 檢查 Gemini 提供者
      const geminiProvider = response.providers.find((p) =>
        p.provider_type === 'gemini' && p.is_enabled && p.has_api_key
      );

      if (geminiProvider) {
        availableServices.push('gemini');
        serviceCapabilities.gemini = {
          isFree: true,
          requiresApiKey: true,
          quality: 'high',
          provider: 'gemini'
        };
        log.debug('✅ 檢測到 Gemini API - 啟用 Gemini Flash 服務');
      }

      // 檢查 OpenRouter 提供者
      const openrouterProvider = response.providers.find((p) =>
        p.provider_type === 'openrouter' && p.is_enabled && p.has_api_key
      );

      if (openrouterProvider) {
        availableServices.push('openrouter');
        serviceCapabilities.openrouter = {
          isFree: false,
          requiresApiKey: true,
          quality: 'premium',
          provider: 'openrouter',
          model: 'google/gemini-2.5-flash-image-preview'
        };
        log.debug('✅ 檢測到 OpenRouter API - 啟用 Gemini 2.5 Flash Image Preview');
      }

      log.debug('🎯 檢測結果:', { availableServices, serviceCapabilities });

      return {
        availableServices: availableServices.filter((service, index, arr) => arr.indexOf(service) === index), // 去重
        serviceCapabilities
      };

    } catch (error) {
      log.error('❌ 檢測可用服務失敗:', error);
      return {
        availableServices: ['pollinations'] as IllustrationProvider[],
        serviceCapabilities: {
          pollinations: { isFree: true, requiresApiKey: false, quality: 'good' }
        }
      };
    }
  }, [currentProject, isEditingProviders]);

  // 配置驗證
  const validateConfiguration = useCallback(() => {
    const errors: string[] = [];

    // 檢查需要 API Key 的服務
    const needsApiKey = ['gemini', 'openrouter'].includes(illustrationProvider);
    if (needsApiKey && !hasApiKey) {
      const displayName = illustrationProvider === 'gemini' ? 'Gemini Flash' : 'OpenRouter';
      errors.push(`${displayName} 需要 API Key`);
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }, [illustrationProvider, hasApiKey]);

  // 計算值
  const isPollinationsFree = illustrationProvider === 'pollinations';

  // 檢查是否支援可選的 API Key 配置
  const supportsOptionalApiKey = useMemo(() => {
    const optionalApiKeyServices: IllustrationProvider[] = ['pollinations'];
    return optionalApiKeyServices.includes(illustrationProvider);
  }, [illustrationProvider]);

  const requiresApiKey = useMemo(() => {
    // 完全不需要 API Key 的服務 (無選填選項)
    const _freeServices: IllustrationProvider[] = [];

    // 需要 API Key 的服務 (必填)
    const requiresApiKeyServices: IllustrationProvider[] = ['gemini', 'openrouter'];

    // 支援可選 API Key 的服務 (選填) - Pollinations 現在支援可選的 API Token
    const optionalApiKeyServices: IllustrationProvider[] = ['pollinations'];

    // 對於有可選 API Key 支援的服務，在 UI 中仍顯示配置選項但不強制要求
    if (optionalApiKeyServices.includes(illustrationProvider)) {
      return false; // 不強制要求，但 ServiceConfigurationPanel 會顯示配置選項
    }

    return requiresApiKeyServices.includes(illustrationProvider);
  }, [illustrationProvider]);
  
  const serviceDisplayName = useMemo(() => {
    switch (illustrationProvider) {
      case 'pollinations':
        return 'Pollinations.AI (免費)';
      case 'gemini':
        return 'Gemini Flash (免費/付費額度)';
      case 'openrouter':
        return 'OpenRouter (Gemini 2.5 Flash Image Preview)';
      default:
        return '未知服務';
    }
  }, [illustrationProvider]);

  const configurationSummary = useMemo(() => {
    const parts: string[] = [];
    
    parts.push(`服務: ${serviceDisplayName}`);
    parts.push(`色彩: ${globalColorMode === 'color' ? '彩色' : '黑白'}`);
    
    if (illustrationProvider === 'pollinations') {
      parts.push(`模型: ${pollinationsModel}`);
      parts.push(`風格: ${pollinationsStyle}`);
    }
    
    if (requiresApiKey) {
      parts.push(`API Key: ${hasApiKey ? '已設定' : '未設定'}`);
    }
    
    return parts.join(' | ');
  }, [serviceDisplayName, globalColorMode, illustrationProvider, pollinationsModel, pollinationsStyle, requiresApiKey, hasApiKey]);

  useEffect(() => {
    if (isEditingProviders) return;
    let isCurrent = true;
    api.aiProviders.getAll()
      .then(({ providers = [] }) => {
        if (!isCurrent) return;
        setHasApiKey(providers.some(p =>
          p.provider_type === illustrationProvider && p.is_enabled && p.has_api_key
        ));
      })
      .catch(error => log.warn('無法檢查金鑰設定:', error));
    return () => { isCurrent = false; };
  }, [illustrationProvider, isEditingProviders]);

  return {
    // 服務配置
    illustrationProvider,
    setIllustrationProvider,
    
    // Pollinations 配置
    pollinationsModel,
    setPollinationsModel,
    pollinationsStyle,
    setPollinationsStyle,
    
    // 通用配置
    globalColorMode,
    setGlobalColorMode,
    
    hasApiKey,
    
    // 功能函數
    validateConfiguration,
    detectAvailableServices,
    
    // 計算值
    isPollinationsFree,
    requiresApiKey,
    supportsOptionalApiKey,
    serviceDisplayName,
    configurationSummary,
  };
};