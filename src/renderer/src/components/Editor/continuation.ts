import { Editor, Element, Point, Range, Transforms } from 'slate';

/** 選取一段文字時從選取範圍的結尾接著寫，不會蓋掉選到的內容；沒點過編輯器就接在文末 */
export function continuationPoint(editor: Editor): Point {
  return editor.selection ? Range.end(editor.selection) : Editor.end(editor, []);
}

/** 游標前後的純文字，一個段落一行 */
export function textAround(editor: Editor, point: Point): { before: string; after: string } {
  return {
    before: plainText(editor, { anchor: Editor.start(editor, []), focus: point }),
    after: plainText(editor, { anchor: point, focus: Editor.end(editor, []) }),
  };
}

function plainText(editor: Editor, range: Range): string {
  const blocks = Editor.nodes(editor, {
    at: range,
    match: node => Element.isElement(node) && Editor.isBlock(editor, node),
    mode: 'lowest',
  });
  return Array.from(blocks, ([, path]) => {
    const inside = Range.intersection(range, Editor.range(editor, path));
    return inside ? Editor.string(editor, inside) : '';
  }).join('\n');
}

/** 把生成的內容放進稿子：第一段接在游標後面，其餘各自成段 */
export function insertStory(editor: Editor, at: Point, story: string): void {
  const paragraphs = story.split('\n').map(line => line.trimEnd()).filter(Boolean);
  Editor.withoutNormalizing(editor, () => {
    Transforms.select(editor, at);
    paragraphs.forEach((paragraph, index) => {
      if (index > 0) {
        Transforms.splitNodes(editor, { always: true });
        // 從標題後面接著寫時，新的段落不該也是標題
        Transforms.setNodes(editor, { type: 'paragraph' }, {
          match: node => Element.isElement(node) && node.type === 'heading',
        });
      }
      Transforms.insertText(editor, paragraph);
    });
  });
}
