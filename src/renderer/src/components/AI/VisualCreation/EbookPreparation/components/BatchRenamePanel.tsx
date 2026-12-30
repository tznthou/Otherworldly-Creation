import React, { useState, useMemo, useCallback } from 'react';
import { IllustrationHistoryItem } from '../../../../../types/illustration';
import type { RenameRequest } from '../../../../../api/illustration';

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

interface RenamingTemplate {
  id: string;
  name: string;
  description: string;
  rules: RenamingRule[];
}

const BatchRenamePanel: React.FC<BatchRenamePanelProps> = ({
  selectedImages,
  onRename
}) => {
  const [activeTemplate, setActiveTemplate] = useState<string>('custom');

  const [isApplying, setIsApplying] = useState(false);
  const [customRules, setCustomRules] = useState<RenamingRule[]>([
    {
      id: 'category',
      type: 'category',
      value: 'illustration',
      enabled: true
    },
    {
      id: 'numbering',
      type: 'numbering',
      value: 'sequential',
      enabled: true
    }
  ]);

  // 內建範本
  const templates: RenamingTemplate[] = useMemo(() => [
    {
      id: 'chapter-covers',
      name: '章節封面',
      description: '適用於章節封面圖片：chapter-01-cover.jpg',
      rules: [
        { id: '1', type: 'prefix', value: 'chapter', enabled: true },
        { id: '2', type: 'numbering', value: 'sequential', enabled: true },
        { id: '3', type: 'suffix', value: 'cover', enabled: true }
      ]
    },
    {
      id: 'character-portraits',
      name: '人物肖像',
      description: '適用於人物肖像圖片：character-name-portrait.jpg',
      rules: [
        { id: '1', type: 'prefix', value: 'character', enabled: true },
        { id: '2', type: 'category', value: 'portrait', enabled: true }
      ]
    },
    {
      id: 'scene-illustrations',
      name: '場景插圖',
      description: '適用於場景插圖：scene-chapter-01.jpg',
      rules: [
        { id: '1', type: 'prefix', value: 'scene', enabled: true },
        { id: '2', type: 'chapter', value: 'auto', enabled: true }
      ]
    },
    {
      id: 'custom',
      name: '自訂規則',
      description: '使用自訂的重命名規則',
      rules: customRules
    }
  ], [customRules]);

  // 生成預覽名稱
  const generatePreviewName = useCallback((image: IllustrationHistoryItem, templateId: string, index: number): string => {
    const template = templates.find(t => t.id === templateId);
    // 從多個可能的檔案路徑中提取檔案名稱
    const originalFilename = image.local_file_path?.split('/').pop() ||
                           image.image_path?.split('/').pop() ||
                           `image-${index + 1}`;
    if (!template) return originalFilename;

    let newName = '';
    const parts: string[] = [];

    template.rules.forEach(rule => {
      if (!rule.enabled) return;

      switch (rule.type) {
        case 'prefix':
          parts.push(rule.value);
          break;
        case 'suffix':
          // suffix 會在最後處理
          break;
        case 'numbering':
          if (rule.value === 'sequential') {
            parts.push((index + 1).toString().padStart(2, '0'));
          }
          break;
        case 'category':
          parts.push(rule.value);
          break;
        case 'chapter':
          if (rule.value === 'auto') {
            // 嘗試從 prompt 或檔名推斷章節
            const chapterMatch = (image.original_prompt || originalFilename || '').match(/第?(\d+)章|chapter[_\s-]*(\d+)/i);
            if (chapterMatch) {
              const chapterNum = chapterMatch[1] || chapterMatch[2];
              parts.push(`ch${chapterNum.padStart(2, '0')}`);
            } else {
              parts.push('ch01');
            }
          } else {
            parts.push(rule.value);
          }
          break;
      }
    });

    newName = parts.join('-');

    // 處理後綴
    const suffixRule = template.rules.find(r => r.type === 'suffix' && r.enabled);
    if (suffixRule) {
      newName += `-${suffixRule.value}`;
    }

    // 添加副檔名
    const originalExtension = originalFilename.split('.').pop() || 'jpg';
    return `${newName}.${originalExtension}`;
  }, [templates]);

  // 生成所有預覽
  const previews = useMemo(() => {
    return selectedImages.map((image, index) => {
      const oldName = image.display_name ||
                     image.local_file_path?.split('/').pop() ||
                     image.image_path?.split('/').pop() ||
                     `image-${index + 1}`;
      return {
        image,
        oldName,
        newName: generatePreviewName(image, activeTemplate, index)
      };
    });
  }, [selectedImages, activeTemplate, generatePreviewName]);

  // 更新自訂規則
  const updateCustomRule = (ruleId: string, updates: Partial<RenamingRule>) => {
    setCustomRules(prev => prev.map(rule =>
      rule.id === ruleId ? { ...rule, ...updates } : rule
    ));
  };

  // 添加自訂規則
  const addCustomRule = () => {
    const newRule: RenamingRule = {
      id: Date.now().toString(),
      type: 'prefix',
      value: '',
      enabled: true
    };
    setCustomRules(prev => [...prev, newRule]);
  };

  // 移除自訂規則
  const removeCustomRule = (ruleId: string) => {
    setCustomRules(prev => prev.filter(rule => rule.id !== ruleId));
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
        <h4 className="text-base font-medium text-text-secondary/20 mb-4 flex items-center">
          <span className="text-xl mr-2">🏷️</span>
          重命名範本
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {templates.map(template => (
            <div
              key={template.id}
              className={`p-3 rounded-lg border cursor-pointer transition-all ${
                activeTemplate === template.id
                  ? 'border-warm-gold bg-warm-gold/50/10'
                  : 'border-warm-gold/10 bg-bg-light/40 hover:border-warm-gold/20'
              }`}
              onClick={() => setActiveTemplate(template.id)}
            >
              <div className="flex items-center justify-between mb-2">
                <h5 className={`font-medium ${
                  activeTemplate === template.id ? 'text-warm-gold' : 'text-text-secondary/40'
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
            <h4 className="text-base font-medium text-text-secondary/20 flex items-center">
              <span className="text-xl mr-2">⚙️</span>
              自訂規則
            </h4>
            <button
              onClick={addCustomRule}
              className="px-3 py-1 bg-warm-gold text-white text-sm rounded hover:bg-warm-gold transition-colors"
            >
              添加規則
            </button>
          </div>

          <div className="space-y-3">
            {customRules.map((rule, _index) => (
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
                  className="px-2 py-1 bg-bg-dark/80 text-text-secondary/20 rounded text-sm"
                >
                  {ruleTypeOptions.map(option => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>

                {rule.type === 'numbering' ? (
                  <select
                    value={rule.value}
                    onChange={(e) => updateCustomRule(rule.id, { value: e.target.value })}
                    className="flex-1 px-2 py-1 bg-bg-dark/80 text-text-secondary/20 rounded text-sm"
                  >
                    <option value="sequential">順序編號</option>
                    <option value="roman">羅馬數字</option>
                  </select>
                ) : rule.type === 'chapter' ? (
                  <select
                    value={rule.value}
                    onChange={(e) => updateCustomRule(rule.id, { value: e.target.value })}
                    className="flex-1 px-2 py-1 bg-bg-dark/80 text-text-secondary/20 rounded text-sm"
                  >
                    <option value="auto">自動偵測</option>
                    <option value="ch01">固定章節</option>
                  </select>
                ) : (
                  <input
                    type="text"
                    value={rule.value}
                    onChange={(e) => updateCustomRule(rule.id, { value: e.target.value })}
                    placeholder="輸入規則值"
                    className="flex-1 px-2 py-1 bg-bg-dark/80 text-text-secondary/20 rounded text-sm"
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
        <h4 className="text-base font-medium text-text-secondary/20 mb-4 flex items-center">
          <span className="text-xl mr-2">👁️</span>
          重命名預覽 ({previews.length} 張圖片)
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
            <span className="text-text-secondary/40">{previews.length} 張圖片</span>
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