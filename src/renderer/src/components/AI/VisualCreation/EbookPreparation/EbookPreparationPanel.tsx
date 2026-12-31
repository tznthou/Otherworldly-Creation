import React, { useState, useEffect, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '../../../../store/store';
import { fetchChaptersByProjectId } from '../../../../store/slices/chaptersSlice';
import { addNotification } from '../../../../store/slices/notificationSlice';
import { api } from '../../../../api';
import type { IllustrationHistoryItem, RenameRequest } from '../../../../types/illustration';
import BatchRenamePanel from './components/BatchRenamePanel';
import ImageInfoPanel from './components/ImageInfoPanel';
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
  const [organizeSubTab, setOrganizeSubTab] = useState<'rename' | 'metadata'>('rename');

  const dispatch = useDispatch<AppDispatch>();

  // 從 Redux 取得目前專案
  const currentProject = useSelector((state: RootState) => state.projects.currentProject);
  const projectId = currentProject?.id;
  const hasChapters = useSelector((state: RootState) => state.chapters.chapters.some(c => c.projectId === projectId));

  useEffect(() => {
    if (projectId && !hasChapters) dispatch(fetchChaptersByProjectId(projectId));
  }, [dispatch, projectId, hasChapters]);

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
      description: '改名與查看圖片資訊'
    },
    {
      id: 'configure' as const,
      name: '章節配置',
      icon: '📖',
      description: '安排圖片要放在哪一章'
    },
    {
      id: 'preview' as const,
      name: '排版預覽',
      icon: '👁️',
      description: '看看安排的樣子'
    }
  ];

  // 子標籤配置（僅用於 organize）
  const organizeSubTabs = [
    { id: 'rename' as const, name: '批次改名', icon: '🏷️' },
    { id: 'metadata' as const, name: '圖片資訊', icon: '📊' }
  ];

  useEffect(() => {
    log.debug('🚀 [EbookPreparationPanel] 初始化，選中圖片：', selectedImages.length);
  }, [selectedImages.length]);

  const handleRename = async (operations: RenameRequest[]) => {
    try {
      const result = await api.illustration.batchRename(operations);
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

  const renderOrganizeContent = () => {
    return (
      <div className="space-y-6">
        {/* 統計面板 */}
        <div className="bg-bg-light/50 backdrop-blur-sm rounded-lg p-4">
          <h4 className="text-base font-medium text-text-primary mb-3 flex items-center">
            <span className="text-xl mr-2">📊</span>
            圖片統計
          </h4>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
            <div className="bg-bg-light/40 p-3 rounded">
              <div className="text-text-secondary/80">總數量</div>
              <div className="text-lg font-semibold text-text-primary">{stats.totalImages}</div>
            </div>
            <div className="bg-bg-light/40 p-3 rounded">
              <div className="text-text-secondary/80">已完成</div>
              <div className="text-lg font-semibold text-green-400">{stats.completedImages}</div>
            </div>
            <div className="bg-bg-light/40 p-3 rounded">
              <div className="text-text-secondary/80">總大小</div>
              <div className="text-lg font-semibold text-text-primary">{formatFileSize(stats.totalSize)}</div>
            </div>
            <div className="bg-bg-light/40 p-3 rounded">
              <div className="text-text-secondary/80">平均尺寸</div>
              <div className="text-lg font-semibold text-text-primary">
                {stats.avgDimensions.width}×{stats.avgDimensions.height}
              </div>
            </div>
          </div>
        </div>

        {/* 功能說明 */}
        <div className="bg-gradient-to-r from-blue-900/30 to-purple-900/30 border border-warm-gold/40 rounded-lg p-4">
          <h4 className="text-warm-gold font-medium mb-2 flex items-center">
            <span className="text-xl mr-2">💡</span>
            這裡能做什麼
          </h4>
          <ul className="text-warm-gold/80 text-sm space-y-1">
            <li>• <strong>批次改名：</strong>一次改好多張圖在圖庫裡的名稱</li>
            <li>• <strong>圖片資訊：</strong>尺寸、方向與檔案大小，看哪幾張放大會糊</li>
            <li>• <strong>章節配置：</strong>安排圖片放在哪一章，再到「排版預覽」看樣子</li>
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
            <ImageInfoPanel
              selectedImages={selectedImages}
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
                <h3 className="text-xl font-semibold text-text-secondary mb-2">請先選擇專案</h3>
                <p className="text-text-secondary/80">章節配置需要先選擇一個專案</p>
              </div>
            </div>
          );
        }
        return (
          <ChapterConfigurationPanel
            selectedImages={selectedImages}
            illustrations={illustrations}
            projectId={currentProject.id}
          />
        );

      case 'preview':
        if (!currentProject) {
          return (
            <div className="space-y-6">
              <div className="bg-bg-light/50 backdrop-blur-sm rounded-lg p-6 text-center">
                <div className="text-6xl mb-4">📚</div>
                <h3 className="text-xl font-semibold text-text-secondary mb-2">請先選擇專案</h3>
                <p className="text-text-secondary/80">排版預覽需要先選擇一個專案</p>
              </div>
            </div>
          );
        }
        return (
          <SimplePreviewPanel
            illustrations={illustrations}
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
            <h2 className="text-xl font-semibold text-text-primary">電子書排版預備</h2>
            <p className="text-sm text-text-secondary/80">整理圖片名稱，安排圖片放在哪一章</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-text-secondary/80 hover:text-text-primary p-2 rounded-lg hover:bg-bg-light/50 backdrop-blur-sm transition-colors"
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
                  ? 'border-warm-gold text-warm-gold bg-warm-gold/10'
                  : 'border-transparent text-text-secondary/80 hover:text-text-primary hover:bg-bg-light/50 backdrop-blur-sm'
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
          </div>
        </div>
      </div>
    </div>
  );
};