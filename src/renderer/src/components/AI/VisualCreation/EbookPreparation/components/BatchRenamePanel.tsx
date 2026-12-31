import React, { useState } from 'react';
import { IllustrationHistoryItem } from '../../../../../types/illustration';
import type { RenameRequest } from '../../../../../types/illustration';
import { illustrationName } from '../../../../../utils/illustrationName';

interface BatchRenamePanelProps {
  selectedImages: IllustrationHistoryItem[];
  onRename: (operations: RenameRequest[]) => Promise<void>;
}

interface RenamingRule {
  id: string;
  type: 'prefix' | 'suffix' | 'numbering' | 'category' | 'chapter';
  value: string;
  enabled: boolean;
}

const twoDigits = (n: number | string) => String(n).padStart(2, '0');

const chapterIn = (image: Pick<IllustrationHistoryItem, 'original_prompt'>): string | undefined => {
  const found = image.original_prompt.match(/第\s*(\d+)\s*章|chapter[_\s-]*(\d+)/i);
  return found?.[1] ?? found?.[2];
};

const nameBy = (
  rules: RenamingRule[],
  image: Pick<IllustrationHistoryItem, 'original_prompt' | 'image_path'>,
  index: number,
): string => {
  const parts: string[] = [];
  const endings: string[] = [];
  for (const { type, value, enabled } of rules) {
    if (!enabled) continue;
    if (type === 'numbering') {
      parts.push(twoDigits(index + 1));
    } else if (type === 'chapter') {
      const chapter = chapterIn(image);
      if (chapter) parts.push(`ch${twoDigits(chapter)}`);
    } else if (value.trim()) {
      (type === 'suffix' ? endings : parts).push(value.trim());
    }
  }
  const name = [...parts, ...endings].join('-');
  return name && name + (image.image_path?.match(/\.\w+$/)?.[0] ?? '');
};

const rule = (type: RenamingRule['type'], value = ''): RenamingRule => ({ id: `${type}-${value}`, type, value, enabled: true });

const TEMPLATES = [
  { id: 'chapter-covers', name: '章節封面', rules: [rule('prefix', 'chapter'), rule('numbering'), rule('suffix', 'cover')] },
  { id: 'character-portraits', name: '人物肖像', rules: [rule('prefix', 'character'), rule('category', 'portrait'), rule('numbering')] },
  { id: 'scene-illustrations', name: '場景插圖', rules: [rule('prefix', 'scene'), rule('chapter'), rule('numbering')] },
].map(template => ({
  ...template,
  description: `例如 ${nameBy(template.rules, { original_prompt: '第 2 章', image_path: '.png' }, 0)}`,
}));

const BatchRenamePanel: React.FC<BatchRenamePanelProps> = ({
  selectedImages,
  onRename
}) => {
  const [activeTemplate, setActiveTemplate] = useState<string>('custom');

  const [isApplying, setIsApplying] = useState(false);
  const [customRules, setCustomRules] = useState<RenamingRule[]>([rule('category', 'illustration'), rule('numbering')]);

  const templates = [...TEMPLATES, { id: 'custom', name: '自訂規則', description: '自己決定名稱由哪些部分組成', rules: customRules }];
  const activeRules = templates.find(template => template.id === activeTemplate)!.rules;

  const previews = selectedImages.map((image, index) => {
    const oldName = illustrationName(image);
    return { image, oldName, newName: nameBy(activeRules, image, index) || oldName };
  });

  const updateCustomRule = (ruleId: string, updates: Partial<RenamingRule>) => {
    setCustomRules(prev => prev.map(existing =>
      existing.id === ruleId ? { ...existing, ...updates } : existing
    ));
  };

  const addCustomRule = () => {
    setCustomRules(prev => [...prev, { ...rule('prefix'), id: Date.now().toString() }]);
  };

  const removeCustomRule = (ruleId: string) => {
    setCustomRules(prev => prev.filter(existing => existing.id !== ruleId));
  };

  const changed = previews.filter(p => p.oldName !== p.newName);

  const handleApplyRename = async () => {
    setIsApplying(true);
    try {
      await onRename(changed.map(({ image, newName }) => ({ id: image.id, new_name: newName })));
    } finally {
      setIsApplying(false);
    }
  };

  const ruleTypeOptions = [
    { value: 'prefix', label: '前綴' },
    { value: 'suffix', label: '後綴' },
    { value: 'numbering', label: '編號' },
    { value: 'category', label: '分類' },
    { value: 'chapter', label: '章節' }
  ];

  return (
    <div className="space-y-6">
      <p className="text-sm text-text-secondary">
        只會改變圖庫裡顯示的名稱，硬碟上的圖片檔案和原始提示詞不會更動。
      </p>

      {/* 範本選擇 */}
      <div className="bg-bg-light/50 backdrop-blur-sm rounded-lg p-4">
        <h4 className="text-base font-medium text-text-primary mb-4 flex items-center">
          <span className="text-xl mr-2">🏷️</span>
          改名範本
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {templates.map(template => (
            <div
              key={template.id}
              className={`p-3 rounded-lg border cursor-pointer transition-all ${
                activeTemplate === template.id
                  ? 'border-warm-gold bg-warm-gold/10'
                  : 'border-warm-gold/10 bg-bg-light/40 hover:border-warm-gold/20'
              }`}
              onClick={() => setActiveTemplate(template.id)}
            >
              <div className="flex items-center justify-between mb-2">
                <h5 className={`font-medium ${
                  activeTemplate === template.id ? 'text-warm-gold' : 'text-text-secondary'
                }`}>
                  {template.name}
                </h5>
                {activeTemplate === template.id && (
                  <span className="text-warm-gold">✓</span>
                )}
              </div>
              <p className="text-sm text-text-secondary/80">{template.description}</p>
            </div>
          ))}
        </div>
      </div>

      {/* 自訂規則編輯 */}
      {activeTemplate === 'custom' && (
        <div className="bg-bg-light/50 backdrop-blur-sm rounded-lg p-4">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-base font-medium text-text-primary flex items-center">
              <span className="text-xl mr-2">⚙️</span>
              自訂規則
            </h4>
            <button
              onClick={addCustomRule}
              className="px-3 py-1 bg-warm-gold text-bg-dark text-sm rounded hover:bg-warm-gold transition-colors"
            >
              新增規則
            </button>
          </div>

          <div className="space-y-3">
            {customRules.map(rule => (
              <div key={rule.id} className="flex items-center gap-3 p-3 bg-bg-light/40 rounded">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => updateCustomRule(rule.id, { enabled: e.target.checked })}
                  className="w-4 h-4"
                />

                <select
                  value={rule.type}
                  onChange={(e) => updateCustomRule(rule.id, { type: e.target.value as RenamingRule['type'] })}
                  className="px-2 py-1 bg-bg-dark/80 text-text-primary rounded text-sm"
                >
                  {ruleTypeOptions.map(option => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>

                {rule.type === 'numbering' || rule.type === 'chapter' ? (
                  <span className="flex-1 px-2 py-1 text-sm text-text-secondary">
                    {rule.type === 'numbering' ? '照選取的順序：01、02、03…' : '提示詞裡有「第 N 章」才會加上 chNN'}
                  </span>
                ) : (
                  <input
                    type="text"
                    value={rule.value}
                    onChange={(e) => updateCustomRule(rule.id, { value: e.target.value })}
                    placeholder="要加上的文字"
                    className="flex-1 px-2 py-1 bg-bg-dark/80 text-text-primary rounded text-sm"
                  />
                )}

                <button
                  onClick={() => removeCustomRule(rule.id)}
                  className="text-red-400 hover:text-red-300 text-sm p-1"
                  title="移除規則"
                >
                  🗑️
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 預覽結果 */}
      <div className="bg-bg-light/50 backdrop-blur-sm rounded-lg p-4">
        <h4 className="text-base font-medium text-text-primary mb-4 flex items-center">
          <span className="text-xl mr-2">👁️</span>
          改名預覽 ({previews.length} 張圖片)
        </h4>

        <div className="max-h-64 overflow-y-auto space-y-2">
          {previews.map(({ image, oldName, newName }, index) => (
            <div key={image.id} className="flex items-center justify-between p-2 bg-bg-light/40 rounded text-sm">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <span className="text-text-secondary/80 w-6 text-center">{index + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-text-secondary truncate">{oldName}</div>
                  <div className="text-warm-gold truncate font-medium">→ {newName}</div>
                </div>
              </div>
              {oldName === newName && (
                <span className="text-text-secondary text-xs">無變化</span>
              )}
            </div>
          ))}
        </div>

        {/* 統計資訊 */}
        <div className="mt-4 p-3 bg-bg-dark/80 rounded flex justify-between text-sm">
          <div>
            <span className="text-text-secondary/80">總計：</span>
            <span className="text-text-secondary">{previews.length} 張圖片</span>
          </div>
          <div>
            <span className="text-text-secondary/80">將變更：</span>
            <span className="text-green-400">
              {changed.length} 張
            </span>
          </div>
        </div>
      </div>

      {/* 操作按鈕 */}
      <div className="flex justify-end space-x-3">
        <button
          onClick={handleApplyRename}
          disabled={isApplying || changed.length === 0}
          className="px-6 py-2 bg-gold-600 text-black font-medium rounded-lg hover:bg-gold-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center space-x-2"
        >
          <span>
            {isApplying ? '套用中...' : '🏷️ 套用名稱'}
          </span>
          <span>({changed.length})</span>
        </button>
      </div>
    </div>
  );
};

export default BatchRenamePanel;