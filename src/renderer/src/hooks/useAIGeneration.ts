import { useCallback, useEffect, useRef, useState } from 'react';
import type { Editor, PointRef } from 'slate';
import { Editor as SlateEditor } from 'slate';
import { useAppDispatch, useAppSelector } from './redux';
import { addNotification } from '../store/slices/notificationSlice';
import { generateTextWithProvider } from '../store/slices/aiSlice';
import { continuationPoint, insertStory, textAround } from '../components/Editor/continuation';

export interface GenerationSettings {
  temperature: number;
  topP: number;
  presencePenalty: number;
  maxTokens: number;
}

export interface GenerationRequest extends GenerationSettings {
  providerId: string;
  model: string;
  count: number;
}

export interface GenerationOption {
  id: string;
  text: string;
  temperature: number;
  timestamp: Date;
  used: boolean;
}

interface Target {
  projectId: string;
  chapterId: string;
  editor?: Editor;
}

interface Progress {
  total: number;
  finished: number;
}

const TEMPERATURE_STEPS = [0, 0.1, -0.1];

/** 每個版本的創意度稍微不同，第一版照使用者的設定 */
function temperatureFor(base: number, index: number): number {
  const value = base + TEMPERATURE_STEPS[index % TEMPERATURE_STEPS.length];
  return Math.round(Math.min(2, Math.max(0, value)) * 100) / 100;
}

function reasonOf(error: unknown): string {
  return (error as { message?: string } | null)?.message || '發生未知的錯誤';
}

/**
 * AI 續寫：從按下去那一刻的游標位置接著寫，一次寫一個版本。
 *
 * 換章節、換編輯器或取消之後才回來的結果一律丟掉，不會跑到別的章節裡。
 */
export function useAIGeneration({ projectId, chapterId, editor }: Target) {
  const dispatch = useAppDispatch();
  const earlierChapters = useAppSelector(state => state.settings.settings.ai.earlierChapters);
  const [options, setOptions] = useState<GenerationOption[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const run = useRef(0);
  const target = useRef<PointRef | null>(null);

  const stop = useCallback(() => {
    run.current += 1;
    setProgress(null);
    setRegeneratingId(null);
  }, []);

  const clear = useCallback(() => {
    setOptions([]);
    setErrors([]);
    target.current?.unref();
    target.current = null;
  }, []);

  useEffect(() => () => {
    stop();
    clear();
  }, [editor, chapterId, stop, clear]);

  /** 寫一個版本。位置跟著編輯器走，等待時繼續打字也不會跑掉 */
  const write = useCallback(async (request: GenerationRequest, temperature: number): Promise<string> => {
    const point = target.current?.current;
    if (!editor || !point) throw new Error('原本的續寫位置已經被刪掉了，請重新選一個位置');
    const { before, after } = textAround(editor, point);
    return dispatch(generateTextWithProvider({
      provider_id: request.providerId,
      model: request.model,
      project_id: projectId,
      chapter_id: chapterId,
      text_before: before,
      text_after: after,
      earlier_chapters_chars: earlierChapters.enabled ? earlierChapters.maxChars : 0,
      temperature,
      max_tokens: request.maxTokens,
      top_p: request.topP,
      presence_penalty: request.presencePenalty,
    })).unwrap();
  }, [dispatch, editor, projectId, chapterId, earlierChapters]);

  const generate = useCallback(async (request: GenerationRequest) => {
    if (!editor) return;
    stop();
    clear();
    const current = run.current;
    target.current = SlateEditor.pointRef(editor, continuationPoint(editor));

    for (let index = 0; index < request.count; index += 1) {
      setProgress({ total: request.count, finished: index });
      const temperature = temperatureFor(request.temperature, index);
      try {
        const text = await write(request, temperature);
        if (run.current !== current) return;
        setOptions(previous => [
          ...previous,
          { id: `${current}-${index}`, text, temperature, timestamp: new Date(), used: false },
        ]);
      } catch (error) {
        if (run.current !== current) return;
        setErrors(previous => [...previous, reasonOf(error)]);
      }
    }
    setProgress(null);
  }, [editor, write, stop, clear]);

  const regenerate = useCallback(async (id: string, request: GenerationRequest) => {
    const option = options.find(candidate => candidate.id === id);
    if (!option) return;
    const current = run.current;
    setRegeneratingId(id);
    setErrors([]);
    try {
      const text = await write(request, option.temperature);
      if (run.current !== current) return;
      setOptions(previous => previous.map(candidate =>
        candidate.id === id ? { ...candidate, text, timestamp: new Date(), used: false } : candidate));
    } catch (error) {
      if (run.current !== current) return;
      setErrors([`重新生成沒有成功，原本的內容還在。${reasonOf(error)}`]);
    }
    setRegeneratingId(null);
  }, [options, write]);

  const cancel = useCallback(() => {
    stop();
    dispatch(addNotification({
      type: 'info',
      title: '已取消',
      message: '已經送出的那一次無法收回，寫完會留在歷史裡，不會放進稿子',
      duration: 5000,
    }));
  }, [dispatch, stop]);

  const apply = useCallback((id: string) => {
    const option = options.find(candidate => candidate.id === id);
    if (!editor || !option) return;
    const point = target.current?.current ?? continuationPoint(editor);
    insertStory(editor, point, option.text);
    setOptions(previous => previous.map(candidate =>
      candidate.id === id ? { ...candidate, used: true } : candidate));
  }, [editor, options]);

  return {
    options,
    errors,
    progress,
    regeneratingId,
    isBusy: progress !== null || regeneratingId !== null,
    generate,
    regenerate,
    cancel,
    clear,
    apply,
  };
}
