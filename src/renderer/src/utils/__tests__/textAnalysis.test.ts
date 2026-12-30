import type { Descendant } from 'slate';
import {
  analyzeChapterDialogues, analyzePace, detectConflictPoints, slateToPlainText,
} from '../nlpUtils';

const paragraphs = (...texts: string[]) =>
  texts.map(text => ({ type: 'paragraph', children: [{ text }] })) as unknown as Descendant[];

const cast = [{ id: 'ming', name: '小明' }, { id: 'mei', name: '林美', aliases: ['阿美'] }];

const speakers = (...texts: string[]) => {
  const { characterDialogues, unassignedDialogues } = analyzeChapterDialogues(paragraphs(...texts), 'c1', cast);
  return {
    ...Object.fromEntries([...characterDialogues].map(([id, lines]) => [id, lines.map(line => line.dialogue)])),
    ...(unassignedDialogues.length ? { unknown: unassignedDialogues.map(line => line.dialogue) } : {}),
  };
};

describe('誰說了這句話', () => {
  it.each([
    ['說話的人在前面', ['小明說：「走吧。」'], { ming: ['走吧。'] }],
    ['說話的人在後面', ['「你是誰？」小明問。'], { ming: ['你是誰？'] }],
    ['用綽號', ['阿美笑著說：「好啊！」'], { mei: ['好啊！'] }],
    ['彎引號', ['小明低聲道：“別動。”'], { ming: ['別動。'] }],
    ['一來一往', ['小明說：「走吧。」林美回答：「等等。」'], { ming: ['走吧。'], mei: ['等等。'] }],
    ['分段的一來一往', ['「走吧。」小明說。', '「等等。」林美說。'], { ming: ['走吧。'], mei: ['等等。'] }],
    ['提到別人但說話的是自己', ['小明看著林美，說：「走吧。」'], { ming: ['走吧。'] }],
    ['沒寫是誰', ['小明推開門。', '「誰？」'], { unknown: ['誰？'] }],
    ['不在角色表裡的人', ['老闆說：「歡迎。」'], { unknown: ['歡迎。'] }],
  ])('%s', (_, texts, expected) => {
    expect(speakers(...texts)).toEqual(expected);
  });
});

describe('中文斷句', () => {
  it('每個句子各算各的，不會整段當成一句', () => {
    const found = detectConflictPoints('他們爭吵。天亮了。敵人發動攻擊！');
    expect(found.map(({ context }) => context.trim()).sort()).toEqual(['他們爭吵。', '敵人發動攻擊！'].sort());
    expect(found.find(({ context }) => context.includes('敵人'))?.position).toBe('他們爭吵。天亮了。'.length);
  });

  it('短句緊湊、長句緩慢', () => {
    const fast = analyzePace('他跑。她追。門撞開。他跳下去。'.repeat(20));
    const slow = analyzePace(`${'那是一座很久以前就已經荒廢而且再也沒有任何人願意提起的安靜古老城市'}。`.repeat(20));
    expect(fast.overallPace).toBe('fast');
    expect(slow.overallPace).toBe('slow');
  });

  it('沒有內容時不會算出 NaN', () => {
    expect(analyzePace('').paceScore).toBeGreaterThan(0);
  });
});

it('標題、清單與粗體裡的字都算內容', () => {
  expect(slateToPlainText([
    { type: 'heading-one', children: [{ text: '序章' }] },
    { type: 'bulleted-list', children: [{ type: 'list-item', children: [{ text: '甲' }, { text: '乙', bold: true }] }] },
  ] as unknown as Descendant[])).toBe('序章\n甲乙');
});
