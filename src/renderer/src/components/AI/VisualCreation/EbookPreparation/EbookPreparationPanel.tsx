import React, { useState, useEffect, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '../../../../store/store';
import { addNotification } from '../../../../store/slices/notificationSlice';
import { illustrationAPI, RenameRequest } from '../../../../api/illustration';
import { IllustrationHistoryItem } from '../../../../types/illustration';
import BatchRenamePanel from './components/BatchRenamePanel';
import MetadataAnalysisPanel from './components/MetadataAnalysisPanel';
import DragDropClassificationPanel, { ImageCategory } from './components/DragDropClassificationPanel';
import ChapterConfigurationPanel from './components/ChapterConfigurationPanel';
import SimplePreviewPanel from './components/SimplePreviewPanel';
import { createLogger } from '../../../../utils/logger';
import { formatFileSize } from '../../../../utils/format';

// 創建模組專用 logger
const log = createLogger('EbookPreparationPanel');

interface EbookPreparationPanelProps {
  selectedImageIds: string[];
  illustrations: IllustrationHistoryItem[];
  onClose: () => void;
  onRenamed?: () => void;
  className?: string;
}

/**
 * 電子書排版預備面板 - 獨立的圖片預處理工具
 * 不影響現有的 EPUB/PDF 輸出功能，僅作為預處理和組織工具
 */
export const EbookPreparationPanel: React.FC<EbookPreparationPanelProps> = ({
  selectedImageIds,
  illustrations,
  onClose,
  onRenamed,
  className = ''
}) => {
  const [activeTab, setActiveTab] = useState<'organize' | 'configure' | 'preview'>('organize');
  const [organizeSubTab, setOrganizeSubTab] = useState<'rename' | 'metadata' | 'classify'>('rename');

  const dispatch = useDispatch<AppDispatch>();

  // 從 Redux 取得目前專案
  const currentProject = useSelector((state: RootState) => state.projects.currentProject);

  // 過濾選中的圖片
  const selectedImages = useMemo(() => {
    return illustrations.filter(img => selectedImageIds.includes(img.id));
  }, [illustrations, selectedImageIds]);

  // 統計資訊
  const stats = useMemo(() => {
    return {
      totalImages: selectedImages.length,
      completedImages: selectedImages.filter(img => img.status === 'completed').length,
      totalSize: selectedImages.reduce((sum, img) => sum + (img.file_size_bytes || 0), 0),
      avgDimensions: {
        width: Math.round(selectedImages.reduce((sum, img) => sum + (img.width || 0), 0) / selectedImages.length) || 0,
        height: Math.round(selectedImages.reduce((sum, img) => sum + (img.height || 0), 0) / selectedImages.length) || 0
      }
    };
  }, [selectedImages]);

  // Tab 配置
  const tabs = [
    {
      id: 'organize' as const,
      name: '圖片整理',
      icon: '🏷️',
      description: '批次重命名和元資料分析'
    },
    {
      id: 'configure' as const,
      name: '章節配置',
      icon: '📖',
      description: '設定圖片在電子書中的位置'
    },
    {
      id: 'preview' as const,
      name: '排版預覽',
      icon: '👁️',
      description: '預覽電子書排版效果'
    }
  ];

  // 子標籤配置（僅用於 organize）
  const organizeSubTabs = [
    {
      id: 'rename' as const,
      name: '批次重命名',
      icon: '🏷️',
      description: '智能重命名和分類'
    },
    {
      id: 'metadata' as const,
      name: '元資料分析',
      icon: '📊',
      description: '圖片品質和適用性分析'
    },
    {
      id: 'classify' as const,
      name: '拖放分類',
      icon: '🗂️',
      description: '拖拽圖片進行分類整理'
    }
  ];

  useEffect(() => {
    log.debug('🚀 [EbookPreparationPanel] 初始化，選中圖片：', selectedImages.length);
  }, [selectedImages.length]);

  const handleRename = async (operations: RenameRequest[]) => {
    try {
      const result = await illustrationAPI.batchRename(operations);
      const failure = result.results.find(r => !r.success);
      dispatch(addNotification({
        type: failure ? 'error' : 'success',
        title: failure ? '有圖片沒改到名稱' : '重新命名完成',
        message: failure
          ? `成功 ${result.success_count} 張，失敗 ${result.failure_count} 張：${failure.error}`
          : `已更新 ${result.success_count} 張圖片的名稱`,
        duration: failure ? 0 : 4000
      }));
      if (result.success_count > 0) onRenamed?.();
    } catch (error) {
      log.error('批次重新命名失敗:', error);
      dispatch(addNotification({
        type: 'error',
        title: '重新命名失敗',
        message: error instanceof Error ? error.message : String(error),
        duration: 0
      }));
    }
  };

  const handleClassificationChange = (classifications: Record<string, ImageCategory>) => {
    // 分類結果目前僅存在於子元件的本地狀態，切換分頁即遺失
    log.debug('拖放分類（尚未持久化）', classifications);
  };

  const renderOrganizeContent = () => {
    return (
      <div className="space-y-6">
        {/* 統計面板 */}
        <div className="bg-bg-light/50 backdrop-blur-sm rounded-lg p-4">
          <h4 className="text-base font-medium text-text-secondary/20 mb-3 flex items-center">
            <span className="text-xl mr-2">📊</span>
            圖片統計
          </h4>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
            <div className="bg-bg-light/40 p-3 rounded">
              <div className="text-text-secondary/80">總數量</div>
              <div className="text-lg font-semibold text-text-secondary/20">{stats.totalImages}</div>
            </div>
            <div className="bg-bg-light/40 p-3 rounded">
              <div className="text-text-secondary/80">已完成</div>
              <div className="text-lg font-semibold text-green-400">{stats.completedImages}</div>
            </div>
            <div className="bg-bg-light/40 p-3 rounded">
              <div className="text-text-secondary/80">總大小</div>
              <div className="text-lg font-semibold text-text-secondary/20">{formatFileSize(stats.totalSize)}</div>
            </div>
            <div className="bg-bg-light/40 p-3 rounded">
              <div className="text-text-secondary/80">平均尺寸</div>
              <div className="text-lg font-semibold text-text-secondary/20">
                {stats.avgDimensions.width}×{stats.avgDimensions.height}
              </div>
            </div>
          </div>
        </div>

        {/* 功能說明 */}
        <div className="bg-gradient-to-r from-blue-900/30 to-purple-900/30 border border-warm-gold/40 rounded-lg p-4">
          <h4 className="text-warm-gold font-medium mb-2 flex items-center">
            <span className="text-xl mr-2">💡</span>
            功能說明
          </h4>
          <p className="text-warm-gold/80 text-sm mb-3">
            這是一個獨立的電子書排版預備工具，幫助您組織和準備圖片，<strong>不會影響現有的完美 PDF 輸出功能</strong>。
          </p>
          <ul className="text-warm-gold/80 text-sm space-y-1">
            <li>• <strong>批次重命名：</strong>智能重命名和分類整理</li>
            <li>• <strong>元資料分析：</strong>圖片品質和電子書適用性評估</li>
            <li>• <strong>拖放分類：</strong>直觀的拖拽式圖片分類管理</li>
          </ul>
        </div>

        {/* 子標籤導航 */}
        <div className="bg-bg-light/50 backdrop-blur-sm rounded-lg p-4">
          <div className="flex space-x-1 mb-4">
            {organizeSubTabs.map(subTab => (
              <button
                key={subTab.id}
                onClick={() => setOrganizeSubTab(subTab.id)}
                className={`flex-1 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  organizeSubTab === subTab.id
                    ? 'bg-warm-gold/50 text-black'
                    : 'bg-bg-light/40 text-text-secondary hover:bg-bg-dark/80'
                }`}
              >
                <span className="mr-2">{subTab.icon}</span>
                {subTab.name}
              </button>
            ))}
          </div>

          {/* 子標籤內容 */}
          {organizeSubTab === 'rename' && (
            <BatchRenamePanel
              selectedImages={selectedImages}
              onRename={handleRename}
            />
          )}

          {organizeSubTab === 'metadata' && (
            <MetadataAnalysisPanel
              selectedImages={selectedImages}
            />
          )}

          {organizeSubTab === 'classify' && (
            <DragDropClassificationPanel
              selectedImages={selectedImages}
              onClassificationChange={handleClassificationChange}
            />
          )}
        </div>
      </div>
    );
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'organize':
        return renderOrganizeContent();

      case 'configure':
        if (!currentProject) {
          return (
            <div className="space-y-6">
              <div className="bg-bg-light/50 backdrop-blur-sm rounded-lg p-6 text-center">
                <div className="text-6xl mb-4">📚</div>
                <h3 className="text-xl font-semibold text-text-secondary/40 mb-2">請先選擇專案</h3>
                <p className="text-text-secondary/80">章節配置需要先選擇一個專案</p>
              </div>
            </div>
          );
        }
        return (
          <ChapterConfigurationPanel
            selectedImages={selectedImages}
            projectId={currentProject.id}
          />
        );

      case 'preview':
        if (!currentProject) {
          return (
            <div className="space-y-6">
              <div className="bg-bg-light/50 backdrop-blur-sm rounded-lg p-6 text-center">
                <div className="text-6xl mb-4">📚</div>
                <h3 className="text-xl font-semibold text-text-secondary/40 mb-2">請先選擇專案</h3>
                <p className="text-text-secondary/80">排版預覽需要先選擇一個專案</p>
              </div>
            </div>
          );
        }
        return (
          <SimplePreviewPanel
            selectedImages={selectedImages}
            projectId={currentProject.id}
          />
        );

      default:
        return null;
    }
  };

  return (
    <div className={`bg-bg-dark rounded-xl border border-warm-gold/10 ${className}`}>
      {/* 標題欄 */}
      <div className="flex items-center justify-between p-6 border-b border-warm-gold/10">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 bg-gradient-to-br from-purple-500 to-blue-600 rounded-lg flex items-center justify-center text-xl">
            📚
          </div>
          <div>
            <h2 className="text-xl font-semibold text-text-secondary/20">電子書排版預備</h2>
            <p className="text-sm text-text-secondary/80">智能圖片整理與排版配置工具</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-text-secondary/80 hover:text-text-secondary/40 p-2 rounded-lg hover:bg-bg-light/50 backdrop-blur-sm transition-colors"
          title="關閉"
        >
          ✕
        </button>
      </div>

      {/* Tab 導航 */}
      <div className="border-b border-warm-gold/10">
        <div className="flex px-6">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`
                flex items-center space-x-2 px-4 py-3 border-b-2 text-sm font-medium transition-colors
                ${activeTab === tab.id
                  ? 'border-warm-gold text-warm-gold bg-warm-gold/50/10'
                  : 'border-transparent text-text-secondary/80 hover:text-text-secondary/40 hover:bg-bg-light/50 backdrop-blur-sm'
                }
              `}
            >
              <span className="text-base">{tab.icon}</span>
              <span>{tab.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tab 內容 */}
      <div className="p-6 min-h-96">
        {renderTabContent()}
      </div>

      {/* 底部操作欄 */}
      <div className="border-t border-warm-gold/10 px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="text-sm text-text-secondary/80">
            已選擇 {selectedImages.length} 張圖片用於電子書排版
          </div>
          <div className="flex items-center space-x-3">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-text-secondary bg-bg-light/50 backdrop-blur-sm hover:bg-bg-dark/80 rounded-lg transition-colors"
            >
              關閉
            </button>
            {/* 這個按鈕從未綁定 onClick，點了不會有任何事發生。
                在真正的處理流程接上之前，明確停用並標示，避免誤導使用者。 */}
            <button
              disabled
              title="批次處理流程尚未實作"
              className="px-4 py-2 text-sm font-medium text-white bg-gradient-to-r from-purple-600 to-blue-600 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors"
            >
              開始處理（尚未實作）
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};