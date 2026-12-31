import React from 'react';
import { illustrationName } from '../../../../../utils/illustrationName';
import { IllustrationHistoryItem } from '../../../../../types/illustration';
import { formatFileSize } from '../../../../../utils/format';

const SMALL_PIXELS = 800_000;
const ORIENTATIONS = ['直向', '橫向', '正方'] as const;

const orientationOf = (width: number, height: number): typeof ORIENTATIONS[number] => {
  const ratio = width / height;
  if (ratio > 1.1) return '橫向';
  return ratio < 0.9 ? '直向' : '正方';
};

const describe = (image: IllustrationHistoryItem) => {
  const { width, height } = image;
  if (!width || !height) return { size: '不明', orientation: null, small: false };
  return { size: `${width}×${height}`, orientation: orientationOf(width, height), small: width * height < SMALL_PIXELS };
};

const ImageInfoPanel: React.FC<{ selectedImages: IllustrationHistoryItem[] }> = ({ selectedImages }) => {
  const images = selectedImages.map(image => ({ image, ...describe(image) }));

  if (images.length === 0) {
    return <p className="py-8 text-center text-text-secondary">先在圖庫勾選圖片，這裡才有東西看</p>;
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-secondary">
        {ORIENTATIONS.map(name => `${name} ${images.filter(({ orientation }) => orientation === name).length} 張`).join('、')}
      </p>

      <ul className="max-h-96 space-y-3 overflow-y-auto">
        {images.map(({ image, size, orientation, small }) => (
          <li key={image.id} className="rounded-lg bg-bg-light/40 p-3">
            <h5 className="mb-2 truncate font-medium text-text-primary">{illustrationName(image)}</h5>
            <dl className="grid grid-cols-3 gap-3 text-xs">
              {[
                ['尺寸', size],
                ['方向', orientation ?? '不明'],
                ['檔案大小', image.file_size_bytes ? formatFileSize(image.file_size_bytes) : '不明'],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-text-secondary/80">{label}</dt>
                  <dd className="text-text-secondary">{value}</dd>
                </div>
              ))}
            </dl>
            {small && <p className="mt-2 text-xs text-orange-400">不到 80 萬像素，放滿一頁時可能會糊</p>}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default ImageInfoPanel;
