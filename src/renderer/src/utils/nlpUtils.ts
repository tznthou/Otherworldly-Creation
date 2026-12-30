import { Node, type Descendant } from 'slate';

export interface DialogueExtraction {
  speakerId?: string;
  speakerName?: string;
  dialogue: string;
  /** 對話前後各 50 個字，用來判斷附近有沒有提到某個人 */
  context: string;
}

export interface KnownCharacter {
  id: string;
  name: string;
  aliases?: string[];
}

/** 章節內容變成純文字，一個段落一行 */
export function slateToPlainText(nodes: Descendant[]): string {
  return Array.isArray(nodes) ? nodes.map(node => Node.string(node)).join('\n') : '';
}

/** 斷句。結尾的引號跟著前一句，每個字都會落在某一句裡 */
export function splitSentences(text: string): { text: string; position: number }[] {
  const parts = text.match(/[\s\S]*?(?:[。！？!?…\n]+|\.(?=\s|$))[」』”’"）]*|[\s\S]+$/g) ?? [];
  let position = 0;
  return parts
    .map(part => {
      const sentence = { text: part, position };
      position += part.length;
      return sentence;
    })
    .filter(sentence => sentence.text.trim());
}

/** 名字常見的叫法：林小美叫小美，艾莉絲·凡恩叫艾莉絲。單一個字太容易認錯，不算 */
export function nicknamesOf(name: string): string[] {
  const parts = name.split(/[·・．\s]+/).filter(Boolean);
  if (parts.length > 1) return parts.filter(part => part.length > 1);
  return /^[\u4e00-\u9fff]{3,4}$/.test(name) ? [name.slice(-2)] : [];
}

const QUOTED = /「([^」]*)」|『([^』]*)』|“([^”]*)”|‘([^’]*)’|"([^"]*)"/g;
const SPEAKING = /說|(?:^|[^知])道|講|問|答|回應|回道|叫|喊|嘆|笑|哭|罵|吼|唸|吟|低語|細語/;
const REPLYING = /答|回應|回道|反問|反駁/;
const PRONOUN = /^(?:我|你|妳|您|他|她|它|牠|咱|對方|那人|這人|有人)們?$/;

interface Speaker {
  character?: KnownCharacter;
  name?: string;
}

const firstNamed = (clause: string, characters: KnownCharacter[]): KnownCharacter | undefined => {
  let found: { character: KnownCharacter; at: number; length: number } | undefined;
  for (const character of characters) {
    for (const name of [character.name, ...(character.aliases ?? [])]) {
      const at = name ? clause.indexOf(name) : -1;
      if (at >= 0 && (!found || at < found.at || (at === found.at && name.length > found.length))) {
        found = { character, at, length: name.length };
      }
    }
  }
  return found?.character;
};

/** 從「小明看著林美，說：」這種敘述找出說話的人：離動詞最近、有名字的那一小句，取最前面的名字 */
const speakerIn = (narration: string, characters: KnownCharacter[]): Speaker => {
  const attribution = narration.trim().replace(/^[，,\s]+/, '');
  const clauses = attribution.split(/[，,、；;]/).map(clause => clause.trim()).filter(Boolean);
  const verbClause = clauses.map(clause => SPEAKING.test(clause)).lastIndexOf(true);
  const upToVerb = verbClause < 0 ? clauses : clauses.slice(0, verbClause + 1);
  for (const clause of [...upToVerb].reverse()) {
    const character = firstNamed(clause, characters);
    if (character) return { character, name: character.name };
  }
  const subject = (upToVerb.at(-1) ?? '').split(SPEAKING)[0].trim();
  const isName = subject.length > 0 && subject.length <= 10 && !PRONOUN.test(subject);
  return { name: isName ? subject : undefined };
};

const identifySpeaker = (before: string, after: string, characters: KnownCharacter[]): Speaker => {
  const introduces = /[：:]\s*$/.test(before) || new RegExp(`(?:${SPEAKING.source})[，,]?\\s*$`).test(before);
  if (introduces) return speakerIn(before, characters);

  // 「走吧。」林美回答：「等等。」這種寫法，後面那句是在引出下一句話
  const introducesNext = /[：:]\s*$/.test(after) && REPLYING.test(after);
  return SPEAKING.test(after) && !introducesNext ? speakerIn(after, characters) : {};
};

/** 找出所有對話，並從前後的敘述判斷是誰說的 */
export function extractDialogues(text: string, characters: KnownCharacter[] = []): DialogueExtraction[] {
  const quotes = [...text.matchAll(QUOTED)];
  return quotes.flatMap((quote, index) => {
    const dialogue = quote.slice(1).find(group => group !== undefined)?.trim();
    if (!dialogue) return [];
    const start = quote.index;
    const end = start + quote[0].length;
    const previousEnd = index > 0 ? quotes[index - 1].index + quotes[index - 1][0].length : 0;
    const nextStart = quotes[index + 1]?.index ?? text.length;
    const before = text.slice(previousEnd, start).split(/[。！？!?…\n]/).at(-1) ?? '';
    const after = text.slice(end, nextStart).split(/[。！？!?…\n]/)[0];
    const speaker = identifySpeaker(before, after, characters);
    return [{
      speakerId: speaker.character?.id,
      speakerName: speaker.name,
      dialogue,
      context: text.slice(Math.max(0, start - 50), end + 50),
    }];
  });
}

export interface ChapterText {
  id: string;
  title: string;
  content: Descendant[];
}

export interface CharacterLines {
  id: string;
  title: string;
  /** 稿子裡寫明是這個角色說的 */
  said: string[];
  /** 沒寫明是誰說的，但附近提到這個角色 */
  nearby: string[];
}

/** 一個角色在各章說過的話，沒有的章節不列 */
export function linesOf(character: KnownCharacter, cast: KnownCharacter[], chapters: ChapterText[]): CharacterLines[] {
  const names = [character.name, ...(character.aliases ?? [])];
  return chapters.flatMap(({ id, title, content }) => {
    const dialogues = extractDialogues(slateToPlainText(content), cast);
    const said = dialogues.filter(({ speakerId }) => speakerId === character.id).map(({ dialogue }) => dialogue);
    const nearby = dialogues
      .filter(({ speakerName, context }) => !speakerName && names.some(name => context.includes(name)))
      .map(({ dialogue }) => dialogue);
    return said.length || nearby.length ? [{ id, title, said, nearby }] : [];
  });
}

export type ClueKind = 'conflict' | 'setup' | 'payoff';

const CLUES: { kind: ClueKind; label: string; words: string[] }[] = [
  { kind: 'conflict', label: '內心', words: ['掙扎', '猶豫', '矛盾', '困惑', '迷茫', '痛苦', '煎熬', '糾結', '抉擇'] },
  { kind: 'conflict', label: '外在', words: ['戰鬥', '攻擊', '威脅', '危險', '敵人', '對抗', '阻礙', '障礙'] },
  { kind: 'conflict', label: '人際', words: ['爭吵', '分歧', '誤解', '背叛', '欺騙', '嫉妒', '憤怒', '失望', '傷害', '報復'] },
  { kind: 'conflict', label: '社會', words: ['革命', '抗議', '壓迫', '不公', '階級', '歧視', '偏見', '體制'] },
  { kind: 'setup', label: '人物', words: ['神秘', '隱藏', '秘密', '身份', '來歷不明'] },
  { kind: 'setup', label: '事件', words: ['預言', '預兆', '暗示', '線索', '前兆'] },
  { kind: 'payoff', label: '人物', words: ['原來', '真相', '揭露', '事實上', '實際上'] },
  { kind: 'payoff', label: '事件', words: ['應驗', '成真', '證實', '果然', '如所料'] },
];

export interface Clue {
  kind: ClueKind;
  label: string;
  words: string[];
  sentence: string;
}

/** 含有衝突或伏筆常用詞的句子，照稿子的順序 */
export function cluesIn(text: string): Clue[] {
  return splitSentences(text).flatMap(sentence =>
    CLUES.flatMap(({ kind, label, words }) => {
      const found = words.filter(word => sentence.text.includes(word));
      return found.length ? [{ kind, label, words: found, sentence: sentence.text.trim() }] : [];
    }));
}

export interface Rhythm {
  sentences: number;
  /** 平均一句幾個字 */
  sentenceLength: number;
  /** 引號裡的字占全部的比例，0 到 1 */
  dialogueShare: number;
}

export function rhythmOf(text: string): Rhythm {
  const lengthOf = (value: string) => value.replace(/\s/g, '').length;
  const sentences = splitSentences(text);
  const total = lengthOf(text);
  const spoken = [...text.matchAll(QUOTED)].reduce((sum, [quote]) => sum + lengthOf(quote), 0);
  return {
    sentences: sentences.length,
    sentenceLength: sentences.length ? Math.round(total / sentences.length) : 0,
    dialogueShare: total ? spoken / total : 0,
  };
}
