import React, { } from 'react';

// 簡化的進度條組件
interface SimpleProgressBarProps {
  progress: number; // 0-100
  label?: string;
  showPercentage?: boolean;
  color?: 'gold' | 'green' | 'blue' | 'red';
  size?: 'small' | 'medium' | 'large';
  className?: string;
}

export const SimpleProgressBar: React.FC<SimpleProgressBarProps> = ({
  progress,
  label,
  showPercentage = true,
  color = 'gold',
  size = 'medium',
  className = ''
}) => {
  const colorClasses = {
    gold: 'from-gold-500 to-gold-600',
    green: 'from-green-500 to-green-600',
    blue: 'from-blue-500 to-blue-600',
    red: 'from-red-500 to-red-600'
  };

  const sizeClasses = {
    small: 'h-1',
    medium: 'h-2',
    large: 'h-3'
  };

  return (
    <div className={className}>
      {(label || showPercentage) && (
        <div className="flex justify-between items-center mb-2">
          {label && <span className="text-sm text-gray-300">{label}</span>}
          {showPercentage && (
            <span className="text-sm text-gray-400">{Math.round(progress)}%</span>
          )}
        </div>
      )}
      
      <div className={`w-full bg-gray-700 rounded-full ${sizeClasses[size]}`}>
        <div 
          className={`bg-gradient-to-r ${colorClasses[color]} ${sizeClasses[size]} rounded-full transition-all duration-500 ease-out`}
          style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
        ></div>
      </div>
    </div>
  );
};