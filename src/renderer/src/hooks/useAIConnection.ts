import { useEffect, useState } from 'react';
import { useAppSelector } from './redux';
import { selectAIReady } from '../store/slices/aiSlice';

const LOOKS = {
  ready: { text: '已連接', dot: 'bg-green-500', tone: 'text-green-400' },
  connecting: { text: '連線中', dot: 'bg-yellow-500 animate-pulse', tone: 'text-yellow-400' },
  off: { text: '未連接', dot: 'bg-red-500', tone: 'text-red-400' },
};

/** 目前 AI 服務的連線狀態。每個畫面都用這一份，說法才會一致 */
export function useAIConnection() {
  const ready = useAppSelector(selectAIReady);
  const connecting = useAppSelector(state => state.ai.connectingRequest !== null);
  const reason = useAppSelector(state => state.ai.connectionError);
  const status: keyof typeof LOOKS = ready ? 'ready' : connecting ? 'connecting' : 'off';
  return { status, reason, ...LOOKS[status] };
}

/** 等超過 ms 毫秒才變成 true，很快就結束的等待不必多說明 */
export function useTakingLong(waiting: boolean, ms: number): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setLong(true), ms);
    return () => {
      clearTimeout(timer);
      setLong(false);
    };
  }, [waiting, ms]);
  return long;
}
