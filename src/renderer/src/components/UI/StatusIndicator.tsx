import React, { } from 'react';

export type StatusType = 'online' | 'offline' | 'connecting' | 'error' | 'warning' | 'success';

interface StatusIndicatorProps {
  status: StatusType;
  label?: string;
  description?: string;
  showPulse?: boolean;
  size?: 'small' | 'medium' | 'large';
  className?: string;
}

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({
  status,
  label,
  description,
  showPulse = true,
  size = 'medium',
  className = ''
}) => {
  const getStatusConfig = (status: StatusType) => {
    switch (status) {
      case 'online':
        return {
          color: 'bg-green-500',
          textColor: 'text-green-400',
          icon: '●',
          defaultLabel: '線上'
        };
      case 'offline':
        return {
          color: 'bg-gray-500',
          textColor: 'text-gray-400',
          icon: '●',
          defaultLabel: '離線'
        };
      case 'connecting':
        return {
          color: 'bg-yellow-500',
          textColor: 'text-yellow-400',
          icon: '●',
          defaultLabel: '連接中'
        };
      case 'error':
        return {
          color: 'bg-red-500',
          textColor: 'text-red-400',
          icon: '●',
          defaultLabel: '錯誤'
        };
      case 'warning':
        return {
          color: 'bg-orange-500',
          textColor: 'text-orange-400',
          icon: '●',
          defaultLabel: '警告'
        };
      case 'success':
        return {
          color: 'bg-green-500',
          textColor: 'text-green-400',
          icon: '●',
          defaultLabel: '成功'
        };
      default:
        return {
          color: 'bg-gray-500',
          textColor: 'text-gray-400',
          icon: '●',
          defaultLabel: '未知'
        };
    }
  };

  const getSizeClasses = (size: string) => {
    switch (size) {
      case 'small':
        return {
          dot: 'w-2 h-2',
          text: 'text-xs',
          icon: 'text-xs'
        };
      case 'large':
        return {
          dot: 'w-4 h-4',
          text: 'text-base',
          icon: 'text-base'
        };
      default:
        return {
          dot: 'w-3 h-3',
          text: 'text-sm',
          icon: 'text-sm'
        };
    }
  };

  const config = getStatusConfig(status);
  const sizeClasses = getSizeClasses(size);
  const displayLabel = label || config.defaultLabel;

  return (
    <div className={`flex items-center space-x-2 ${className}`}>
      <div className="relative">
        <div className={`
          ${config.color} ${sizeClasses.dot} rounded-full
          ${showPulse && (status === 'connecting' || status === 'online') ? 'animate-pulse' : ''}
        `} />
        {showPulse && status === 'connecting' && (
          <div className={`
            absolute inset-0 ${config.color} rounded-full animate-ping opacity-75
          `} />
        )}
      </div>
      
      {displayLabel && (
        <div>
          <span className={`${config.textColor} ${sizeClasses.text} font-medium`}>
            {displayLabel}
          </span>
          {description && (
            <p className={`text-gray-500 ${sizeClasses.text === 'text-xs' ? 'text-xs' : 'text-xs'} mt-0.5`}>
              {description}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

// 操作狀態指示器
interface OperationStatusProps {
  isLoading: boolean;
  isSuccess?: boolean;
  isError?: boolean;
  loadingText?: string;
  successText?: string;
  errorText?: string;
  className?: string;
}

export const OperationStatus: React.FC<OperationStatusProps> = ({
  isLoading,
  isSuccess = false,
  isError = false,
  loadingText = '處理中...',
  successText = '完成',
  errorText = '失敗',
  className = ''
}) => {
  const getStatus = (): StatusType => {
    if (isLoading) return 'connecting';
    if (isError) return 'error';
    if (isSuccess) return 'success';
    return 'offline';
  };

  const getText = () => {
    if (isLoading) return loadingText;
    if (isError) return errorText;
    if (isSuccess) return successText;
    return '';
  };

  if (!isLoading && !isSuccess && !isError) {
    return null;
  }

  return (
    <StatusIndicator
      status={getStatus()}
      label={getText()}
      size="small"
      className={className}
    />
  );
};