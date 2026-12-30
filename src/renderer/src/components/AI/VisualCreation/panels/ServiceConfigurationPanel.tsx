import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../api';
import { useAppDispatch, useAppSelector } from '../../../../hooks/redux';
import { openModal } from '../../../../store/slices/uiSlice';
import {
  fetchImageModels,
  needsModel,
  setArtStyle,
  setColorMode,
  setModel,
  setProvider,
} from '../../../../store/slices/visualCreationSlice';
import { confirmAction } from '../../../../utils/confirmAction';
import { IMAGE_PROVIDERS } from '../../../../utils/drawingPreferences';
import { serviceName } from '../../../../utils/illustrationLabels';
import type { ArtStyle, ColorMode } from '../../../../utils/imagePrompt';

const KEY_PAGE = 'https://enter.pollinations.ai/keys';

const COLOR_MODES: Array<{ id: ColorMode; label: string; hint: string }> = [
  { id: 'color', label: '彩色插畫', hint: '全彩' },
  { id: 'manga', label: '漫畫線稿', hint: '黑白線條' },
  { id: 'sketch', label: '素描', hint: '灰階鉛筆' },
];

const ART_STYLES: Array<{ id: ArtStyle; label: string }> = [
  { id: 'none', label: '不指定' },
  { id: 'anime', label: '動漫' },
  { id: 'realistic', label: '寫實' },
  { id: 'fantasy', label: '奇幻' },
  { id: 'watercolor', label: '水彩' },
  { id: 'digital_art', label: '數位繪圖' },
];

const choice = (chosen: boolean) => `rounded-lg border-2 p-2 text-sm transition-colors disabled:opacity-50 ${
  chosen
    ? 'border-warm-gold bg-gold-900/30 text-white'
    : 'border-warm-gold/10 bg-bg-dark/80 text-text-secondary hover:border-warm-gold/40'
}`;

const field = 'w-full rounded border border-warm-gold/20 bg-bg-dark/80 p-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-gold-500 disabled:opacity-50';
const smallButton = 'rounded bg-bg-light px-3 py-1.5 text-sm text-white hover:bg-bg-light/70 disabled:opacity-50';

const reasonOf = (error: unknown) => error instanceof Error ? error.message : String(error);

const PollinationsKey: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
  const hasKey = useAppSelector(state => state.visualCreation.hasPollinationsKey);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (work: () => Promise<{ ok: boolean; text: string }>) => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await work());
    } catch (error) {
      setResult({ ok: false, text: reasonOf(error) });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    const { valid, message } = await api.invoke<{ valid: boolean; message: string }>('test_pollinations_token');
    return { ok: valid, text: message };
  };

  const save = () => run(async () => {
    await api.invoke('save_pollinations_token', { token: input.trim() });
    setInput('');
    onChanged();
    return test();
  });

  const remove = async () => {
    if (!(await confirmAction('確定要清除 Pollinations 金鑰嗎？', '清除'))) return;
    await run(async () => {
      await api.invoke('remove_pollinations_token');
      onChanged();
      return { ok: true, text: '已從系統鑰匙圈移除' };
    });
  };

  return (
    <div className="space-y-2">
      <label htmlFor="pollinations-key" className="block text-sm text-text-secondary">Pollinations 金鑰（選填）</label>
      <input
        id="pollinations-key"
        type="password"
        autoComplete="off"
        value={input}
        onChange={event => setInput(event.target.value)}
        placeholder={hasKey ? '已存在系統鑰匙圈，輸入新的可以取代' : '沒有也能畫'}
        disabled={busy}
        className={field}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={busy || !input.trim()} className={smallButton}>儲存</button>
        <button type="button" onClick={() => run(test)} disabled={busy || !hasKey} className={smallButton}>測試</button>
        <button type="button" onClick={remove} disabled={busy || !hasKey} className={smallButton}>清除</button>
        <button type="button" onClick={() => api.system.openExternal(KEY_PAGE)} className="text-sm text-warm-gold underline">
          取得金鑰
        </button>
      </div>
      {result && (
        <p role={result.ok ? 'status' : 'alert'} className={`text-sm ${result.ok ? 'text-green-400' : 'text-red-400'}`}>
          {result.text}
        </p>
      )}
      <p className="text-xs text-text-secondary">
        {hasKey
          ? '用你的金鑰畫，費用由 Pollinations 計算。'
          : '沒有金鑰時由 Pollinations 決定模型，而且要隔一段時間才能畫下一張。'}
      </p>
    </div>
  );
};

const ServiceConfigurationPanel: React.FC = () => {
  const dispatch = useAppDispatch();
  const state = useAppSelector(({ visualCreation }) => visualCreation);
  const isEditingAiSettings = useAppSelector(({ ui }) => ui.modals.aiSettings);
  const { provider, models, artStyle, colorMode, modelList, modelListStatus, modelListError, isDrawing } = state;

  const reload = useCallback(() => {
    dispatch(fetchImageModels(provider));
  }, [dispatch, provider]);

  // 在 AI 設定存好金鑰，回來就該能用
  useEffect(() => {
    if (!isEditingAiSettings) reload();
  }, [isEditingAiSettings, reload]);

  return (
    <fieldset disabled={isDrawing} className="space-y-6">
      <legend className="sr-only">畫圖設定</legend>
      {isDrawing && <p className="text-sm text-text-secondary">正在畫，畫完才能換設定。</p>}

      <section aria-label="色彩">
        <h3 className="mb-2 text-sm font-medium text-text-primary">色彩</h3>
        <div className="grid grid-cols-3 gap-2">
          {COLOR_MODES.map(({ id, label, hint }) => (
            <button key={id} type="button" aria-pressed={colorMode === id} onClick={() => dispatch(setColorMode(id))} className={choice(colorMode === id)}>
              <span className="block">{label}</span>
              <span className="block text-xs text-text-secondary">{hint}</span>
            </button>
          ))}
        </div>
      </section>

      <section aria-label="畫風">
        <h3 className="mb-2 text-sm font-medium text-text-primary">畫風</h3>
        <div className="grid grid-cols-3 gap-2">
          {ART_STYLES.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={artStyle === id} onClick={() => dispatch(setArtStyle(id))} className={choice(artStyle === id)}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section aria-label="服務" className="space-y-3">
        <h3 className="text-sm font-medium text-text-primary">服務</h3>
        <div className="flex flex-wrap gap-2">
          {IMAGE_PROVIDERS.map(id => (
            <button key={id} type="button" aria-pressed={provider === id} onClick={() => dispatch(setProvider(id))} className={`flex-auto ${choice(provider === id)}`}>
              {serviceName(id)}
            </button>
          ))}
        </div>

        {modelListStatus === 'loading' && <p role="status" className="text-sm text-text-secondary">讀取模型清單…</p>}

        {modelListStatus === 'failed' && (
          <div role="alert" className="space-y-2 rounded border border-red-700/50 bg-red-900/30 p-3 text-sm text-red-300">
            <p>{modelListError}</p>
            <button type="button" onClick={reload} className={smallButton}>重新讀取</button>
          </div>
        )}

        {modelListStatus === 'ready' && needsModel(state) && (
          <div>
            <label htmlFor="image-model" className="mb-1 block text-sm text-text-secondary">模型</label>
            <select
              id="image-model"
              value={models[provider] ?? ''}
              onChange={event => dispatch(setModel(event.target.value))}
              className={field}
            >
              <option value="" disabled>{modelList.length > 0 ? '請選擇' : '這個服務目前沒有能畫圖的模型'}</option>
              {modelList.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
        )}

        {provider === 'pollinations' ? <PollinationsKey onChanged={reload} /> : (
          <div className="space-y-2">
            <p className="text-xs text-text-secondary">
              用你在 AI 設定存的 {serviceName(provider)} 金鑰畫，可能會收費，價格以它的網站為準。
            </p>
            <button type="button" onClick={() => dispatch(openModal('aiSettings'))} className={smallButton}>前往 AI 設定</button>
          </div>
        )}
      </section>
    </fieldset>
  );
};

export default ServiceConfigurationPanel;
