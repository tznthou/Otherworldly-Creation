import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { SafeImage } from '../../../UI/SafeImage';
import SimpleErrorBoundary from '../../../UI/SimpleErrorBoundary';
import type { RootState, AppDispatch } from '../../../../store/store';
import type { IllustrationHistoryItem } from '../../../../types/illustration';
import { draftsHandled, fetchDrafts, setSelectedImageIds } from '../../../../store/slices/visualCreationSlice';
import { addNotification } from '../../../../store/slices/notificationSlice';
import { api } from '../../../../api';
import { formatDateTime } from '../../../../utils/dateUtils';
import { EbookPreparationPanel } from '../EbookPreparation/EbookPreparationPanel';
import { createPortal } from 'react-dom';
import DeleteConfirmationModal from '../DeleteConfirmation/DeleteConfirmationModal';
import type { DeleteIllustrationRequest } from '../../../../api/types';
import { useGalleryData } from '../../../../hooks/gallery/useGalleryData';
import GalleryHeader, { type GallerySort } from './components/GalleryHeader';
import { GalleryContent } from './components/GalleryContent';
import TrashPanel from './components/TrashPanel';
import ExportImagesDialog from './components/ExportImagesDialog';
import { serviceName } from '../../../../utils/illustrationLabels';
import { illustrationName } from '../../../../utils/illustrationName';
import { createLogger } from '../../../../utils/logger';

// 創建模組專用 logger
const log = createLogger('GalleryTab');

interface GalleryTabProps {
  className?: string;
}

const GalleryTab: React.FC<GalleryTabProps> = ({ className = '' }) => {
  const dispatch = useDispatch<AppDispatch>();
  
  // Redux 狀態
  const { drafts, selectedImageIds } = useSelector((state: RootState) => state.visualCreation);
  const currentProject = useSelector((state: RootState) => state.projects.currentProject);
  const characters = useSelector((state: RootState) => state.characters.characters);
  
  // 使用新的數據管理 Hook
  const {
    illustrationHistory,
    error: loadError,
    fetchIllustrationHistory,
    refetchData,
    updateIllustrationHistory,
  } = useGalleryData(currentProject);
  
  // 讀不到不等於一張都沒有
  const unreadable = loadError !== null && illustrationHistory.length === 0;

  // 本地狀態
  const selectedImages = useMemo(() => new Set(selectedImageIds), [selectedImageIds]);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [filterProvider, setFilterProvider] = useState('all');
  const [filterStatus, setFilterStatus] = useState<'all' | IllustrationHistoryItem['status']>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<GallerySort>('date');

  // 圖像預覽狀態
  const [previewImage, setPreviewImage] = useState<IllustrationHistoryItem | null>(null);
  
  // 模態框狀態
  const [showBatchExportModal, setShowBatchExportModal] = useState(false);
  const [showEbookPreparationPanel, setShowEbookPreparationPanel] = useState(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletingImages, setDeletingImages] = useState<Set<string>>(new Set()); // 標記正在刪除的圖片

  // 項目角色映射
  const projectCharacters = characters.filter(c => c.projectId === currentProject?.id);

  // 換書，或是草稿有變動（畫好、採用、丟掉）時重新讀
  useEffect(() => {
    if (currentProject) {
      fetchIllustrationHistory();
    }
  }, [currentProject, fetchIllustrationHistory, drafts]);

  // 過濾和排序插畫
  const getFilteredIllustrations = () => {
    const filtered = illustrationHistory.filter(item => {
      // 項目過濾
      if (currentProject && item.project_id !== currentProject.id) return false;
      
      // 提供商過濾
      if (filterProvider !== 'all' && item.provider !== filterProvider) return false;
      
      // 狀態過濾
      if (filterStatus !== 'all' && item.status !== filterStatus) return false;
      
      // 搜索過濾
      if (searchTerm) {
        const searchLower = searchTerm.toLowerCase();
        const matchesPrompt = item.original_prompt.toLowerCase().includes(searchLower) ||
                             item.display_name?.toLowerCase().includes(searchLower) ||
                             (item.enhanced_prompt && item.enhanced_prompt.toLowerCase().includes(searchLower));
        if (!matchesPrompt) return false;
      }
      
      return true;
    });

    return filtered.sort((a, b) => {
      switch (sortBy) {
        case 'provider':
          return a.provider.localeCompare(b.provider);
        case 'type':
          return a.model.localeCompare(b.model);
        default:
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
  };

  const filteredIllustrations = getFilteredIllustrations();
  const selectedDrafts = illustrationHistory.filter(item => item.status === 'draft' && selectedImages.has(item.id));
  const providers = [...new Set(illustrationHistory.map(item => item.provider))];
  
  const handlePreviewImage = useCallback((imageId: string) => {
    setPreviewImage(illustrationHistory.find(item => item.id === imageId) ?? null);
  }, [illustrationHistory]);

  // 關閉預覽
  const handleClosePreview = useCallback(() => {
    setPreviewImage(null);
  }, []);

  // 刪除選中的圖片
  const handleDeleteSelected = () => {
    if (selectedImages.size === 0) {
      dispatch(addNotification({
        type: 'warning',
        title: '無選擇項目',
        message: '請先選擇要刪除的圖片',
        duration: 3000
      }));
      return;
    }
    setShowDeleteConfirmation(true);
  };

  const handleConfirmDelete = async (request: DeleteIllustrationRequest) => {
    setIsDeleting(true);
    setDeletingImages(new Set(request.imageIds));
    try {
      const response = await api.illustration.deleteIllustrations(request);
      const deleted = new Set(response.deletedImageIds);
      updateIllustrationHistory(prev => prev.filter(item => !deleted.has(item.id)));
      dispatch(setSelectedImageIds(response.failedImageIds));
      dispatch(draftsHandled(response.deletedImageIds));
      dispatch(addNotification({
        type: response.failedCount === 0 ? 'success' : 'error',
        title: response.failedCount === 0 ? '刪除完成' : '有圖片沒刪掉',
        message: response.message ?? '',
        duration: response.failedCount === 0 ? 4000 : 0
      }));
      setShowDeleteConfirmation(false);
    } catch (error) {
      log.error('刪除圖片失敗:', error);
      dispatch(addNotification({
        type: 'error',
        title: '刪除失敗',
        message: error instanceof Error ? error.message : String(error),
        duration: 0
      }));
    } finally {
      setDeletingImages(new Set());
      setIsDeleting(false);
    }
  };

  // 關閉刪除確認對話框
  const handleCloseDeleteConfirmation = () => {
    if (!isDeleting) {
      setShowDeleteConfirmation(false);
    }
  };

  // 切換圖像選擇 - 使用 useCallback 防止無限重新渲染
  const toggleImageSelection = useCallback((imageId: string) => {
    const newSelected = new Set(selectedImages);
    if (newSelected.has(imageId)) {
      newSelected.delete(imageId);
    } else {
      newSelected.add(imageId);
    }
    dispatch(setSelectedImageIds(Array.from(newSelected)));
  }, [selectedImages, dispatch]);

  // 全選/取消全選
  const toggleSelectAll = () => {
    if (selectedImages.size === filteredIllustrations.length) {
      dispatch(setSelectedImageIds([]));
    } else {
      dispatch(setSelectedImageIds(filteredIllustrations.map(item => item.id)));
    }
  };

  // 格式化日期
  const formatDate = (dateString: string) => {
    return formatDateTime(dateString, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  };

  // 模態框處理函數
  const handleOpenBatchExport = () => setShowBatchExportModal(true);
  const handleCloseBatchExport = () => setShowBatchExportModal(false);
  // 電子書排版預備處理函數
  const handleOpenEbookPreparation = () => {
    if (!currentProject) {
      dispatch(addNotification({
        type: 'warning',
        title: '無專案選擇',
        message: '請先選擇一個專案才能進行電子書排版預備',
        duration: 3000
      }));
      return;
    }

    if (selectedImages.size === 0) {
      dispatch(addNotification({
        type: 'warning',
        title: '無選擇項目',
        message: '請先選擇要整理的圖片',
        duration: 3000
      }));
      return;
    }

    if (selectedDrafts.length > 0) {
      dispatch(addNotification({
        type: 'warning',
        title: '選到的圖裡有草稿',
        message: `有 ${selectedDrafts.length} 張還是草稿，匯出電子書時不會放進去。先按「採用草稿」再排版`,
      }));
      return;
    }

    setShowEbookPreparationPanel(true);
  };

  const handleAdoptSelected = async () => {
    const ids = selectedDrafts.map(({ id }) => id);
    try {
      const adopted = await api.illustration.adopt(ids);
      dispatch(draftsHandled(adopted));
      dispatch(addNotification(adopted.length === ids.length
        ? { type: 'success', title: `已採用 ${adopted.length} 張`, message: '匯出電子書時會放進去' }
        : { type: 'error', title: '有草稿沒有採用', message: `採用了 ${adopted.length} 張，另外 ${ids.length - adopted.length} 張已經不是草稿`, duration: 0 }));
      refetchData();
    } catch (error) {
      dispatch(addNotification({
        type: 'error', title: '沒有採用', message: error instanceof Error ? error.message : String(error), duration: 0,
      }));
    }
  };

  const handleCloseEbookPreparation = () => {
    setShowEbookPreparationPanel(false);
  };

  // 預覽導航：上一張/下一張
  const handlePreviewNavigation = useCallback((direction: 'prev' | 'next') => {
    if (!previewImage) return;
    
    const currentIndex = filteredIllustrations.findIndex(item => item.id === previewImage.id);
    if (currentIndex === -1) return;
    
    let newIndex;
    if (direction === 'prev') {
      newIndex = currentIndex > 0 ? currentIndex - 1 : filteredIllustrations.length - 1;
    } else {
      newIndex = currentIndex < filteredIllustrations.length - 1 ? currentIndex + 1 : 0;
    }
    
    setPreviewImage(filteredIllustrations[newIndex]);
  }, [previewImage, filteredIllustrations]);

  // 預覽鍵盤事件處理
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!previewImage) return;
      
      switch (event.key) {
        case 'Escape':
          handleClosePreview();
          break;
        case 'ArrowLeft':
          handlePreviewNavigation('prev');
          break;
        case 'ArrowRight':
          handlePreviewNavigation('next');
          break;
      }
    };

    if (previewImage) {
      document.addEventListener('keydown', handleKeyDown);
    }
    
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [previewImage, handlePreviewNavigation, handleClosePreview]);

  const selectedImageIdsArray = Array.from(selectedImages);

  return (
    <div className={`gallery-tab flex flex-col h-full min-h-screen ${className}`}>
      {/* 頂部控制欄 */}
      <GalleryHeader
        currentProject={currentProject}
        unreadable={unreadable}
        filteredIllustrations={filteredIllustrations}
        selectedImages={selectedImages}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        filterProvider={filterProvider}
        setFilterProvider={setFilterProvider}
        filterStatus={filterStatus}
        setFilterStatus={setFilterStatus}
        sortBy={sortBy}
        setSortBy={setSortBy}
        viewMode={viewMode}
        setViewMode={setViewMode}
        toggleSelectAll={toggleSelectAll}
        providers={providers}
        selectedDraftCount={selectedDrafts.length}
        onAdoptSelected={handleAdoptSelected}
        onOpenEbookPreparation={handleOpenEbookPreparation}
        onOpenBatchExport={handleOpenBatchExport}
        onDeleteSelected={handleDeleteSelected}
        onOpenTrash={() => setShowTrash(true)}
      />

      {loadError && (
        <div role="alert" className="flex-shrink-0 mb-4 p-3 bg-red-900/30 border border-red-700/50 rounded-lg text-red-300 text-sm">
          讀不到插畫：{loadError}
          <button onClick={refetchData} className="ml-3 underline">再試一次</button>
        </div>
      )}

      {/* 主要內容區域 - 添加 flex-1 來占滿剩餘高度 */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {!unreadable && (
          <GalleryContent
            illustrations={filteredIllustrations}
            selectedImages={selectedImages}
            onToggleSelection={toggleImageSelection}
            onPreview={handlePreviewImage}
            deletingImages={deletingImages}
            viewMode={viewMode}
          />
        )}
      </div>

      {/* 使用提示 */}
      <div className="flex-shrink-0 mt-3 text-xs text-text-secondary">
        <p>💡 <strong>圖庫說明：</strong></p>
        <p>• 點圖片可以選取，可以一次匯出、刪除好幾張</p>
        <p>• 搜索會比對提示詞和圖片名稱</p>
        <p>• 滑鼠移到圖片上，按 🔍 看大圖，ESC 關閉，← → 切換</p>
        <p>• 切換網格/列表視圖以適應不同的瀏覽需求</p>
      </div>

      {/* 圖像預覽 Modal */}
      {previewImage && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={handleClosePreview}
        >
          <div 
            role="dialog"
            aria-modal="true"
            aria-label="看大圖"
            className="relative max-w-[90vw] max-h-[90vh] bg-bg-dark rounded-lg shadow-2xl border border-warm-gold/10"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 關閉按鈕 */}
            <button
              onClick={handleClosePreview}
              className="absolute top-4 right-4 z-10 w-8 h-8 flex items-center justify-center bg-bg-dark/80 hover:bg-bg-light text-white rounded-full transition-colors"
              title="關閉預覽 (ESC)"
            >
              ✕
            </button>

            {/* 導航按鈕 */}
            {filteredIllustrations.length > 1 && (
              <>
                <button
                  onClick={() => handlePreviewNavigation('prev')}
                  className="absolute left-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 flex items-center justify-center bg-bg-dark/80 hover:bg-bg-light text-white rounded-full transition-colors"
                  title="上一張 (←)"
                >
                  ←
                </button>
                <button
                  onClick={() => handlePreviewNavigation('next')}
                  className="absolute right-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 flex items-center justify-center bg-bg-dark/80 hover:bg-bg-light text-white rounded-full transition-colors"
                  title="下一張 (→)"
                >
                  →
                </button>
              </>
            )}

            <div className="flex flex-col">
              {/* 圖像區域 */}
              <div className="flex-1 p-6 pb-0">
                <SafeImage
                  localFilePath={previewImage.full_path || previewImage.image_path || undefined}
                  alt={previewImage.original_prompt}
                  className="w-full h-full object-contain max-h-[60vh] rounded"
                  onLoad={() => log.debug('預覽圖像載入完成')}
                  onError={() => log.error('預覽圖像載入失敗')}
                  fallbackIcon="🖼️"
                />
              </div>

              {/* 圖像信息 */}
              <div className="p-6 pt-4 border-t border-warm-gold/10">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex-1 min-w-0 mr-4">
                    <h3 className="text-lg font-semibold text-white mb-2 line-clamp-2">
                      {illustrationName(previewImage)}
                    </h3>
                    
                    <div className="flex flex-wrap gap-2 mb-3">
                      <span className="px-2 py-1 rounded-full text-xs bg-gold-600 text-bg-dark">
                        {serviceName(previewImage.provider)}
                      </span>
                      <span className="px-2 py-1 rounded-full text-xs bg-bg-light text-white">
                        {previewImage.model}
                      </span>
                      <span className="px-2 py-1 rounded-full text-xs bg-bg-light text-white">
                        {previewImage.width}×{previewImage.height}
                      </span>
                    </div>

                    <div className="text-sm text-text-secondary/80 space-y-1">
                      <p>創建時間：{formatDate(previewImage.created_at)}</p>
                      {previewImage.character_id && (
                        <p>關聯角色：{projectCharacters.find(c => c.id === previewImage.character_id)?.name || '未知角色'}</p>
                      )}
                    </div>
                  </div>

                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      
      {showBatchExportModal && (
        <ExportImagesDialog imageIds={selectedImageIdsArray} onClose={handleCloseBatchExport} />
      )}

      {/* 電子書排版預備面板 */}
      {showEbookPreparationPanel && currentProject && createPortal(
        <div
          className="fixed inset-0 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          style={{ zIndex: 99999 }}
          onClick={handleCloseEbookPreparation}
        >
          <div
            className="relative w-full max-w-7xl max-h-[90vh] overflow-y-auto bg-bg-dark rounded-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <EbookPreparationPanel
              selectedImageIds={selectedImageIdsArray}
              illustrations={filteredIllustrations}
              onClose={handleCloseEbookPreparation}
              onRenamed={refetchData}
              className="w-full h-full"
            />
          </div>
        </div>,
        document.body
      )}

      {showTrash && currentProject && (
        <TrashPanel
          projectId={currentProject.id}
          onClose={() => setShowTrash(false)}
          onChanged={() => {
            refetchData();
            dispatch(fetchDrafts(currentProject.id));
          }}
        />
      )}

      {/* 刪除確認對話框 */}
      <DeleteConfirmationModal
        isOpen={showDeleteConfirmation}
        selectedImages={filteredIllustrations.filter(img => selectedImages.has(img.id))}
        onClose={handleCloseDeleteConfirmation}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
      />
    </div>
  );
};

// 用錯誤邊界包裝組件以防止崩潰
const GalleryTabWithErrorBoundary: React.FC<GalleryTabProps> = (props) => {
  return (
    <SimpleErrorBoundary context="圖庫管理">
      <GalleryTab {...props} />
    </SimpleErrorBoundary>
  );
};

export default GalleryTabWithErrorBoundary;