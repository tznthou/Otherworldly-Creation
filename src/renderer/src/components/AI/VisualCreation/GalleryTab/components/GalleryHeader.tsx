import React from 'react';
import type { Project } from '../../../../../api/models';
import type { IllustrationHistoryItem } from '../../../../../types/illustration';
import { serviceName, statusName } from '../../../../../utils/illustrationLabels';

export type GallerySort = 'date' | 'provider' | 'type';

type StatusFilter = 'all' | IllustrationHistoryItem['status'];

interface GalleryHeaderProps {
  currentProject: Project | null;
  unreadable: boolean;
  filteredIllustrations: IllustrationHistoryItem[];
  selectedImages: Set<string>;
  
  // 搜索和過濾
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  /** 這本書的圖用過哪些服務 */
  providers: string[];
  filterProvider: string;
  setFilterProvider: (provider: string) => void;
  filterStatus: StatusFilter;
  setFilterStatus: (status: StatusFilter) => void;
  sortBy: GallerySort;
  setSortBy: (sort: GallerySort) => void;
  
  // 視圖控制
  viewMode: 'grid' | 'list';
  setViewMode: (mode: 'grid' | 'list') => void;
  toggleSelectAll: () => void;
  
  // 操作按鈕
  selectedDraftCount: number;
  onAdoptSelected: () => void;
  onOpenEbookPreparation: () => void;
  onOpenBatchExport: () => void;
  onDeleteSelected: () => void;
  onOpenTrash: () => void;
}

const GalleryHeader: React.FC<GalleryHeaderProps> = ({
  currentProject,
  unreadable,
  filteredIllustrations,
  selectedImages,
  searchTerm,
  setSearchTerm,
  providers,
  filterProvider,
  setFilterProvider,
  filterStatus,
  setFilterStatus,
  sortBy,
  setSortBy,
  viewMode,
  setViewMode,
  toggleSelectAll,
  selectedDraftCount,
  onAdoptSelected,
  onOpenEbookPreparation,
  onOpenBatchExport,
  onDeleteSelected,
  onOpenTrash,
}) => {
  return (
    <div className="flex-shrink-0 bg-bg-light/50 backdrop-blur-sm/30 rounded-lg p-4 mb-4 border border-warm-gold/10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        {/* 搜索和過濾器 */}
        <div className="flex flex-wrap gap-2 flex-1 basis-96">
          {/* 搜索框 */}
          <div className="flex-1 min-w-56">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="搜索插畫（提示詞、圖片名稱）..."
              className="w-full px-3 py-2 bg-bg-dark/80 border border-warm-gold/10 rounded text-white placeholder-gray-400 text-sm"
            />
          </div>
          
          {/* 過濾器 */}
          <div className="flex flex-wrap gap-2">
            <select
              value={filterProvider}
              onChange={(e) => setFilterProvider(e.target.value)}
              className="px-3 py-2 bg-bg-dark/80 border border-warm-gold/10 rounded text-white text-sm"
            >
              <option value="all">所有服務</option>
              {providers.map(provider => <option key={provider} value={provider}>{serviceName(provider)}</option>)}
            </select>
            
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as StatusFilter)}
              className="px-3 py-2 bg-bg-dark/80 border border-warm-gold/10 rounded text-white text-sm"
            >
              <option value="all">所有狀態</option>
              {(['draft', 'completed', 'failed'] as const).map(status => (
                <option key={status} value={status}>{statusName(status)}</option>
              ))}
            </select>
            
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as GallerySort)}
              className="px-3 py-2 bg-bg-dark/80 border border-warm-gold/10 rounded text-white text-sm"
            >
              <option value="date">按日期排序</option>
              <option value="provider">按服務排序</option>
              <option value="type">按模型排序</option>
            </select>
          </div>
        </div>
        
        {/* 視圖控制和操作 */}
        <div className="flex items-center gap-2">
          {/* 視圖模式切換 */}
          <div className="flex bg-bg-dark/80 rounded p-1">
            <button
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1 text-sm rounded transition-colors ${
                viewMode === 'grid' 
                  ? 'bg-gold-600 text-bg-dark' 
                  : 'text-text-secondary hover:text-white'
              }`}
            >
              🔳 網格
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`px-3 py-1 text-sm rounded transition-colors ${
                viewMode === 'list' 
                  ? 'bg-gold-600 text-bg-dark' 
                  : 'text-text-secondary hover:text-white'
              }`}
            >
              📋 列表
            </button>
          </div>
          
          <button
            onClick={onOpenTrash}
            className="px-3 py-1 bg-bg-dark/80 hover:bg-bg-light text-text-secondary rounded text-sm transition-colors"
          >
            🗑️ 垃圾桶
          </button>

          {/* 選擇控制 */}
          <button
            onClick={toggleSelectAll}
            className="px-3 py-1 bg-bg-dark/80 hover:bg-bg-light text-text-secondary rounded text-sm transition-colors"
          >
            {filteredIllustrations.length > 0 && selectedImages.size === filteredIllustrations.length ? '取消全選' : '全選'}
          </button>
        </div>
      </div>
      
      {/* 統計信息 */}
      <div className="flex items-center justify-between mt-3 pt-3 border-t border-warm-gold/10/50">
        <div className="flex items-center space-x-4 text-sm text-text-secondary/80">
          <span>{unreadable ? '讀不到張數' : `總共 ${filteredIllustrations.length} 張插畫`}</span>
          <span>•</span>
          <span>已選擇 {selectedImages.size} 張</span>
          {currentProject && (
            <>
              <span>•</span>
              <span>專案: {currentProject.name}</span>
            </>
          )}
        </div>
        
        {selectedImages.size > 0 && (
          <div className="flex items-center space-x-3">
            {/* 對選取的圖片 */}
            <div className="flex items-center space-x-2">
              {selectedDraftCount > 0 && (
                <button onClick={onAdoptSelected} className="px-3 py-1 bg-green-700 hover:bg-green-800 text-white rounded text-sm transition-colors">
                  採用草稿 ({selectedDraftCount})
                </button>
              )}

              {/* 電子書排版功能 */}
              <div className="flex items-center space-x-2 mr-2 pr-2 border-r border-warm-gold/10">
                <button
                  onClick={onOpenEbookPreparation}
                  className="px-3 py-1 bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-700 hover:to-blue-700 text-white rounded text-sm transition-colors flex items-center gap-1"
                  title="改圖片名稱，並決定圖片放在哪一章"
                >
                  📚 電子書排版 ({selectedImages.size})
                </button>
              </div>
              
              {/* 匯出 */}
              <button
                onClick={onOpenBatchExport}
                className="px-3 py-1 bg-gold-600 hover:bg-gold-700 text-bg-dark rounded text-sm transition-colors"
              >
                📥 匯出 ({selectedImages.size})
              </button>
              <button 
                onClick={onDeleteSelected}
                className="px-3 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-sm transition-colors"
                title="刪除選中的圖片，可選擇移到垃圾桶或永久刪除"
              >
                🗑️ 刪除選中
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default GalleryHeader;