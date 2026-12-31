import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { Editor } from 'slate';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { addNotification } from '../../store/slices/notificationSlice';
import { providerAnswered, selectModel, selectProvider, setCurrentModel } from '../../store/slices/aiSlice';
import { api } from '../../api';
import AIHistoryPanel from '../AI/AIHistoryPanel';
import { Icon, type IconName } from '../UI/Icon';
import { useAIConnection } from '../../hooks/useAIConnection';
import { useAIGeneration } from '../../hooks/useAIGeneration';
import { createLogger } from '../../utils/logger';

// 創建模組專用 logger
const log = createLogger('AIWritingPanel');

interface AIWritingPanelProps {
  projectId: string;
  chapterId: string;
  editor?: Editor; // 可選的編輯器實例
}

// 📚 參數說明配置
interface ParameterConfig {
  title: string;
  description: string;
  tips: string | { low: string; medium: string; high: string };
  warning: string;
  range: string;
  safeRange: [number, number];
  optimalRange: [number, number];
}

const parameterExplanations: Record<string, ParameterConfig> = {
  generationCount: {
    title: "生成數量",
    description: "同時生成多個不同風格的版本供您選擇",
    tips: "💡 初學者建議選 1 個，想要更多選擇可選 2-3 個",
    warning: "⚠️ 數量越多等待時間越長，消耗 API 配額更多",
    range: "1-3 個",
    safeRange: [1, 3],
    optimalRange: [1, 2]
  },
  maxTokens: {
    title: "生成長度",
    description: "希望 AI 寫多長（大約的字數）",
    tips: "📝 短段落: 300-500 / 標準段落: 600-800 / 長段落: 800+",
    warning: "⚠️ 太長要等比較久，太短情節可能來不及展開",
    range: "300-1200 字",
    safeRange: [300, 1200],
    optimalRange: [500, 800]
  },
  temperature: {
    title: "創意度",
    description: "控制文字的創新程度與隨機性",
    tips: {
      low: "🎯 保守穩重 (0.3-0.5)：適合正式文體、商業小說",
      medium: "⚖️ 平衡創意 (0.6-0.8)：適合一般小說創作 ✨推薦",
      high: "🌟 創意奔放 (0.9-1.2)：適合奇幻、科幻題材"
    },
    warning: "⚠️ 太高(>1.0)可能產生無意義或前後矛盾的內容，太低(<0.4)可能內容單調重複",
    range: "0.3-1.2",
    safeRange: [0.4, 1.0],
    optimalRange: [0.6, 0.8]
  },
  topP: {
    title: "多樣性控制",
    description: "控制用詞的豐富程度和表達多樣性（核採樣參數）",
    tips: "🎨 建議值: 0.8-0.9，在用詞豐富和準確性之間取得平衡",
    warning: "⚠️ 太低(<0.6)用詞單調重複，太高(>0.95)可能選擇不當詞語",
    range: "0.1-1.0",
    safeRange: [0.6, 0.95],
    optimalRange: [0.8, 0.9]
  },
  presencePenalty: {
    title: "重複懲罰",
    description: "防止內容和主題的重複出現，鼓勵談論新話題",
    tips: "🔄 輕微懲罰 (0.2-0.4)：推薦值，避免重複又保持自然表達",
    warning: "⚠️ 太高(>0.6)可能過度避免必要重複（如人名、地名、重要概念）",
    range: "0.0-1.5",
    safeRange: [0.0, 0.6],
    optimalRange: [0.2, 0.4]
  }
};

// 📊 快速預設配置
interface PresetConfig {
  name: string;
  description: string;
  iconName: IconName;
  iconVariant: 'outline' | 'solid';
  values: {
    temperature: number;
    topP: number;
    presencePenalty: number;
    maxTokens: number;
    generationCount: number;
  };
}

const quickPresets: Record<string, PresetConfig> = {
  conservative: {
    name: "保守穩重",
    description: "適合正式文體、商業小說、歷史題材",
    iconName: "ViewfinderCircle",
    iconVariant: "solid",
    values: { temperature: 0.4, topP: 0.7, presencePenalty: 0.2, maxTokens: 600, generationCount: 1 }
  },
  balanced: {
    name: "平衡創作",
    description: "適合一般小說創作、日常題材",
    iconName: "Scale",
    iconVariant: "outline",
    values: { temperature: 0.7, topP: 0.9, presencePenalty: 0.3, maxTokens: 650, generationCount: 2 }
  },
  creative: {
    name: "創意奔放",
    description: "適合奇幻、科幻、實驗性題材",
    iconName: "Sparkles",
    iconVariant: "solid",
    values: { temperature: 0.95, topP: 0.92, presencePenalty: 0.4, maxTokens: 700, generationCount: 2 }
  }
};

// 📊 參數幫助組件
const ParameterHelp: React.FC<{
  parameterKey: keyof typeof parameterExplanations;
  currentValue: number;
  className?: string;
}> = ({ parameterKey, currentValue, className = "" }) => {
  const config = parameterExplanations[parameterKey];
  
  // 根據當前值顯示對應的建議
  const getCurrentTip = () => {
    if (parameterKey === 'temperature' && typeof config.tips === 'object') {
      if (currentValue <= 0.5) return config.tips.low;
      if (currentValue <= 0.8) return config.tips.medium;
      return config.tips.high;
    }
    return typeof config.tips === 'string' ? config.tips : config.tips.medium;
  };
  
  // 警告等級檢查
  const getWarningLevel = (): 'safe' | 'warning' | 'danger' => {
    const [safeMin, safeMax] = config.safeRange;
    if (currentValue < safeMin || currentValue > safeMax) return 'danger';
    
    const [optimalMin, optimalMax] = config.optimalRange;
    if (currentValue < optimalMin || currentValue > optimalMax) return 'warning';
    
    return 'safe';
  };

  const warningLevel = getWarningLevel();
  
  return (
    <div className={`mt-1 text-xs ${className}`}>
      {/* 描述 */}
      <div className="text-gray-400 mb-1">{config.description}</div>
      
      {/* 當前建議 */}
      <div className="text-warm-gold mb-1">{getCurrentTip()}</div>
      
      {/* 警告訊息 */}
      {warningLevel !== 'safe' && (
        <div className={`flex items-start gap-1 ${warningLevel === 'danger' ? 'text-red-400' : 'text-orange-400'} mt-1`}>
          <Icon name="ExclamationTriangle" variant="solid" className="w-3 h-3 mt-0.5 flex-shrink-0" />
          <span className="flex-1">{config.warning}</span>
        </div>
      )}
      
      {/* 範圍提示 */}
      <div className="text-gray-500 mt-1">
        建議範圍: {config.range}
      </div>
    </div>
  );
};

// 🚀 快速預設按鈕組件
const QuickPresets: React.FC<{
  onApplyPreset: (values: PresetConfig['values']) => void;
  className?: string;
}> = ({ onApplyPreset, className = "" }) => {
  return (
    <div className={`mb-4 ${className}`}>
      <div className="text-sm text-gray-300 mb-2 flex items-center gap-2">
        <Icon name="RocketLaunch" variant="solid" className="w-4 h-4" />
        快速預設
      </div>
      <div className="grid grid-cols-3 gap-2">
        {Object.entries(quickPresets).map(([key, preset]) => (
          <button
            key={key}
            onClick={() => onApplyPreset(preset.values)}
            className="p-2 bg-bg-dark/80 hover:bg-bg-light rounded-lg text-xs transition-colors border border-warm-gold/10 hover:border-warm-gold/20"
            title={preset.description}
          >
            <div className="text-center">
              <Icon name={preset.iconName} variant={preset.iconVariant} className="w-5 h-5 mx-auto mb-1 text-warm-gold" />
              <div className="text-white font-medium">{preset.name}</div>
            </div>
          </button>
        ))}
      </div>
      <div className="text-xs text-gray-500 mt-2 flex items-center gap-1">
        <Icon name="LightBulb" variant="outline" className="w-3 h-3" />
        點擊預設會自動調整所有參數到推薦值
      </div>
    </div>
  );
};
// 💾 使用上次設定組件
const UseLastSettings: React.FC<{
  onLoadLastSettings: () => void;
  onSaveCurrentSettings: () => void;
  hasLastSettings: boolean;
  className?: string;
}> = ({ onLoadLastSettings, onSaveCurrentSettings, hasLastSettings, className = "" }) => {
  return (
    <div className={`mb-4 ${className}`}>
      <div className="text-sm text-gray-300 mb-2 flex items-center gap-2">
        <Icon name="ArchiveBox" variant="solid" className="w-4 h-4" />
        設定記憶
      </div>
      <div className="flex gap-2">
        <button
          onClick={onLoadLastSettings}
          disabled={!hasLastSettings}
          className={`flex-1 p-2 rounded-lg text-xs transition-colors border flex items-center justify-center gap-1 ${
            hasLastSettings
              ? 'bg-bg-dark/80 hover:bg-bg-light border-warm-gold/10 hover:border-warm-gold/20 text-white'
              : 'bg-bg-light/50 backdrop-blur-sm border-warm-gold/10 text-gray-500 cursor-not-allowed'
          }`}
          title={hasLastSettings ? "載入上次使用的參數設定" : "目前沒有保存的設定"}
        >
          <Icon name="Bolt" variant="solid" className="w-3 h-3" />
          使用上次設定
        </button>
        <button
          onClick={onSaveCurrentSettings}
          className="flex-1 p-2 bg-bg-dark/80 hover:bg-bg-light rounded-lg text-xs transition-colors border border-warm-gold/10 hover:border-warm-gold/20 flex items-center justify-center gap-1"
          title="保存當前參數設定供下次使用"
        >
          <Icon name="FolderArrowDown" variant="outline" className="w-3 h-3" />
          保存當前設定
        </button>
      </div>
    </div>
  );
};

// 📈 參數風險指示器
const ParameterRiskIndicator: React.FC<{
  temperature: number;
  topP: number;
  presencePenalty: number;
  maxTokens: number;
  generationCount: number;
}> = ({ temperature, topP, presencePenalty, maxTokens, generationCount }) => {
  const risks: string[] = [];
  const warnings: string[] = [];
  
  // 檢查各項參數
  if (temperature > 1.0) risks.push("創意度過高可能導致內容不連貫");
  else if (temperature < 0.4) risks.push("創意度過低可能導致內容單調");
  else if (temperature > 0.8) warnings.push("創意度較高，注意內容一致性");
  
  if (topP > 0.95) risks.push("多樣性過高可能產生不當用詞");
  else if (topP < 0.6) warnings.push("多樣性較低，用詞可能單調");
  
  if (presencePenalty > 0.6) risks.push("重複懲罰過強可能影響正常表達");
  
  if (maxTokens > 1000) warnings.push("生成長度較長，可能增加等待時間");
  else if (maxTokens < 400) warnings.push("生成長度較短，內容可能不完整");
  
  if (generationCount > 2) warnings.push("生成數量較多，將消耗更多 API 配額");
  
  if (risks.length === 0 && warnings.length === 0) {
    return (
      <div className="flex items-center text-green-400 text-sm bg-green-900/30 border border-green-700 rounded-lg p-3 mb-3">
        <span className="mr-2">✅</span>
        參數設定合理，可以開始生成
      </div>
    );
  }
  
  return (
    <div className="mb-3">
      {/* 高風險警告 */}
      {risks.length > 0 && (
        <div className="bg-red-900/40 border border-red-700 rounded-lg p-3 mb-2">
          <div className="text-red-400 text-sm font-medium mb-2 flex items-center gap-2">
            <Icon name="ExclamationTriangle" variant="solid" className="w-4 h-4" />
            參數風險警告
          </div>
          <ul className="text-red-300 text-xs space-y-1">
            {risks.map((risk, index) => (
              <li key={index}>• {risk}</li>
            ))}
          </ul>
        </div>
      )}
      
      {/* 一般提醒 */}
      {warnings.length > 0 && (
        <div className="bg-orange-900/40 border border-orange-700 rounded-lg p-3">
          <div className="text-orange-400 text-sm font-medium mb-2 flex items-center gap-2">
            <Icon name="ExclamationCircle" variant="outline" className="w-4 h-4" />
            參數調整建議
          </div>
          <ul className="text-orange-300 text-xs space-y-1">
            {warnings.map((warning, index) => (
              <li key={index}>• {warning}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

/** 目前的 AI 服務有哪些模型可以選 */
function useProviderModels(providerId: string | undefined) {
  const dispatch = useAppDispatch();
  const [state, setState] = useState<{ models: string[]; error: string | null; loading: boolean }>(
    { models: [], error: null, loading: false }
  );
  useEffect(() => {
    if (!providerId) {
      setState({ models: [], error: null, loading: false });
      return;
    }
    let current = true;
    setState({ models: [], error: null, loading: true });
    api.aiProviders.getAvailableModels(providerId)
      .then(result => {
        if (!result.success) throw new Error(result.error);
        const models = (result.models ?? []).map(model => (model as { id: string }).id);
        if (!current) return;
        setState({ models, error: null, loading: false });
        dispatch(providerAnswered({ providerId, models }));
      })
      .catch((error: Error) => {
        log.warn('讀取模型清單失敗', error);
        if (!current) return;
        setState({ models: [], error: error.message, loading: false });
        dispatch(providerAnswered({ providerId, error: error.message }));
      });
    return () => {
      current = false;
    };
  }, [providerId, dispatch]);
  return state;
}

function hasNotes(metadata: string | undefined): boolean {
  try {
    return Boolean(JSON.parse(metadata || '{}').notes?.trim());
  } catch {
    return false;
  }
}

const AIWritingPanel: React.FC<AIWritingPanelProps> = ({ projectId, chapterId, editor }) => {
  const dispatch = useAppDispatch();
  const {
    options, errors, progress, regeneratingId, isBusy, generate, regenerate, cancel, clear, apply,
  } = useAIGeneration({ projectId, chapterId, editor });

  const provider = useAppSelector(selectProvider);
  const model = useAppSelector(selectModel);
  const { reason: unreachable } = useAIConnection();
  const { models, error: modelsError, loading: modelsLoading } = useProviderModels(provider?.id);
  const modelChoices = model && !models.includes(model) ? [model, ...models] : models;

  const chapter = useAppSelector(state => state.chapters.chapters.find(ch => ch.id === chapterId));
  const usesNotes = useMemo(() => hasNotes(chapter?.metadata), [chapter?.metadata]);
  const [showAIHistory, setShowAIHistory] = useState(false);

  // 結果和錯誤出現在按鈕下面，視窗不夠高時要捲過去才看得到
  const outcome = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (errors.length > 0 || options.length > 0) {
      outcome.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    }
  }, [errors.length, options.length]);

  // 📋 AI參數狀態 - 保持用戶介面控制
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(600);
  const [generationCount, setGenerationCount] = useState(1);
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false);
  const [topP, setTopP] = useState(0.9);
  const [presencePenalty, setPresencePenalty] = useState(0);
  
  // 💾 設定記憶功能狀態
  const [hasLastSettings, setHasLastSettings] = useState(false);
  
  // 💾 localStorage 相關常數
  const SETTINGS_KEY = 'ai-writing-settings';
  
  // 💾 檢查是否有保存的設定
  useEffect(() => {
    const savedSettings = localStorage.getItem(SETTINGS_KEY);
    setHasLastSettings(!!savedSettings);
  }, []);
  
  // 💾 保存當前設定到 localStorage
  const handleSaveCurrentSettings = useCallback(() => {
    const currentSettings = {
      temperature,
      maxTokens,
      generationCount,
      topP,
      presencePenalty,
      showAdvancedSettings,
      timestamp: new Date().toISOString(),
    };
    
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(currentSettings));
    setHasLastSettings(true);
    
    dispatch(addNotification({
      type: 'success',
      title: '設定已保存',
      message: '當前參數設定已保存，下次可快速載入',
      duration: 2000,
    }));
  }, [temperature, maxTokens, generationCount, topP, presencePenalty, showAdvancedSettings, dispatch]);
  
  // 💾 載入上次設定
  const handleLoadLastSettings = useCallback(() => {
    try {
      const savedSettings = localStorage.getItem(SETTINGS_KEY);
      if (!savedSettings) {
        dispatch(addNotification({
          type: 'warning',
          title: '沒有保存的設定',
          message: '目前沒有可載入的設定',
          duration: 2000,
        }));
        return;
      }
      
      const settings = JSON.parse(savedSettings);
      
      // 恢復參數設定
      setTemperature(settings.temperature ?? 0.7);
      setMaxTokens(settings.maxTokens ?? 600);
      setGenerationCount(settings.generationCount ?? 1);
      setTopP(settings.topP ?? 0.9);
      setPresencePenalty(settings.presencePenalty ?? 0);
      setShowAdvancedSettings(settings.showAdvancedSettings ?? false);
      
      // 格式化保存時間
      const saveTime = settings.timestamp 
        ? new Date(settings.timestamp).toLocaleString('zh-TW')
        : '未知時間';
      
      dispatch(addNotification({
        type: 'success',
        title: '設定已載入',
        message: `已成功載入 ${saveTime} 的設定`,
        duration: 3000,
      }));
      
    } catch (error) {
      log.error('載入設定失敗:', error);
      dispatch(addNotification({
        type: 'error',
        title: '載入設定失敗',
        message: '無法載入上次的設定，請重新設定',
        duration: 3000,
      }));
    }
  }, [dispatch]);
  
  // 🚀 快速預設應用函數
  const handleApplyPreset = useCallback((presetValues: PresetConfig['values']) => {
    setTemperature(presetValues.temperature);
    setTopP(presetValues.topP);
    setPresencePenalty(presetValues.presencePenalty);
    setMaxTokens(presetValues.maxTokens);
    setGenerationCount(presetValues.generationCount);
    
    dispatch(addNotification({
      type: 'info',
      title: '預設已應用',
      message: '參數已調整到推薦設定',
      duration: 2000,
    }));
  }, [dispatch]);
  
  const request = {
    providerId: provider?.id ?? '',
    model,
    count: generationCount,
    temperature,
    topP,
    presencePenalty,
    maxTokens,
  };
  let blockedBy: string | null = null;
  if (!provider) blockedBy = unreachable ?? '請先到設定新增 AI 服務';
  else if (!provider.is_enabled) blockedBy = '這個 AI 服務已停用';
  else if (!model) blockedBy = '請先選擇模型';
  else if (!editor) blockedBy = '編輯器還沒準備好';

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      dispatch(addNotification({ type: 'success', title: '已複製', message: '可以貼到任何地方', duration: 2000 }));
    } catch (error) {
      log.error('複製失敗', error);
      dispatch(addNotification({ type: 'error', title: '複製失敗', message: '請直接選取文字複製', duration: 3000 }));
    }
  };

  return (
    <div className="bg-bg-dark border-t border-warm-gold/10 p-4">
      <div className="mb-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-lg font-medium text-warm-gold">AI 續寫</h3>
          <button
            onClick={() => setShowAIHistory(!showAIHistory)}
            className="text-sm text-gray-400 hover:text-warm-gold transition-colors"
          >
            {showAIHistory ? '隱藏歷史' : '查看歷史'}
          </button>
        </div>
        
        <div className="text-sm text-gray-400 mb-3">
          把游標放在想接著寫的位置，再按下面的按鈕。沒有放游標時會接在文末。
        </div>

        {/* 🔧 提供者和模型顯示 */}
        <div className="mb-3 p-3 bg-bg-light/50 backdrop-blur-sm rounded-lg border border-warm-gold/10 space-y-3">
          <div className="flex items-center space-x-2">
            <span className="text-sm text-gray-300">AI 服務</span>
            <span className="text-sm font-medium text-warm-gold">{provider?.name ?? (unreachable ? '讀不到' : '還沒有設定')}</span>
          </div>

          <div className="flex items-center space-x-2">
            <label htmlFor="ai-writing-model" className="text-sm text-gray-300 min-w-fit">AI 模型</label>
            <select
              id="ai-writing-model"
              value={model}
              onChange={(e) => dispatch(setCurrentModel(e.target.value))}
              className="flex-1 min-w-0 px-3 py-2 bg-bg-dark/80 border border-warm-gold/10 rounded-lg text-white text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
            >
              <option value="">選擇模型</option>
              {modelChoices.map((choice) => (
                <option key={choice} value={choice}>{choice}</option>
              ))}
            </select>
          </div>
          {modelsLoading && <p className="text-xs text-gray-500">正在讀取模型清單…</p>}
          {modelsError && <p className="text-xs text-orange-400">讀不到模型清單：{modelsError}</p>}
        </div>

        {/* 🚀 快速預設 */}
        <div className="mb-3 p-3 bg-bg-light/50 backdrop-blur-sm rounded-lg border border-warm-gold/10">
          <QuickPresets onApplyPreset={handleApplyPreset} />
        </div>

        {/* 💾 使用上次設定 */}
        <div className="mb-3 p-3 bg-bg-light/50 backdrop-blur-sm rounded-lg border border-warm-gold/10">
          <UseLastSettings 
            onLoadLastSettings={handleLoadLastSettings}
            onSaveCurrentSettings={handleSaveCurrentSettings}
            hasLastSettings={hasLastSettings}
          />
        </div>

        {/* 📊 參數風險指示器 */}
        <ParameterRiskIndicator 
          temperature={temperature}
          topP={topP}
          presencePenalty={presencePenalty}
          maxTokens={maxTokens}
          generationCount={generationCount}
        />

        {/* 📈 智能參數控制 */}
        <div className="mb-3 p-3 bg-bg-light/50 backdrop-blur-sm rounded-lg border border-warm-gold/10">
          <div className="grid grid-cols-1 gap-4">
            {/* 生成數量 */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                生成數量 ({generationCount})
              </label>
              <input
                type="range"
                min="1"
                max="3"
                value={generationCount}
                onChange={(e) => setGenerationCount(Number(e.target.value))}
                className="w-full h-2 bg-bg-dark/80 rounded-lg appearance-none cursor-pointer"
              />
              <ParameterHelp parameterKey="generationCount" currentValue={generationCount} />
            </div>
            
            {/* 生成長度 */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                生成長度 ({maxTokens})
              </label>
              <input
                type="range"
                min="300"
                max="1200"
                step="50"
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                className="w-full h-2 bg-bg-dark/80 rounded-lg appearance-none cursor-pointer"
              />
              <ParameterHelp parameterKey="maxTokens" currentValue={maxTokens} />
            </div>
            
            {/* 創意度 */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                創意度 ({temperature.toFixed(1)})
              </label>
              <input
                type="range"
                min="0.3"
                max="1.2"
                step="0.1"
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-full h-2 bg-bg-dark/80 rounded-lg appearance-none cursor-pointer"
              />
              <ParameterHelp parameterKey="temperature" currentValue={temperature} />
            </div>
            
            {/* 控制按鈕區域 */}
            <div className="flex items-center justify-between pt-2 border-t border-warm-gold/10">
              <div>
                <button
                  onClick={() => setShowAdvancedSettings(!showAdvancedSettings)}
                  className="text-xs text-warm-gold hover:text-warm-gold transition-colors flex items-center gap-1"
                >
                  <Icon name={showAdvancedSettings ? 'ChevronDown' : 'ChevronRight'} variant="solid" className="w-3 h-3" />
                  {showAdvancedSettings ? '隱藏' : '顯示'}高級設置
                </button>
              </div>
              
              {usesNotes && (
                <div className="flex items-center space-x-1">
                  <div className="w-2 h-2 rounded-full bg-clay-orange/30"></div>
                  <span className="text-xs text-clay-orange">會參考章節筆記</span>
                </div>
              )}
            </div>
          </div>
          
          {/* 🔧 高級設置 */}
          {showAdvancedSettings && (
            <div className="mt-3 pt-3 border-t border-warm-gold/10 space-y-4">
              {/* 多樣性控制 (TopP) */}
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  多樣性控制 - TopP ({topP.toFixed(1)})
                </label>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={topP}
                  onChange={(e) => setTopP(Number(e.target.value))}
                  className="w-full h-2 bg-bg-dark/80 rounded-lg appearance-none cursor-pointer"
                />
                <ParameterHelp parameterKey="topP" currentValue={topP} />
              </div>
              
              {/* 重複懲罰 */}
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  重複懲罰 ({presencePenalty.toFixed(1)})
                </label>
                <input
                  type="range"
                  min="0"
                  max="1.5"
                  step="0.1"
                  value={presencePenalty}
                  onChange={(e) => setPresencePenalty(Number(e.target.value))}
                  className="w-full h-2 bg-bg-dark/80 rounded-lg appearance-none cursor-pointer"
                />
                <ParameterHelp parameterKey="presencePenalty" currentValue={presencePenalty} />
              </div>
              
              {/* 高級設置說明 */}
              <div className="bg-bg-dark border border-warm-gold/10 rounded-lg p-3 mt-3">
                <div className="text-xs text-gray-300 font-medium mb-2 flex items-center gap-2">
                  <Icon name="LightBulb" variant="solid" className="w-3 h-3" />
                  高級參數說明
                </div>
                <div className="text-xs text-gray-400 space-y-1">
                  <div>• <strong>多樣性控制 (TopP)</strong>：核採樣參數，控制詞彙選擇範圍</div>
                  <div>• <strong>重複懲罰</strong>：防止內容重複，鼓勵探討新話題</div>
                  <div>• 建議新手使用快速預設，熟悉後再調整高級參數</div>
                </div>
              </div>
            </div>
          )}
        </div>

        {isBusy ? (
          <div className="space-y-3">
            <button
              onClick={cancel}
              className="w-full py-3 px-4 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition-colors"
            >
              取消生成
            </button>
            <p role="status" className="text-sm text-gray-300 text-center">
              {progress ? `正在寫第 ${progress.finished + 1} 版，共 ${progress.total} 版…` : '正在重新生成…'}
            </p>
          </div>
        ) : (
          <button
            onClick={() => generate(request)}
            disabled={blockedBy !== null}
            className={`w-full py-3 px-4 rounded-lg font-medium transition-all ${
              blockedBy
                ? 'bg-gray-600 text-gray-400 cursor-not-allowed'
                : 'bg-gradient-to-r from-gold-600 to-gold-500 hover:from-gold-500 hover:to-gold-400 text-bg-dark shadow-lg'
            }`}
          >
            {blockedBy ?? `開始 AI 續寫 (${generationCount})`}
          </button>
        )}

        {errors.length > 0 && (
          <div ref={options.length === 0 ? outcome : undefined} role="alert" className="mt-3 p-3 bg-red-900/40 border border-red-700 rounded-lg text-sm text-red-300">
            <div className="font-medium text-red-400 mb-1">有 {errors.length} 次沒有成功</div>
            <ul className="space-y-1 break-words">
              {Array.from(new Set(errors)).map(error => <li key={error}>{error}</li>)}
            </ul>
          </div>
        )}
      </div>

      {/* 生成結果 */}
      {options.length > 0 && (
        <div ref={outcome} className="mt-4">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-medium text-warm-gold">
              生成結果 ({options.length} 個版本)
            </h4>
            {!isBusy && (
              <button onClick={clear} className="text-xs text-gray-400 hover:text-gray-300 transition-colors">
                清除全部
              </button>
            )}
          </div>

          <div className="space-y-3">
            {options.map((option, index) => (
              <div
                key={option.id}
                className="bg-bg-light/50 backdrop-blur-sm border rounded-lg p-4 transition-all duration-200 border-warm-gold/10 hover:border-warm-gold"
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-medium text-warm-gold">版本 {index + 1}</span>
                    <span className="text-xs text-gray-400">創意度 {option.temperature.toFixed(1)}</span>
                  </div>
                  <span className="text-xs text-gray-500">{option.timestamp.toLocaleTimeString()}</span>
                </div>

                <div className="mb-3 text-white text-sm leading-relaxed whitespace-pre-wrap max-h-64 overflow-y-auto">
                  {option.text}
                </div>

                <div className="flex justify-end space-x-2">
                  <button
                    onClick={() => regenerate(option.id, request)}
                    disabled={isBusy || blockedBy !== null}
                    className="text-xs text-gray-400 hover:text-gray-300 transition-colors px-2 py-1 disabled:opacity-50"
                  >
                    {regeneratingId === option.id ? '重寫中…' : '重新生成'}
                  </button>
                  <button
                    onClick={() => handleCopy(option.text)}
                    className="text-xs text-gray-400 hover:text-gray-300 transition-colors px-2 py-1"
                  >
                    複製
                  </button>
                  <button
                    onClick={() => apply(option.id)}
                    className="text-xs px-3 py-1 rounded transition-colors bg-gold-600 hover:bg-warm-gold/50 text-bg-dark"
                  >
                    {option.used ? '已放入，再放一次' : '使用此版本'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI 歷史面板 */}
      {showAIHistory && (
        <div className="mt-4 border-t border-warm-gold/10 pt-4">
          <AIHistoryPanel
            key={`${chapterId} ${options.at(-1)?.timestamp.getTime() ?? 0}`}
            projectId={projectId}
            chapterId={chapterId}
          />
        </div>
      )}
    </div>
  );
};

export default AIWritingPanel;