// 只顯示存在這台電腦的圖片。產圖服務的網址裡帶著提示詞，每看一次就會再送出去一次。
import React, { useState, useEffect } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { api } from '../../api';
import { createLogger } from '../../utils/logger';

// 創建模組專用 logger
const log = createLogger('SafeImage');

interface SafeImageProps {
  localFilePath?: string;
  src?: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  onLoad?: () => void;
  onError?: () => void;
  loading?: 'lazy' | 'eager';
  fallback?: string;
  fallbackIcon?: string;
  draggable?: boolean;
}

export const SafeImage: React.FC<SafeImageProps> = React.memo(({
  localFilePath,
  src: externalSrc,
  alt,
  className = '',
  style,
  onLoad,
  onError,
  loading = 'lazy',
  fallback = '載入失敗',
  fallbackIcon = '🖼️',
  draggable
}) => {
  const [src, setSrc] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasError, setHasError] = useState<boolean>(false);

  // 🚨 調試日誌已清理，提高性能

  // 🚨 已移除在渲染期間執行的狀態更新代碼，防止無限重新渲染

  useEffect(() => {
    let isMounted = true;

    async function loadImage() {
      if (!isMounted) {
        return;
      }
      
      setIsLoading(true);
      setHasError(false);
      setSrc('');

      try {
        // 檢查外部src參數
        if (externalSrc && typeof externalSrc === 'string' && externalSrc.trim() !== '') {
          setSrc(externalSrc);
          setIsLoading(false);
          return;
        }

        if (localFilePath?.trim()) {
          const isFileUrl = localFilePath.startsWith('file://');
          const path = isFileUrl ? decodeURIComponent(localFilePath.slice('file://'.length)) : localFilePath;
          const isAbsolute = /^(\/|\\|[a-zA-Z]:)/.test(path);
          const fullPath = isAbsolute ? path : await api.system.getImagePath(path);
          if (!isMounted) return;
          setSrc(convertFileSrc(fullPath.replace(/\\/g, '/')));
        }
        setIsLoading(false);
      } catch (error) {
        log.error('SafeImage: Image loading error', error);
        if (isMounted) {
          setHasError(true);
          setIsLoading(false);
          onError?.();
        }
      }
    }

    loadImage();

    return () => {
      isMounted = false;
    };
  }, [localFilePath, externalSrc, onError]);

  // 載入中
  if (isLoading) {
    return (
      <div className={`flex items-center justify-center bg-bg-dark/80 ${className}`}>
        <div className="text-text-secondary/80 animate-pulse">
          <svg className="w-6 h-6 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        </div>
      </div>
    );
  }

  // 錯誤狀態
  if (hasError || !src) {
    return (
      <div className={`flex flex-col items-center justify-center bg-bg-dark/80 text-text-secondary/80 ${className}`} style={style}>
        <div className="text-2xl mb-1">{fallbackIcon}</div>
        <div className="text-xs opacity-60">{fallback}</div>
      </div>
    );
  }

  // 正常顯示圖片
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      style={style}
      loading={loading}
      draggable={draggable}
      onLoad={onLoad}
      onError={async () => {
        // 🔧 修復：使用可靠的Windows檢測，嘗試base64方式
        const isWindows = (() => {
          if ('userAgentData' in navigator && (navigator as any).userAgentData?.platform) {
            return (navigator as any).userAgentData.platform.toLowerCase().includes('windows');
          }
          return navigator.userAgent.toLowerCase().includes('windows') ||
                 navigator.platform.toLowerCase().includes('win');
        })();

        if (isWindows && localFilePath) {
          try {
            log.debug('🔧 [SafeImage] Windows圖片載入失敗，嘗試base64方式:', localFilePath);
            // 從localFilePath提取檔名
            const filename = localFilePath.replace(/^file:\/\//, '').replace(/\\/g, '/').split('/').pop();
            // 🔧 修復：使用精確的UUID格式檢測
            if (filename && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(jpg|jpeg|png|webp)$/i.test(filename)) {
              const dataUrl = await api.system.getImageDataUrl(filename);
              setSrc(dataUrl);
              log.debug('✅ [SafeImage] Windows base64載入成功');
              return; // 成功則返回，不設置錯誤狀態
            }
          } catch (error) {
            log.error('❌ [SafeImage] Windows base64載入失敗:', error);
            // 繼續原有錯誤處理
          }
        }
        // 原有錯誤處理邏輯
        setHasError(true);
        onError?.();
      }}
    />
  );
}, (prevProps, nextProps) => {
  // 只有當關鍵props都相同時才認為組件相同
  return          prevProps.localFilePath === nextProps.localFilePath &&
         prevProps.src === nextProps.src &&
         prevProps.alt === nextProps.alt;
});