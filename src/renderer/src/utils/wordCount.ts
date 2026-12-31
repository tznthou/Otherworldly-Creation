import { Descendant, Text } from 'slate';

// 不用 Slate 的 Node.string：遇到少了 children 的內容它會丟例外，整本書就打不開
const textOf = (node: Descendant): string =>
  Text.isText(node) ? node.text : (node?.children ?? []).map(textOf).join('');

/** 每段一行的純文字 */
export const plainText = (content: Descendant[]): string => content.map(textOf).join('\n');

/** 中文算字，英文算單字 */
export const countWords = (text: string): number =>
  (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[a-zA-Z]+/g) ?? []).length;
