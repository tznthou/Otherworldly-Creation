import React, { useState, useEffect } from 'react';
import { useAppDispatch, useAppSelector } from '../hooks/redux';
import { addNotification } from '../store/slices/notificationSlice';
import { setCurrentModel, fetchAvailableModels } from '../store/slices/aiSlice';
import api from '../api';
import { createLogger } from '../utils/logger';

// 創建模組專用 logger
const log = createLogger('AITest');

const AITest: React.FC = () => {
  const dispatch = useAppDispatch();
  const { currentModel, availableModels, isOllamaConnected } = useAppSelector(state => state.ai);
  
  const [result, setResult] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [prompt, setPrompt] = useState('請寫一個簡短的故事開頭');

  // 獲取可用的 AI 模型
  useEffect(() => {
    if (isOllamaConnected && availableModels.length === 0) {
      dispatch(fetchAvailableModels());
    }
  }, [dispatch, isOllamaConnected, availableModels.length]);

  const handleTest = async () => {
    if (!currentModel) {
      dispatch(addNotification({
        type: 'warning',
        title: '未選擇模型',
        message: '請先選擇一個 AI 模型',
        duration: 3000,
      }));
      return;
    }

    setIsGenerating(true);
    setResult('');

    try {
      log.debug('測試基本文本生成...');
      
      const params = {
        temperature: 0.7,
        maxTokens: 200,
        topP: 0.9,
        presencePenalty: 0,
        frequencyPenalty: 0,
      };

      const response = await api.ai.generateText(prompt, currentModel, params);
      log.debug('生成結果:', response);
      
      setResult(response);
      
      dispatch(addNotification({
        type: 'success',
        title: '生成成功',
        message: '文本生成完成',
        duration: 3000,
      }));

    } catch (error) {
      log.error('生成失敗:', error);
      dispatch(addNotification({
        type: 'error',
        title: '生成失敗',
        message: error instanceof Error ? error.message : '未知錯誤',
        duration: 5000,
      }));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleContextTest = async () => {
    if (!currentModel) {
      dispatch(addNotification({
        type: 'warning',
        title: '未選擇模型',
        message: '請先選擇一個 AI 模型',
        duration: 3000,
      }));
      return;
    }

    setIsGenerating(true);
    setResult('');

    try {
      log.debug('測試上下文生成...');
      
      const params = {
        temperature: 0.7,
        maxTokens: 200,
        topP: 0.9,
        presencePenalty: 0,
        frequencyPenalty: 0,
        maxContextTokens: 2000,
      };

      // 使用假的 ID 進行測試
      const response = await api.ai.generateWithContext('test-project', 'test-chapter', 0, currentModel, params);
      log.debug('上下文生成結果:', response);
      
      setResult(response);
      
      dispatch(addNotification({
        type: 'success',
        title: '上下文生成成功',
        message: '上下文生成完成',
        duration: 3000,
      }));

    } catch (error) {
      log.error('上下文生成失敗:', error);
      dispatch(addNotification({
        type: 'error',
        title: '上下文生成失敗',
        message: error instanceof Error ? error.message : '未知錯誤',
        duration: 5000,
      }));
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold text-warm-gold mb-6">AI 功能測試</h1>
      
      <div className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg p-6 mb-6">
        <h2 className="text-lg font-medium text-warm-gold mb-4">基本設定</h2>
        
        <div className="mb-4">
          <label className="block text-sm text-gray-300 mb-2">Ollama 連接狀態</label>
          <div className={`px-3 py-2 rounded ${isOllamaConnected ? 'bg-green-900 text-green-300' : 'bg-red-900 text-red-300'}`}>
            {isOllamaConnected ? '✓ 已連接' : '✗ 未連接'}
          </div>
        </div>

        <div className="mb-4">
          <label className="block text-sm text-gray-300 mb-2">選擇模型</label>
          <select
            value={currentModel || ''}
            onChange={(e) => dispatch(setCurrentModel(e.target.value))}
            className="w-full bg-bg-dark/80 border border-warm-gold/10 rounded px-3 py-2 text-white"
            disabled={!isOllamaConnected || availableModels.length === 0}
          >
            <option value="">請選擇模型...</option>
            {availableModels.map(model => (
              <option key={model} value={model}>{model}</option>
            ))}
          </select>
        </div>

        <div className="mb-4">
          <label className="block text-sm text-gray-300 mb-2">測試提示詞</label>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full bg-bg-dark/80 border border-warm-gold/10 rounded px-3 py-2 text-white h-20"
            placeholder="輸入測試提示詞..."
          />
        </div>

        <div className="flex gap-4">
          <button
            onClick={handleTest}
            disabled={isGenerating || !currentModel || !isOllamaConnected}
            className="btn-primary"
          >
            {isGenerating ? '生成中...' : '測試基本生成'}
          </button>
          
          <button
            onClick={handleContextTest}
            disabled={isGenerating || !currentModel || !isOllamaConnected}
            className="btn-secondary"
          >
            {isGenerating ? '生成中...' : '測試上下文生成'}
          </button>
        </div>
      </div>

      {result && (
        <div className="bg-bg-light/50 backdrop-blur-sm border border-warm-gold/10 rounded-lg p-6">
          <h2 className="text-lg font-medium text-warm-gold mb-4">生成結果</h2>
          <div className="bg-bg-dark p-4 rounded text-white whitespace-pre-wrap">
            {result}
          </div>
        </div>
      )}
    </div>
  );
};

export default AITest;