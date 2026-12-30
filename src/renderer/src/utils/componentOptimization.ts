/**
 * React 組件記憶化優化工具
 * 提供 HOC 和 hooks 來優化組件性能
 */

import React, { useMemo, useCallback, useRef, } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { createLogger } from './logger';

const log = createLogger('componentOptimization');

// 深度比較函數（僅用於必要時）
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;

  // 安全類型斷言：已確認 a 和 b 都是非空對象
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;

  for (const key of keysA) {
    if (!keysB.includes(key)) return false;
    if (!deepEqual(objA[key], objB[key])) return false;
  }

  return true;
}

// 智能記憶化比較函數
export function smartMemoCompare<T extends Record<string, unknown>>(
  prevProps: T, 
  nextProps: T
): boolean {
  // 快速淺比較
  if (shallowEqual(prevProps, nextProps)) return true;

  // 檢查關鍵屬性
  const criticalProps = ['data', 'characters', 'chapters', 'analysisResult'];
  for (const prop of criticalProps) {
    if (prop in prevProps || prop in nextProps) {
      if (!deepEqual(prevProps[prop], nextProps[prop])) {
        log.debug(`🔄 [組件優化] ${prop} 屬性變更，需要重新渲染`);
        return false;
      }
    }
  }

  return true;
}

// HOC：智能記憶化組件
export function withSmartMemo<P extends Record<string, unknown>>(
  Component: React.ComponentType<P>,
  customCompare?: (prevProps: P, nextProps: P) => boolean
) {
  const MemorizedComponent = React.memo(Component, customCompare || smartMemoCompare);
  MemorizedComponent.displayName = `withSmartMemo(${Component.displayName || Component.name})`;
  
  if (process.env.NODE_ENV === 'development') {
    // 開發環境下添加重新渲染計數器 (簡化版)
    log.debug(`🎭 [${Component.displayName || Component.name}] 已應用記憶化優化`);
  }
  
  return MemorizedComponent;
}

// Hook：優化的 useSelector，使用淺比較
export function useOptimizedSelector<TState, TResult>(selector: (state: TState) => TResult): TResult {
  return useSelector(selector, shallowEqual);
}

// Hook：穩定的回調函數
export function useStableCallback<T extends (...args: unknown[]) => unknown>(
  callback: T,
  deps: React.DependencyList
): T {
  const callbackRef = useRef<T>(callback);
  const depsRef = useRef<React.DependencyList>(deps);

  // 檢查依賴是否變化
  const depsChanged = useMemo(() => {
    if (deps.length !== depsRef.current.length) return true;
    return deps.some((dep, index) => dep !== depsRef.current[index]);
  }, [deps]);

  if (depsChanged) {
    callbackRef.current = callback;
    depsRef.current = deps;
  }

  return useCallback((...args: unknown[]) => callbackRef.current(...args), []) as T;
}