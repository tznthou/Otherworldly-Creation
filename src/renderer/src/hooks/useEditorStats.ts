import { useState, useEffect, useCallback } from 'react';
import { Descendant, Editor } from 'slate';
import { EditorStats } from '../components/Layout/StatusBar';
import { countWords, plainText } from '../utils/wordCount';
import { createLogger } from '../utils/logger';

// 創建模組專用 logger
const log = createLogger('useEditorStats');

export const useEditorStats = (editor?: Editor, content?: Descendant[]): EditorStats => {
  const [stats, setStats] = useState<EditorStats>({
    wordCount: 0,
    characterCount: 0,
    lineCount: 0,
    cursorPosition: {
      line: 1,
      column: 1
    },
    selectedText: undefined
  });

  const calculateStats = useCallback(() => {
    if (!editor || !content) {
      return;
    }

    try {
      const fullText = plainText(content);
      const wordCount = countWords(fullText);
      
      // 計算字符數（不包括空格）
      const characterCount = fullText.replace(/\s/g, '').length;
      
      // 計算行數
      const lineCount = fullText.split('\n').length;
      
      // 獲取光標位置
      let cursorPosition = { line: 1, column: 1 };
      if (editor.selection) {
        try {
          const { anchor } = editor.selection;
          if (anchor) {
            const line = anchor.path[0];
            const beforeCursor = Editor.string(editor, { anchor: Editor.start(editor, [line]), focus: anchor });
            cursorPosition = { line: line + 1, column: beforeCursor.length + 1 };
          }
        } catch (error) {
          log.warn('計算光標位置時發生錯誤:', error);
        }
      }
      
      // 獲取選中文本
      let selectedText: string | undefined;
      if (editor.selection && !(editor.selection.anchor.path.join('.') === editor.selection.focus.path.join('.') && editor.selection.anchor.offset === editor.selection.focus.offset)) {
        try {
          selectedText = Editor.string(editor, editor.selection);
        } catch (error) {
          log.warn('獲取選中文本時發生錯誤:', error);
        }
      }

      setStats({
        wordCount,
        characterCount,
        lineCount,
        cursorPosition,
        selectedText
      });
    } catch (error) {
      log.error('計算編輯器統計時發生錯誤:', error);
    }
  }, [editor, content]);

  // 當編輯器或內容變化時重新計算統計
  useEffect(() => {
    calculateStats();
  }, [calculateStats]);

  // 監聽編輯器選擇變化
  useEffect(() => {
    if (!editor) return;

    const handleSelectionChange = () => {
      // 延遲計算以確保選擇已更新
      setTimeout(calculateStats, 10);
    };

    // 監聽編輯器選擇變化事件
    const originalOnChange = editor.onChange;
    editor.onChange = () => {
      if (originalOnChange) {
        originalOnChange();
      }
      handleSelectionChange();
    };

    return () => {
      editor.onChange = originalOnChange;
    };
  }, [editor, calculateStats]);

  return stats;
};