import React, { useRef, useState, useEffect } from 'react';
import { SafeImage } from '../../../../UI/SafeImage';
import type { IllustrationHistoryItem } from '../../../../../types/illustration';
import VirtualizedImageGrid from '../VirtualizedImageGrid';
import { formatDateTime } from '../../../../../utils/dateUtils';
import { illustrationName } from '../../../../../utils/illustrationName';

interface GalleryContentProps {
  illustrations: IllustrationHistoryItem[];
  selectedImages: Set<string>;
  onToggleSelection: (imageId: string) => void;
  onPreview: (imageId: string) => void;
  deletingImages?: Set<string>;
  viewMode?: 'grid' | 'list';
}

const MIN_WIDTH = 300;
const MIN_HEIGHT = 200;

export const GalleryContent: React.FC<GalleryContentProps> = ({
  illustrations,
  selectedImages,
  onToggleSelection,
  onPreview,
  deletingImages = new Set(),
  viewMode = 'grid',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver(([entry]) => {
      setSize({
        width: Math.max(entry.contentRect.width, MIN_WIDTH),
        height: Math.max(entry.contentRect.height, MIN_HEIGHT),
      });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const renderContent = () => {
    if (illustrations.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center h-64 text-text-secondary/80">
          <p className="text-lg mb-2">沒有找到符合條件的圖片</p>
          <p className="text-sm opacity-60">換個搜尋條件，或先到「創建」產生插畫</p>
        </div>
      );
    }

    if (viewMode === 'grid') {
      return (
        <VirtualizedImageGrid
          illustrations={illustrations}
          selectedImages={selectedImages}
          onToggleSelection={onToggleSelection}
          onPreview={onPreview}
          containerWidth={size.width}
          containerHeight={size.height}
          deletingImages={deletingImages}
        />
      );
    }

    return (
      <div className="p-4 space-y-4 overflow-y-auto h-full">
        {illustrations.map((item) => {
          const isSelected = selectedImages.has(item.id);
          const isDeleting = deletingImages.has(item.id);

          return (
            <div
              key={item.id}
              className={`
                flex bg-bg-light/50 backdrop-blur-sm rounded-lg p-4 transition-all duration-200
                ${isSelected ? 'ring-2 ring-primary-500 bg-primary-500/10' : 'hover:bg-bg-dark/80'}
                ${isDeleting ? 'opacity-50 pointer-events-none' : ''}
              `}
              onClick={() => !isDeleting && onToggleSelection(item.id)}
            >
              <div className="relative w-32 h-32 flex-shrink-0 mr-4">
                {item.image_url || item.image_path || item.full_path ? (
                  <>
                    <SafeImage
                      key={`safe-image-list-${item.id}`}
                      imageUrl={item.image_url && item.image_url.startsWith('http') ? item.image_url : undefined}
                      localFilePath={item.full_path || item.image_path}
                      alt={illustrationName(item)}
                      className="w-full h-full object-cover rounded"
                      loading="lazy"
                      fallbackIcon="🎨"
                    />
                    {isSelected && (
                      <div className="absolute inset-0 bg-primary-500/20 rounded flex items-center justify-center">
                        <svg className="w-8 h-8 text-primary-400" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                        </svg>
                      </div>
                    )}
                    {isDeleting && (
                      <div className="absolute inset-0 bg-red-500/20 rounded flex items-center justify-center">
                        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-red-400"></div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="w-full h-full bg-bg-dark/80 rounded flex items-center justify-center">
                    <span className="text-2xl text-text-secondary">🎨</span>
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <h3 className="text-sm font-medium text-text-primary truncate">
                    {illustrationName(item)}
                  </h3>
                  <button
                    type="button"
                    aria-label="看大圖"
                    title="看大圖"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPreview(item.id);
                    }}
                    className="px-1.5 py-0.5 rounded bg-bg-dark/80 hover:bg-bg-light text-xs"
                  >
                    🔍
                  </button>
                </div>

                <div className="space-y-1 text-xs text-text-secondary/80">
                  <div className="flex items-center justify-between">
                    <span>模型: {item.model || 'unknown'}</span>
                    <span>{item.width || 0}×{item.height || 0}</span>
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span>狀態: {item.status === 'completed' ? '完成' : item.status}</span>
                    <span>
                      {item.file_size_bytes 
                        ? `${Math.round(item.file_size_bytes / 1024)} KB` 
                        : '未知大小'
                      }
                    </span>
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span>{formatDateTime(item.created_at)}</span>
                    {item.user_rating && (
                      <div className="flex items-center">
                        <span>⭐</span>
                        <span className="ml-1">{item.user_rating}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div ref={containerRef} className="w-full h-full overflow-hidden">
      {renderContent()}
    </div>
  );
};
