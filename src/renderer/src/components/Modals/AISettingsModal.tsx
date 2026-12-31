import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { closeModal } from '../../store/slices/uiSlice';
import { addNotification } from '../../store/slices/notificationSlice';
import { setActiveProvider, setCurrentModel, setDefaultProvider, setDefaultModel } from '../../store/slices/aiSlice';
import ConfirmDialog from '../UI/ConfirmDialog';
import { Icon, type IconName } from '../UI/Icon';
import { api } from '../../api';
import AIServiceGuide from './AIServiceGuide';
import { createLogger } from '../../utils/logger';
import type {
  AIModelSearchRequest,
  AIProvider,
  CreateAIProviderRequest,
  UpdateAIProviderRequest,
  AIProviderTestResult
} from '../../api/models';

// 創建模組專用 logger
const log = createLogger('AISettingsModal');

/** 這些服務可以自己填位址 */
const ENDPOINT_EXAMPLES: Record<string, string> = {
  ollama: 'http://127.0.0.1:11434',
  openrouter: 'https://openrouter.ai/api/v1',
};

/** 換了服務種類就不適用的欄位。位址和金鑰留著的話，會把這一家的金鑰送到那一家去 */
const FILLED_FOR_ONE_TYPE = { endpoint: undefined, api_key: undefined, model: '' };

const AISettingsModal: React.FC = () => {
  const dispatch = useAppDispatch();
  const currentProviderId = useAppSelector(state => state.ai.currentProviderId);
  const modalRef = useRef<HTMLDivElement>(null);
  
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<AIProvider | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [testResults, setTestResults] = useState<Record<string, AIProviderTestResult>>({});
  const [supportedTypes, setSupportedTypes] = useState<string[]>([]);
  const [availableModels, setAvailableModels] = useState<Record<string, Array<{id: string; name: string}>>>({});
  const [isLoadingModels, setIsLoadingModels] = useState<Record<string, boolean>>({});
  
  // 新增提供者表單狀態
  const [newProvider, setNewProvider] = useState<CreateAIProviderRequest>({
    name: '',
    provider_type: 'ollama',
    model: '',
    is_enabled: true,
  });
  
  // 編輯提供者表單狀態
  const [editProvider, setEditProvider] = useState<UpdateAIProviderRequest | null>(null);
  
  // 刪除確認狀態
  const [deleteConfirm, setDeleteConfirm] = useState<{show: boolean; provider: AIProvider | null}>({
    show: false,
    provider: null
  });

  const loadProviders = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await api.aiProviders.getAll();
      if (response.success && response.providers) {
        setProviders(response.providers);
        
        // 選擇第一個啟用的提供者
        const activeProvider = response.providers.find(p => p.is_enabled);
        if (activeProvider) {
          setSelectedProvider(activeProvider);
        }
      }
    } catch (_error) {
      log.error('載入AI提供者失敗:', _error);
      dispatch(addNotification({
        type: 'error',
        title: '載入失敗',
        message: '無法載入 AI 提供者列表',
        duration: 3000,
      }));
    } finally {
      setIsLoading(false);
    }
  }, [dispatch]);

  const loadSupportedTypes = useCallback(async () => {
    try {
      const types = await api.aiProviders.getSupportedTypes();
      setSupportedTypes(types);
    } catch (_error) {
      log.error('載入支援類型失敗:', _error);
    }
  }, []);

  useEffect(() => {
    loadProviders();
    loadSupportedTypes();
  }, []); // 🔥 修復無限循環：只在組件掛載時執行一次

  const searchAvailableModels = async (request: AIModelSearchRequest): Promise<Array<{id: string; name: string}>> => {
    try {
      const result = await api.aiProviders.searchModels(request);
      if (!result.success || !result.models) {
        throw new Error(result.error || '無法獲取模型列表');
      }
      const models = result.models.map((model: unknown) => {
        const { id, name } = model as { id?: string; name?: string };
        return { id: String(id || name), name: String(name || id) };
      });
      dispatch(addNotification({
        type: 'success',
        title: '模型搜尋成功',
        message: `找到 ${models.length} 個可用模型`,
        duration: 3000,
      }));
      return models;
    } catch (error) {
      log.error('搜尋模型失敗:', error);
      dispatch(addNotification({
        type: 'error',
        title: '模型搜尋失敗',
        message: error instanceof Error ? error.message : '無法搜尋可用模型',
        duration: 5000,
      }));
      return [];
    }
  };

  const handleClose = () => {
    dispatch(closeModal('aiSettings'));
  };

  const handleTestProvider = async (providerId: string) => {
    try {
      const result = await api.aiProviders.test(providerId);
      setTestResults(prev => ({ ...prev, [providerId]: result }));
      
      dispatch(addNotification({
        type: result.success ? 'success' : 'warning',
        title: '連接測試',
        message: result.success ? `${result.provider_type} 連接成功` : `連接失敗: ${result.error}`,
        duration: 3000,
      }));
    } catch (error) {
      dispatch(addNotification({
        type: 'error',
        title: '測試失敗',
        message: error instanceof Error ? error.message : '無法測試提供者連接',
        duration: 3000,
      }));
    }
  };

  // 🔥 新增：測試動態模型獲取功能
  const handleTestModels = async (providerId: string) => {
    try {
      dispatch(addNotification({
        type: 'info',
        title: '獲取模型',
        message: '正在獲取可用模型列表...',
        duration: 2000,
      }));

      const result = await api.aiProviders.getAvailableModels(providerId);
      
      if (result.success && result.models) {
        log.debug('🔥 動態模型獲取成功:', result.models);
        dispatch(addNotification({
          type: 'success',
          title: '模型獲取成功',
          message: `成功獲取 ${result.models.length} 個可用模型`,
          duration: 3000,
        }));
        
        // 記錄到控制台供檢查
        result.models.forEach((model, index) => {
          log.debug(`模型 ${index + 1}:`, model);
        });
      } else {
        dispatch(addNotification({
          type: 'warning',
          title: '模型獲取失敗',
          message: result.error || '無法獲取模型列表',
          duration: 3000,
        }));
      }
    } catch (error) {
      log.error('模型獲取錯誤:', error);
      dispatch(addNotification({
        type: 'error',
        title: '模型獲取失敗',
        message: error instanceof Error ? error.message : '獲取模型列表時發生錯誤',
        duration: 3000,
      }));
    }
  };

  const handleCreateProvider = async () => {
    try {
      setIsSubmitting(true);
      const response = await api.aiProviders.create(newProvider);
      
      if (response.success) {
        dispatch(addNotification({
          type: 'success',
          title: '新增成功',
          message: `AI 提供者 "${newProvider.name}" 已新增`,
          duration: 3000,
        }));
        
        // ✅ 修復：如果新Provider是啟用狀態，直接設為當前模型
        if (newProvider.is_enabled) {
          dispatch(setCurrentModel(newProvider.model));
          dispatch(addNotification({
            type: 'info',
            title: '模型已切換',
            message: `當前AI模型已切換至 ${newProvider.model}`,
            duration: 2000,
          }));
        }
        
        setShowAddForm(false);
        setNewProvider({
          name: '',
          provider_type: 'ollama',
          model: '',
          is_enabled: true,
        });
        await loadProviders();
      } else {
        throw new Error(response.error || '新增失敗');
      }
    } catch (error) {
      dispatch(addNotification({
        type: 'error',
        title: '新增失敗',
        message: error instanceof Error ? error.message : '新增 AI 提供者時發生錯誤',
        duration: 6000,
      }));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateProvider = async (updatedProvider: UpdateAIProviderRequest) => {
    try {
      setIsSubmitting(true);
      // 如果沒有提供新的API金鑰，則不包含在更新請求中（保留原有的）
      const updateData = { ...updatedProvider };
      if (!updateData.api_key) {
        delete updateData.api_key;
      }
      const response = await api.aiProviders.update(updateData);
      
      if (response.success) {
        dispatch(addNotification({
          type: 'success',
          title: '更新成功',
          message: 'AI 提供者設定已更新',
          duration: 3000,
        }));
        
        // 如果更新的Provider被設為啟用狀態，且模型有變化，更新當前模型
        if (updatedProvider.is_enabled && updatedProvider.model) {
          dispatch(setCurrentModel(updatedProvider.model));
          dispatch(addNotification({
            type: 'info',
            title: '模型已切換',
            message: `當前AI模型已切換至 ${updatedProvider.model}`,
            duration: 2000,
          }));
        }
        
        setEditProvider(null);
        await loadProviders();
        // 金鑰或位址可能改了，使用中的服務要重新連一次才知道通不通
        if (updatedProvider.id === currentProviderId) dispatch(setActiveProvider(updatedProvider.id));
      } else {
        throw new Error(response.error || '更新失敗');
      }
    } catch (error) {
      dispatch(addNotification({
        type: 'error',
        title: '更新失敗',
        message: error instanceof Error ? error.message : '更新 AI 提供者時發生錯誤',
        duration: 6000,
      }));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteProvider = async (providerId: string) => {
    const providerToDelete = providers.find(p => p.id === providerId);
    if (!providerToDelete) return;
    
    // 顯示確認對話框
    setDeleteConfirm({
      show: true,
      provider: providerToDelete
    });
  };
  
  // 設為當前模型
  const handleSetCurrentModel = async (provider: AIProvider) => {
    // 一起讀回模型清單，側邊欄靠它判斷有沒有連上
    await dispatch(setActiveProvider(provider.id));
    dispatch(setCurrentModel(provider.model));
    dispatch(addNotification({
      type: 'success',
      title: '模型已切換',
      message: `當前AI模型已切換至 ${provider.name} (${provider.model})`,
      duration: 2000,
    }));
  };
  const handleSetDefaultProvider = (provider: AIProvider) => {
    // 設定預設提供者和模型
    dispatch(setDefaultProvider(provider.id));
    dispatch(setDefaultModel(provider.model));
    dispatch(setActiveProvider(provider.id));
    dispatch(addNotification({
      type: 'success',
      title: '預設模型已設定',
      message: `已將 ${provider.name} (${provider.model}) 設為預設 AI 模型`,
      duration: 2000,
    }));
  };
  
  // 確認刪除的實際邏輯
  const confirmDeleteProvider = async () => {
    const { provider } = deleteConfirm;
    if (!provider) return;

    try {
      const response = await api.aiProviders.delete(provider.id);
      
      if (response.success) {
        dispatch(addNotification({
          type: 'success',
          title: '刪除成功',
          message: 'AI 提供者已刪除',
          duration: 3000,
        }));
        
        await loadProviders();
        
        // 如果刪除的是當前選擇的提供者，重新選擇
        if (selectedProvider?.id === provider.id) {
          const remaining = providers.filter(p => p.id !== provider.id);
          setSelectedProvider(remaining.length > 0 ? remaining[0] : null);
        }
      }
    } catch (error) {
      dispatch(addNotification({
        type: 'error',
        title: '刪除失敗',
        message: error instanceof Error ? error.message : '刪除 AI 提供者時發生錯誤',
        duration: 3000,
      }));
    } finally {
      // 關閉確認對話框
      setDeleteConfirm({ show: false, provider: null });
    }
  };

  const getProviderIcon = (type: string): { name: IconName; variant: 'outline' | 'solid' } => {
    switch (type) {
      case 'openai': return { name: 'CpuChip', variant: 'outline' };
      case 'gemini': return { name: 'Sparkles', variant: 'solid' };
      case 'claude': return { name: 'AcademicCap', variant: 'outline' };
      case 'openrouter': return { name: 'ArrowPath', variant: 'outline' };
      case 'ollama': return { name: 'CommandLine', variant: 'outline' };
      default: return { name: 'CpuChip', variant: 'outline' };
    }
  };

  const renderProviderForm = (provider?: AIProvider, isEdit = false) => {
    const formData = isEdit && editProvider ? {
      ...editProvider,
      provider_type: editProvider.provider_type || provider?.provider_type || 'ollama'
    } : newProvider;
    const setFormData = isEdit 
      ? (data: Partial<UpdateAIProviderRequest>) => setEditProvider({ ...editProvider!, ...data })
      : (data: Partial<CreateAIProviderRequest>) => setNewProvider({ ...newProvider, ...data });

    // 搜尋到的模型跟著服務和位址走，換了就不是同一份
    const formId = [formData.provider_type, provider?.id ?? 'new', formData.endpoint ?? ''].join(' ');
    const currentAvailableModels = availableModels[formId] || [];
    const isSearchingModels = isLoadingModels[formId] || false;
    
    log.debug('renderProviderForm 狀態:', {
      formId,
      providerType: formData.provider_type,
      isEdit,
      currentAvailableModels,
      isSearchingModels,
      allAvailableModels: availableModels,
      allLoadingStates: isLoadingModels
    });

    const canSearchModels = formData.provider_type === 'ollama' || !!formData.api_key || !!provider?.has_api_key;

    const handleSearchModels = async () => {
      if (canSearchModels) {
        setIsLoadingModels(prev => ({ ...prev, [formId]: true }));
        
        try {
          const models = await searchAvailableModels({
            provider_id: provider?.id,
            provider_type: formData.provider_type,
            api_key: formData.api_key,
            endpoint: formData.endpoint,
          });
          
          log.debug(`獲取到模型列表:`, models);
          
          // 直接設置模型列表到當前表單ID
          setAvailableModels(prev => ({
            ...prev,
            [formId]: models
          }));
          
        } finally {
          setIsLoadingModels(prev => ({ ...prev, [formId]: false }));
        }
      } else {
        dispatch(addNotification({
          type: 'warning',
          title: '需要API金鑰',
          message: '請先輸入API金鑰再搜尋模型',
          duration: 3000,
        }));
      }
    };

    return (
      <div className="space-y-4">
        <div>
          <label className="block text-gray-300 mb-2">提供者名稱</label>
          <input
            type="text"
            value={isEdit ? (editProvider?.name || provider?.name) : formData.name}
            onChange={(e) => setFormData({ name: e.target.value })}
            placeholder="例如: OpenAI GPT-4"
            className="w-full bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-gold-500"
            required
          />
        </div>

        <div>
          <label className="block text-gray-300 mb-2">提供者類型</label>
          <select
            value={formData.provider_type}
            onChange={(e) => setFormData({ provider_type: e.target.value, ...FILLED_FOR_ONE_TYPE })}
            className="w-full bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-gold-500"
            disabled={isEdit} // 編輯時不允許修改類型
          >
            {supportedTypes.map(type => (
              <option key={type} value={type}>
                {type.charAt(0).toUpperCase() + type.slice(1)}
              </option>
            ))}
          </select>
        </div>

        {formData.provider_type !== 'ollama' && (
          <div>
            <label className="block text-gray-300 mb-2">
              API 金鑰
              {provider?.has_api_key && !formData.api_key && (
                <span className="text-xs text-gray-400 ml-2">
                  (已存在系統鑰匙圈，留空就不變)
                </span>
              )}
            </label>
            <input
              type="password"
              value={formData.api_key || ''}
              onChange={(e) => setFormData({ api_key: e.target.value })}
              placeholder={provider?.has_api_key ? "留空保持原有金鑰，或輸入新金鑰" : "輸入您的 API 金鑰"}
              className="w-full bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-gold-500"
            />
          </div>
        )}

        {(formData.provider_type in ENDPOINT_EXAMPLES || provider?.endpoint) && (
          <div>
            <label className="block text-gray-300 mb-2">服務端點</label>
            <input
              type="url"
              value={formData.endpoint || ''}
              onChange={(e) => setFormData({ endpoint: e.target.value })}
              placeholder={ENDPOINT_EXAMPLES[formData.provider_type] ?? '留空就用官方位址'}
              className="w-full bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-gold-500"
            />
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="block text-gray-300">模型名稱</label>
            <button
              type="button"
              onClick={handleSearchModels}
              disabled={isSearchingModels || !canSearchModels}
              className="btn-secondary text-xs px-3 py-1 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSearchingModels ? (
                <>
                  <div className="inline-block w-3 h-3 border border-white border-t-transparent rounded-full animate-spin mr-1"></div>
                  搜尋中...
                </>
              ) : (
                <span className="flex items-center gap-2">
                  <Icon name="MagnifyingGlass" variant="outline" className="w-4 h-4" />
                  搜尋模型
                </span>
              )}
            </button>
          </div>
          
          {currentAvailableModels.length > 0 ? (
            <div className="space-y-2">
              <select
                value={formData.model}
                onChange={(e) => setFormData({ model: e.target.value })}
                className="w-full bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-gold-500"
              >
                <option value="">請選擇模型...</option>
                {currentAvailableModels.map(model => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-gray-400">
                找到 {currentAvailableModels.length} 個可用模型
              </p>
            </div>
          ) : (
            <input
              type="text"
              value={formData.model}
              onChange={(e) => setFormData({ model: e.target.value })}
              placeholder={
                formData.provider_type === 'openai' ? '例如: gpt-4' :
                formData.provider_type === 'gemini' ? '例如: gemini-2.5-flash 或 gemini-2.5-pro' :
                formData.provider_type === 'claude' ? '例如: claude-3-sonnet' :
                formData.provider_type === 'openrouter' ? '例如: openai/gpt-4' :
                '例如: llama3.2'
              }
              className="w-full bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-gold-500"
              required
            />
          )}
        </div>

        <div className="flex items-center">
          <input
            type="checkbox"
            id="is_enabled"
            checked={formData.is_enabled}
            onChange={(e) => setFormData({ is_enabled: e.target.checked })}
            className="mr-2"
          />
          <label htmlFor="is_enabled" className="text-gray-300">
            啟用此提供者
          </label>
        </div>

        <div className="flex space-x-3">
          <button
            onClick={isEdit ? () => handleUpdateProvider(formData as UpdateAIProviderRequest) : handleCreateProvider}
            disabled={isSubmitting || !formData.name || !formData.model}
            className="btn-primary flex-1"
          >
            {isSubmitting ? '處理中...' : (isEdit ? '更新' : '新增')}
          </button>
          <button
            onClick={() => {
              if (isEdit) {
                setEditProvider(null);
              } else {
                setShowAddForm(false);
              }
            }}
            className="btn-secondary"
          >
            取消
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 bg-black/70 z-[100] overflow-y-auto">
      <div className="flex min-h-full items-center justify-center p-4">
        <div ref={modalRef} className="relative bg-bg-dark border border-warm-gold/10 rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] overflow-hidden">
          {/* 標題 */}
          <div className="sticky top-0 bg-bg-dark p-6 border-b border-warm-gold/10 flex items-center justify-between rounded-t-xl z-50">
            <h2 className="text-xl font-serif-tc text-warm-gold">AI 提供者管理</h2>
            <button
              onClick={handleClose}
              className="text-gray-400 hover:text-white text-2xl relative z-[110] p-2"
            >
              ×
            </button>
          </div>

          {/* 內容 */}
          <div className="p-6 overflow-y-auto max-h-[calc(90vh-140px)]">
            {isLoading ? (
              <div className="text-center py-8">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-warm-gold mx-auto"></div>
                <p className="text-gray-300 mt-4">載入中...</p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* 提供者列表 */}
                <div>
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-medium text-warm-gold">已配置的提供者</h3>
                    <button
                      onClick={() => setShowAddForm(true)}
                      className="btn-primary text-sm"
                    >
                      + 新增提供者
                    </button>
                  </div>

                  {providers.length === 0 ? (
                    <div className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg p-6 text-center">
                      <p className="text-gray-300">尚未配置任何 AI 提供者</p>
                      <button
                        onClick={() => setShowAddForm(true)}
                        className="btn-primary mt-4"
                      >
                        新增第一個提供者
                      </button>
                    </div>
                  ) : (
                    <div className="grid gap-4">
                      {providers.map((provider) => (
                        <div
                          key={provider.id}
                          className={`bg-bg-light/50 backdrop-blur-sm border rounded-lg p-4 transition-colors ${
                            selectedProvider?.id === provider.id 
                              ? 'border-warm-gold' 
                              : 'border-warm-gold/10 hover:border-warm-gold/10'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-3">
                              <div className="bg-warm-gold/20 p-2 rounded-lg">
                                <Icon
                                  name={getProviderIcon(provider.provider_type).name}
                                  variant={getProviderIcon(provider.provider_type).variant}
                                  className="w-6 h-6 text-warm-gold"
                                />
                              </div>
                              <div>
                                <h4 className="text-white font-medium" title={provider.name}>
                                  {provider.name.length > 20 ? `${provider.name.substring(0, 18)}...` : provider.name}
                                </h4>
                                <p className="text-sm text-gray-400">
                                  {provider.provider_type} • {(() => {
                                    // 處理過長的模型名稱顯示
                                    const modelName = provider.model;
                                    if (provider.provider_type === 'openrouter' && modelName.length > 30) {
                                      // OpenRouter 模型名稱通常是 "provider/model" 格式
                                      const parts = modelName.split('/');
                                      if (parts.length === 2) {
                                        const [vendor, model] = parts;
                                        // 如果模型名稱太長，只顯示供應商和簡化的模型名
                                        if (model.length > 20) {
                                          const shortModel = model.split('-').slice(0, 3).join('-');
                                          return `${vendor}/${shortModel}...`;
                                        }
                                        return modelName;
                                      }
                                    }
                                    // 其他提供者或較短的名稱直接顯示
                                    return modelName.length > 35 ? `${modelName.substring(0, 32)}...` : modelName;
                                  })()}
                                </p>
                                {provider.provider_type !== 'ollama' && !provider.has_api_key && (
                                  <p className="text-sm text-yellow-400">還沒有金鑰，請按「編輯」輸入</p>
                                )}
                                {provider.key_needs_move && (
                                  <p className="text-sm text-yellow-400">
                                    金鑰還留在資料庫裡，沒能搬進系統鑰匙圈。下次啟動會再試，也可以按「編輯」重新輸入
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center space-x-3">
                              {/* 狀態指示 */}
                              <div className="flex items-center space-x-2">
                                <div 
                                  className={`w-3 h-3 rounded-full ${
                                    provider.is_enabled ? 'bg-green-500' : 'bg-gray-500'
                                  }`}
                                ></div>
                                <span className="text-sm text-gray-300">
                                  {provider.is_enabled ? '已啟用' : '已停用'}
                                </span>
                              </div>

                              {/* 測試結果 */}
                              {testResults[provider.id] && (
                                <div className="flex items-center space-x-1">
                                  {testResults[provider.id].success ? (
                                    <span className="text-green-500 text-sm">✓</span>
                                  ) : (
                                    <span className="text-red-500 text-sm">✗</span>
                                  )}
                                </div>
                              )}

                              {/* 操作按鈕 */}
                              <button
                                onClick={() => handleTestProvider(provider.id)}
                                className="btn-secondary text-xs px-3 py-1"
                              >
                                測試
                              </button>
                              <button
                                onClick={() => handleTestModels(provider.id)}
                                className="btn-secondary text-xs px-3 py-1"
                              >
                                獲取模型
                              </button>
                              {provider.is_enabled && (
                                <>
                                  <button
                                    onClick={() => handleSetCurrentModel(provider)}
                                    className="text-warm-gold hover:text-warm-gold text-xs px-3 py-1 border border-warm-gold rounded hover:bg-warm-gold hover:text-bg-dark transition-colors"
                                  >
                                    設為當前
                                  </button>
                                  <button
                                    onClick={() => handleSetDefaultProvider(provider)}
                                    className="text-clay-orange hover:text-clay-orange text-xs px-3 py-1 border border-clay-orange rounded hover:bg-clay-orange hover:text-text-primary transition-colors"
                                  >
                                    設為預設
                                  </button>
                                </>
                              )}
                              <button
                                onClick={() => setEditProvider({
                                  id: provider.id,
                                  name: provider.name,
                                  provider_type: provider.provider_type,
                                  model: provider.model,
                                  is_enabled: provider.is_enabled,
                                  endpoint: provider.endpoint,
                                })}
                                className="text-warm-gold hover:text-warm-gold text-sm"
                              >
                                編輯
                              </button>
                              <button
                                onClick={() => handleDeleteProvider(provider.id)}
                                className="text-red-400 hover:text-red-300 text-sm"
                              >
                                刪除
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 新增提供者表單 */}
                {showAddForm && (
                  <div className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg p-6">
                    <h4 className="text-lg font-medium text-warm-gold mb-4">新增 AI 提供者</h4>
                    {renderProviderForm()}
                  </div>
                )}

                {/* 編輯提供者表單 */}
                {editProvider && (
                  <div className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg p-6">
                    <h4 className="text-lg font-medium text-warm-gold mb-4">編輯 AI 提供者</h4>
                    {renderProviderForm(providers.find(p => p.id === editProvider.id), true)}
                  </div>
                )}

                <AIServiceGuide />
              </div>
            )}
          </div>

          {/* 底部按鈕 */}
          <div className="sticky bottom-0 bg-bg-dark px-8 py-6 border-t border-warm-gold/10 flex justify-end space-x-4 rounded-b-xl mt-4">
            <button
              onClick={handleClose}
              className="btn-secondary text-base px-6 py-3 font-medium"
            >
              關閉
            </button>
          </div>
        </div>
      </div>
      
      {/* 刪除確認對話框 */}
      <ConfirmDialog
        isOpen={deleteConfirm.show}
        title="確認刪除 AI 提供者"
        message={`確定要刪除 "${deleteConfirm.provider?.name}" 嗎？此操作無法撤銷。`}
        confirmText="刪除"
        cancelText="取消"
        onConfirm={confirmDeleteProvider}
        onCancel={() => setDeleteConfirm({ show: false, provider: null })}
      />
    </div>
  );
};

export default AISettingsModal;