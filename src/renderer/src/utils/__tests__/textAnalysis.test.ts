import type { Descendant } from 'slate';
import { cluesIn, extractDialogues, linesOf, rhythmOf, slateToPlainText } from '../nlpUtils';

const paragraphs = (...texts: string[]) =>
  texts.map(text => ({ type: 'paragraph', children: [{ text }] })) as unknown as Descendant[];

const cast = [{ id: 'ming', name: '小明' }, { id: 'mei', name: '林美', aliases: ['阿美'] }];

const speakers = (...texts: string[]) => {
  const spoken: Record<string, string[]> = {};
  for (const { speakerId = 'unknown', dialogue } of extractDialogues(slateToPlainText(paragraphs(...texts)), cast)) {
    (spoken[speakerId] ??= []).push(dialogue);
  }
  return spoken;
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

describe('一個角色在各章的台詞', () => {
  const chapter = (id: string, ...texts: string[]) => ({ id, title: id, content: paragraphs(...texts) });

  it('寫明是誰說的和附近提到的分開，沒有台詞的章節不列', () => {
    expect(linesOf(cast[1], cast, [
      chapter('一', '林美說：「走吧。」', '阿美推開門。', '「誰？」'),
      chapter('二', '小明說：「等等。」'),
      chapter('三', '「早。」林美說。'),
    ])).toEqual([
      { id: '一', title: '一', said: ['走吧。'], nearby: ['誰？'] },
      { id: '三', title: '三', said: ['早。'], nearby: [] },
    ]);
  });

  it('別人說的話提到這個角色，不算他的', () => {
    expect(linesOf(cast[1], cast, [chapter('一', '老闆看著林美，說：「歡迎。」', '老闆說：「林美，坐。」')])
      .flatMap(({ nearby }) => nearby)).toEqual([]);
  });
});

describe('衝突和伏筆的線索', () => {
  it('每個句子各算各的，照稿子的順序', () => {
    expect(cluesIn('他們爭吵。天亮了。敵人發動攻擊！原來那是預言。')).toEqual([
      { kind: 'conflict', label: '人際', words: ['爭吵'], sentence: '他們爭吵。' },
      { kind: 'conflict', label: '外在', words: ['攻擊', '敵人'], sentence: '敵人發動攻擊！' },
      { kind: 'setup', label: '事件', words: ['預言'], sentence: '原來那是預言。' },
      { kind: 'payoff', label: '人物', words: ['原來'], sentence: '原來那是預言。' },
    ]);
  });

  it('沒有就是沒有', () => {
    expect(cluesIn('天亮了。')).toEqual([]);
  });
});

describe('節奏', () => {
  it('算出平均句長和對話比例，空白不算字', () => {
    expect(rhythmOf('他跑。她追。\n 「走！」')).toEqual({ sentences: 3, sentenceLength: 3, dialogueShare: 0.4 });
  });

  it('沒有內容時不會算出 NaN', () => {
    expect(rhythmOf('')).toEqual({ sentences: 0, sentenceLength: 0, dialogueShare: 0 });
  });
});

it('標題、清單與粗體裡的字都算內容', () => {
  expect(slateToPlainText([
    { type: 'heading-one', children: [{ text: '序章' }] },
    { type: 'bulleted-list', children: [{ type: 'list-item', children: [{ text: '甲' }, { text: '乙', bold: true }] }] },
  ] as unknown as Descendant[])).toBe('序章\n甲乙');
});
