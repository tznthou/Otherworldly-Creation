import React, { useCallback, useMemo, useEffect, useState } from 'react';
import { createEditor, Descendant, Editor, Transforms, Range, Element } from 'slate';
import { Slate, Editable, withReact, ReactEditor, RenderElementProps, RenderLeafProps, useSlate } from 'slate-react';
import { withHistory } from 'slate-history';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { selectEditorSettings, toggleSettings, toggleReadingMode, selectIsReadingMode, toggleFocusWritingMode, selectIsFocusWritingMode } from '../../store/slices/editorSlice';
import SaveStatusIndicator from '../UI/SaveStatusIndicator';
import { createLogger } from '../../utils/logger';

// 創建模組專用 logger
const log = createLogger('SlateEditor');

// 定義編輯器節點類型
type CustomElement = {
  type: 'paragraph' | 'heading' | 'quote' | 'list-item' | 'bulleted-list';
  children: CustomText[];
  level?: number; // 用於標題級別
};

type CustomText = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  code?: boolean;
};

declare module 'slate' {
  interface CustomTypes {
    Editor: ReactEditor;
    Element: CustomElement;
    Text: CustomText;
  }
}

// 放在元件外面：每次重畫都換一個新函式的話，Slate 會把整章的段落拆掉重建
const renderElement = ({ element, attributes, children }: RenderElementProps) => {
  switch (element.type) {
    case 'heading': {
      const level = element.level || 1;
      const HeadingTag = `h${Math.min(level, 6)}` as keyof JSX.IntrinsicElements;
      return React.createElement(
        HeadingTag,
        {
          ...attributes,
          className: `text-${4 - Math.min(level, 3)}xl font-bold text-warm-gold mb-4`,
        },
        children
      );
    }
    case 'quote':
      return (
        <blockquote
          {...attributes}
          className="border-l-4 border-warm-gold pl-4 italic text-gray-300 my-4"
        >
          {children}
        </blockquote>
      );
    case 'bulleted-list':
    case 'list-item':
      return (
        <div {...attributes} className="mb-2 ml-4 flex">
          <span className="text-warm-gold mr-2">•</span>
          <span className="flex-1">{children}</span>
        </div>
      );
    default:
      return (
        <p {...attributes} className="mb-4 leading-relaxed">
          {children}
        </p>
      );
  }
};

const renderLeaf = ({ leaf, attributes, children }: RenderLeafProps) => {
  const typedLeaf = leaf as CustomText;
  let content = children;

  if (typedLeaf.bold) {
    content = <strong className="font-bold">{content}</strong>;
  }
  if (typedLeaf.italic) {
    content = <em className="italic">{content}</em>;
  }
  if (typedLeaf.underline) {
    content = <u className="underline">{content}</u>;
  }
  if (typedLeaf.code) {
    content = (
      <code className="bg-bg-light/50 backdrop-blur-sm px-2 py-1 rounded text-sm font-mono text-warm-gold">
        {content}
      </code>
    );
  }

  return <span {...attributes}>{content}</span>;
};

const emptyParagraph = (): CustomElement => ({ type: 'paragraph', children: [{ text: '' }] });

/** 稿子格式壞掉時，盡量留下能用的段落，不讓整個編輯器打不開 */
const usableContent = (value: Descendant[]): Descendant[] => {
  if (!Array.isArray(value) || value.length === 0) return [emptyParagraph()];
  return value.map(node => {
    if (node && typeof node === 'object') {
      if ('text' in node) return node;
      if (Array.isArray(node.children)) return node.children.length > 0 ? node : { ...node, children: [{ text: '' }] };
    }
    log.warn('段落格式不對，換成空白段落', node);
    return emptyParagraph();
  });
};

interface SlateEditorProps {
  value: Descendant[];
  onChange: (value: Descendant[]) => void;
  placeholder?: string;
  autoFocus?: boolean;
  onSave?: () => void;
  onAIWrite?: () => void;
  onEditorReady?: (editor: Editor) => void;
  isSaving?: boolean;
  isGenerating?: boolean;
  showToolbar?: boolean;
}

// 更安全的編輯器組件包裝
const SafeSlateEditor: React.FC<SlateEditorProps> = (props) => {
  try {
    // 立即記錄和驗證 props
    log.debug('[SafeSlateEditor] Props received:', {
      hasValue: 'value' in props,
      valueType: typeof props.value,
      isArray: Array.isArray(props.value),
      length: Array.isArray(props.value) ? props.value.length : 'N/A'
    });

    // 確保 value 是有效的
    const safeProps = {
      ...props,
      value: Array.isArray(props.value) && props.value.length > 0 
        ? props.value 
        : [{ type: 'paragraph' as const, children: [{ text: '' }] } as CustomElement]
    };

    return <SlateEditorCore {...safeProps} />;
  } catch (error) {
    log.error('[SafeSlateEditor] Props validation error:', error);
    return (
      <div className="w-full p-6 bg-red-900/20 border border-red-500 rounded-lg">
        <h3 className="text-red-400 text-lg font-bold mb-2">編輯器初始化錯誤</h3>
        <p className="text-red-300 text-sm">無法初始化編輯器組件</p>
        <button onClick={() => window.location.reload()} className="mt-4 px-4 py-2 bg-red-600 text-white rounded">
          重新整理
        </button>
      </div>
    );
  }
};

const SlateEditorCore: React.FC<SlateEditorProps> = ({
  value,
  onChange,
  placeholder = '開始寫作...',
  autoFocus = false,
  onSave,
  onAIWrite,
  onEditorReady, // 新增參數
  isSaving = false,
  isGenerating = false,
  showToolbar = true
}) => {
  log.debug('[SlateEditorCore] Initializing with value:', {
    type: typeof value,
    isArray: Array.isArray(value),
    length: Array.isArray(value) ? value.length : 'N/A'
  });
  const [editor] = useState(() => withHistory(withReact(createEditor())));
  // Slate 只在掛上時讀一次，換章節靠外層的 key 重新掛
  const [initialValue] = useState(() => usableContent(value));

  const settings = useAppSelector(selectEditorSettings);
  
  useEffect(() => {
    onEditorReady?.(editor);
  }, [editor, onEditorReady]);

  const handleChange = useCallback((newValue: Descendant[]) => {
    if (editor.operations.some(operation => operation.type !== 'set_selection')) onChange(newValue);
  }, [editor, onChange]);

  // 處理鍵盤快捷鍵
  const handleKeyDown = useCallback((event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey) {
      switch (event.key) {
        case 'b':
          event.preventDefault();
          toggleMark(editor, 'bold');
          break;
        case 'i':
          event.preventDefault();
          toggleMark(editor, 'italic');
          break;
        case 'u':
          event.preventDefault();
          toggleMark(editor, 'underline');
          break;
        case '`':
          event.preventDefault();
          toggleMark(editor, 'code');
          break;
        case 's':
          event.preventDefault();
          onSave?.();
          break;
      }
    }

    // 處理 Enter 鍵
    if (event.key === 'Enter') {
      const { selection } = editor;
      if (selection && Range.isCollapsed(selection)) {
        const [match] = Editor.nodes(editor, {
          match: (n): n is CustomElement => Element.isElement(n) && Editor.isBlock(editor, n),
        });

        if (match) {
          const [block] = match as [CustomElement, number[]];
          if ('type' in block && block.type === 'quote') {
            event.preventDefault();
            Transforms.insertNodes(editor, {
              type: 'paragraph' as const,
              children: [{ text: '' }],
            } as CustomElement);
          }
        }
      }
    }
  }, [editor, onSave]);

  // 優化的編輯器樣式計算
  const editorStyle = useMemo(() => ({
    minHeight: '100vh',
    fontFamily: settings.fontFamily,
    fontSize: `${settings.fontSize}px`,
    fontWeight: settings.fontWeight,
    lineHeight: settings.lineHeight,
    letterSpacing: `${settings.letterSpacing}px`,
    textAlign: settings.textAlign as 'left' | 'center' | 'right' | 'justify',
    color: settings.textColor,
    backgroundColor: settings.backgroundColor,
    whiteSpace: settings.wordWrap ? 'pre-wrap' : 'pre' as 'pre-wrap' | 'pre',
  }), [settings]);


  // 錯誤邊界包裝
  try {
    return (
      <div 
        className="w-full transition-all duration-300"
        style={{ 
          backgroundColor: settings.backgroundColor
        }}
      >
        <Slate editor={editor} initialValue={initialValue} onChange={handleChange}>
        <div className="w-full">
          {/* 內聯工具欄 */}
          {showToolbar && (
            <InlineToolbar 
              onSave={onSave}
              onAIWrite={onAIWrite}
              isSaving={isSaving}
              isGenerating={isGenerating}
            />
          )}
          
          {/* 行號顯示 */}
          {settings.showLineNumbers && (
            <div className="absolute left-0 top-0 bottom-0 w-12 bg-bg-light/50 backdrop-blur-sm/50 border-r border-warm-gold/10 text-xs text-gray-500 p-2">
              {/* 行號實現可以在後續版本中添加 */}
            </div>
          )}
          
          <Editable
            renderElement={renderElement}
            renderLeaf={renderLeaf}
            placeholder={placeholder}
            spellCheck={settings.spellCheck}
            autoFocus={autoFocus}
            onKeyDown={handleKeyDown}
            className={`p-6 focus:outline-none transition-all duration-300 ${
              settings.showLineNumbers ? 'pl-16' : ''
            }`}
            style={editorStyle}
          />
        </div>
      </Slate>
    </div>
  );
  } catch (error) {
    log.error('[SlateEditor] Render error:', error);
    log.error('[SlateEditor] Error details:', {
      value,
      initialValue,
      error: error instanceof Error ? error.message : String(error)
    });
    
    // 返回錯誤狀態的編輯器
    return (
      <div className="w-full p-6 bg-red-900/20 border border-red-500 rounded-lg">
        <div className="text-red-400 mb-4">
          <h3 className="text-lg font-bold mb-2">編輯器載入錯誤</h3>
          <p className="text-sm">無法載入章節內容，請重新整理頁面或聯繫支援。</p>
          <details className="mt-4">
            <summary className="cursor-pointer text-xs">錯誤詳情</summary>
            <pre className="mt-2 text-xs overflow-auto">
              {error instanceof Error ? error.stack : String(error)}
            </pre>
          </details>
        </div>
        <button 
          onClick={() => window.location.reload()} 
          className="btn-primary"
        >
          重新整理頁面
        </button>
      </div>
    );
  }
};

// 輔助函數：切換文本標記
const toggleMark = (editor: Editor, format: keyof CustomText) => {
  const isActive = isMarkActive(editor, format);

  if (isActive) {
    Editor.removeMark(editor, format);
  } else {
    Editor.addMark(editor, format, true);
  }
};

// 輔助函數：檢查標記是否激活
const isMarkActive = (editor: Editor, format: keyof CustomText) => {
  const marks = Editor.marks(editor);
  return marks ? marks[format as keyof typeof marks] === true : false;
};

// 輔助函數：切換塊級元素（簡化版，避免嵌套問題）
const toggleBlock = (editor: Editor, format: CustomElement['type']) => {
  const isActive = isBlockActive(editor, format);
  
  // 對於列表項目，正確實現切換邏輯
  if (format === 'list-item') {
    const newProperties: Partial<CustomElement> = {
      type: isActive ? 'paragraph' : 'list-item', // 修復：正確切換到列表項目
    };
    Transforms.setNodes(editor, newProperties);
    return;
  }

  const newProperties: Partial<CustomElement> = {
    type: isActive ? 'paragraph' : format,
  };

  Transforms.setNodes(editor, newProperties);
};

// 輔助函數：檢查塊級元素是否激活
const isBlockActive = (editor: Editor, format: CustomElement['type']) => {
  const { selection } = editor;
  if (!selection) return false;

  const [match] = Array.from(
    Editor.nodes(editor, {
      at: Editor.unhangRange(editor, selection),
      match: (n): n is CustomElement => Element.isElement(n) && Editor.isBlock(editor, n) && 'type' in (n as CustomElement) && (n as CustomElement).type === format,
    })
  );

  return !!match;
};

// 內聯工具欄組件（在 Slate 上下文內部）
interface InlineToolbarProps {
  onSave?: () => void;
  onAIWrite?: () => void;
  isSaving?: boolean;
  isGenerating?: boolean;
}

interface ToolbarButtonProps {
  active: boolean;
  onMouseDown: (event: React.MouseEvent) => void;
  children: React.ReactNode;
  title?: string;
}

const ToolbarButton: React.FC<ToolbarButtonProps> = ({ 
  active, 
  onMouseDown, 
  children, 
  title 
}) => (
  <button
    type="button"
    title={title}
    className={`px-3 py-2 rounded-lg transition-colors ${
      active 
        ? 'bg-warm-gold/50 text-text-primary' 
        : 'bg-bg-light/50 backdrop-blur-sm text-gray-300 hover:bg-bg-dark/80 hover:text-white'
    }`}
    onMouseDown={onMouseDown}
  >
    {children}
  </button>
);

const InlineToolbar: React.FC<InlineToolbarProps> = ({
  onSave,
  onAIWrite,
  isSaving = false,
  isGenerating = false,
}) => {
  const editor = useSlate(); // 現在可以安全使用，因為在 Slate 組件內部
  const dispatch = useAppDispatch();
  const isReadingMode = useAppSelector(selectIsReadingMode);
  const isFocusWritingMode = useAppSelector(selectIsFocusWritingMode);

  return (
    <div className="border-b border-warm-gold/10 p-4 flex flex-wrap items-center justify-between gap-2 bg-bg-dark whitespace-nowrap">
      {/* 格式化工具 */}
      <div className="flex items-center space-x-2">
        {/* 文本格式 */}
        <div className="flex items-center space-x-1">
          <ToolbarButton
            active={isMarkActive(editor, 'bold')}
            onMouseDown={(event) => {
              event.preventDefault();
              toggleMark(editor, 'bold');
            }}
            title="粗體 (Ctrl+B)"
          >
            <strong>B</strong>
          </ToolbarButton>
          
          <ToolbarButton
            active={isMarkActive(editor, 'italic')}
            onMouseDown={(event) => {
              event.preventDefault();
              toggleMark(editor, 'italic');
            }}
            title="斜體 (Ctrl+I)"
          >
            <em>I</em>
          </ToolbarButton>
          
          <ToolbarButton
            active={isMarkActive(editor, 'underline')}
            onMouseDown={(event) => {
              event.preventDefault();
              toggleMark(editor, 'underline');
            }}
            title="底線 (Ctrl+U)"
          >
            <u>U</u>
          </ToolbarButton>
          
          <ToolbarButton
            active={isMarkActive(editor, 'code')}
            onMouseDown={(event) => {
              event.preventDefault();
              toggleMark(editor, 'code');
            }}
            title="程式碼 (Ctrl+`)"
          >
            {'</>'}
          </ToolbarButton>
        </div>

        <div className="w-px h-6 bg-bg-dark/80 mx-2"></div>

        {/* 塊級元素 */}
        <div className="flex items-center space-x-1">
          <ToolbarButton
            active={isBlockActive(editor, 'heading')}
            onMouseDown={(event) => {
              event.preventDefault();
              toggleBlock(editor, 'heading');
            }}
            title="標題"
          >
            H1
          </ToolbarButton>
          
          <ToolbarButton
            active={isBlockActive(editor, 'quote')}
            onMouseDown={(event) => {
              event.preventDefault();
              toggleBlock(editor, 'quote');
            }}
            title="引用"
          >
            "
          </ToolbarButton>
        </div>
      </div>

      {/* 操作按鈕 */}
      <div className="flex flex-wrap items-center gap-2">
        {/* 閱讀模式按鈕 */}
        <button
          onClick={() => dispatch(toggleReadingMode())}
          className={`p-2 rounded-lg transition-colors ${
            isReadingMode 
              ? 'bg-warm-gold/50 text-text-primary' 
              : 'bg-bg-light/50 backdrop-blur-sm text-gray-300 hover:bg-bg-dark/80 hover:text-white'
          }`}
          title="閱讀模式"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
          </svg>
        </button>

        {/* 專注寫作模式按鈕 */}
        <button
          onClick={() => dispatch(toggleFocusWritingMode())}
          className={`p-2 rounded-lg transition-colors ${
            isFocusWritingMode 
              ? 'bg-clay-orange/30 text-white' 
              : 'bg-bg-light/50 backdrop-blur-sm text-gray-300 hover:bg-bg-dark/80 hover:text-white'
          }`}
          title="專注寫作模式"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
          </svg>
        </button>

        {/* 設定按鈕 */}
        <button
          onClick={() => dispatch(toggleSettings())}
          className="p-2 bg-bg-light/50 backdrop-blur-sm text-gray-300 hover:bg-bg-dark/80 hover:text-white rounded-lg transition-colors"
          title="編輯器設定"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </button>

        <div className="w-px h-6 bg-bg-dark/80 mx-2"></div>

        {/* 儲存狀態指示器 */}
        <div className="flex items-center">
          <SaveStatusIndicator />
        </div>

        <div className="w-px h-6 bg-bg-dark/80 mx-2"></div>

        {onAIWrite && (
          <button
            onClick={onAIWrite}
            disabled={isGenerating}
            className="btn-secondary flex items-center space-x-2"
            title="AI 續寫"
          >
            <span>🤖</span>
            <span>{isGenerating ? 'AI 生成中...' : 'AI 續寫'}</span>
          </button>
        )}
        
        {onSave && (
          <button
            onClick={onSave}
            disabled={isSaving}
            className="btn-primary flex items-center space-x-2"
            title="儲存 (Ctrl+S)"
          >
            <span>💾</span>
            <span>{isSaving ? '儲存中...' : '儲存'}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default SafeSlateEditor;
export { toggleMark, toggleBlock, isMarkActive, isBlockActive };

