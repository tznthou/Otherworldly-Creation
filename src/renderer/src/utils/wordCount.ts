import { Descendant, Node } from 'slate';

/** 每段一行的純文字 */
export const plainText = (content: Descendant[]): string => content.map(node => Node.string(node)).join('\n');

/** 中文算字，英文算單字 */
export const countWords = (text: string): number =>
  (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[a-zA-Z]+/g) ?? []).length;
