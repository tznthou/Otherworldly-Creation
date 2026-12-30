import { Node, type Descendant } from 'slate';
import { createLogger } from './logger';

const log = createLogger('nlpUtils');

export interface DialogueExtraction {
  speakerId?: string;
  speakerName?: string;
  dialogue: string;
  position: number;
  context: string;
  confidence: number; // 0-1，識別準確度
  markers: {
    openQuote: string;
    closeQuote: string;
    attribution?: string; // 如："他說"、"她回答"
  };
}

export interface ChapterDialogueAnalysis {
  chapterId: string;
  characterDialogues: Map<string, DialogueExtraction[]>;
  totalDialogues: number;
  unassignedDialogues: DialogueExtraction[];
  confidence: number;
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
  attribution?: string;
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
    if (character) return { character, name: character.name, attribution };
  }
  const subject = (upToVerb.at(-1) ?? '').split(SPEAKING)[0].trim();
  const isName = subject.length > 0 && subject.length <= 10 && !PRONOUN.test(subject);
  return { name: isName ? subject : undefined, attribution };
};

const identifySpeaker = (before: string, after: string, characters: KnownCharacter[]): Speaker => {
  const introduces = /[：:]\s*$/.test(before) || new RegExp(`(?:${SPEAKING.source})[，,]?\\s*$`).test(before);
  if (introduces) return speakerIn(before, characters);

  // 「走吧。」林美回答：「等等。」這種寫法，後面那句是在引出下一句話
  const introducesNext = /[：:]\s*$/.test(after) && REPLYING.test(after);
  return SPEAKING.test(after) && !introducesNext ? speakerIn(after, characters) : {};
};

const confidenceOf = (dialogue: string, speaker: Speaker): number => {
  const named = speaker.name ? 0.3 : speaker.attribution ? 0.1 : 0;
  const length = dialogue.length >= 2 && dialogue.length <= 200 ? 0.2 : 0.1;
  return 0.5 + named + length;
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
      position: start,
      context: text.slice(Math.max(0, start - 50), end + 50),
      confidence: confidenceOf(dialogue, speaker),
      markers: { openQuote: quote[0][0], closeQuote: quote[0].slice(-1), attribution: speaker.attribution },
    }];
  });
}

/** 把一章的對話分給角色，認不出來的另外列出 */
export function analyzeChapterDialogues(
  chapterContent: Descendant[],
  chapterId: string,
  knownCharacters: KnownCharacter[],
): ChapterDialogueAnalysis {
  const dialogues = extractDialogues(slateToPlainText(chapterContent), knownCharacters);
  const characterDialogues = new Map<string, DialogueExtraction[]>();
  const unassignedDialogues: DialogueExtraction[] = [];
  for (const dialogue of dialogues) {
    if (dialogue.speakerId) {
      characterDialogues.set(dialogue.speakerId, [...(characterDialogues.get(dialogue.speakerId) ?? []), dialogue]);
    } else {
      unassignedDialogues.push(dialogue);
    }
  }
  return {
    chapterId,
    characterDialogues,
    totalDialogues: dialogues.length,
    unassignedDialogues,
    confidence: dialogues.reduce((sum, { confidence }) => sum + confidence, 0) / (dialogues.length || 1),
  };
}

// =================== 劇情分析引擎 ===================

/**
 * 衝突點檢測結果
 */
export interface ConflictPoint {
  position: number;        // 在文本中的位置
  intensity: number;       // 衝突強度 (1-10)
  type: 'internal' | 'external' | 'interpersonal' | 'societal'; // 衝突類型
  description: string;     // 衝突描述
  context: string;        // 上下文
  keywords: string[];     // 觸發關鍵詞
}

/**
 * 節奏分析結果
 */
export interface PaceAnalysis {
  overallPace: 'slow' | 'moderate' | 'fast';
  paceScore: number;      // 節奏評分 (1-10)
  segments: PaceSegment[];
  recommendations: string[];
}

export interface PaceSegment {
  startPosition: number;
  endPosition: number;
  pace: 'slow' | 'moderate' | 'fast';
  eventDensity: number;   // 事件密度
  dialogueRatio: number;  // 對話比例
  actionRatio: number;    // 動作描述比例
}

/**
 * 伏筆追蹤結果
 */
export interface ForeshadowingAnalysis {
  setups: ForeshadowingSetup[];
  payoffs: ForeshadowingPayoff[];
  orphanedSetups: ForeshadowingSetup[]; // 未回收的伏筆
  connections: ForeshadowingConnection[];
}

export interface ForeshadowingSetup {
  position: number;
  text: string;
  keywords: string[];
  intensity: number;      // 伏筆強度
  type: 'character' | 'plot' | 'theme' | 'object';
}

export interface ForeshadowingPayoff {
  position: number;
  type: ForeshadowingSetup['type'];
  text: string;
  keywords: string[];
  impact: number;         // 回收影響力
}

export interface ForeshadowingConnection {
  setupId: number;
  payoffId: number;
  distance: number;       // 伏筆到回收的距離
  strength: number;       // 關聯強度
}

/**
 * 劇情整體分析結果
 */
export interface PlotAnalysis {
  conflicts: ConflictPoint[];
  pace: PaceAnalysis;
  foreshadowing: ForeshadowingAnalysis;
  overallScore: number;   // 整體劇情評分
  recommendations: string[];
}

/**
 * 檢測文本中的衝突點
 */
export function detectConflictPoints(text: string): ConflictPoint[] {
  const conflicts: ConflictPoint[] = [];
  
  // 衝突關鍵詞模式
  const conflictPatterns = {
    internal: {
      keywords: ['掙扎', '猶豫', '矛盾', '困惑', '迷茫', '痛苦', '煎熬', '糾結', '抉擇', '衝突'],
      intensity: 6
    },
    external: {
      keywords: ['戰鬥', '攻擊', '威脅', '危險', '敵人', '對抗', '競爭', '挑戰', '阻礙', '障礙'],
      intensity: 8
    },
    interpersonal: {
      keywords: ['爭吵', '分歧', '誤解', '背叛', '欺騙', '嫉妒', '憤怒', '失望', '傷害', '報復'],
      intensity: 7
    },
    societal: {
      keywords: ['革命', '抗議', '壓迫', '不公', '制度', '權力', '階級', '歧視', '偏見', '體制'],
      intensity: 9
    }
  };
  
  splitSentences(text).forEach(({ text: sentence, position }) => {
    Object.entries(conflictPatterns).forEach(([type, pattern]) => {
      const matchedKeywords = pattern.keywords.filter(keyword => 
        sentence.includes(keyword)
      );
      
      if (matchedKeywords.length > 0) {
        conflicts.push({
          position,
          intensity: Math.min(10, pattern.intensity + matchedKeywords.length),
          type: type as ConflictPoint['type'],
          description: `檢測到${type === 'internal' ? '內心' : type === 'external' ? '外部' : type === 'interpersonal' ? '人際' : '社會'}衝突`,
          context: sentence,
          keywords: matchedKeywords
        });
      }
    });
  });
  
  return conflicts.sort((a, b) => b.intensity - a.intensity);
}

/**
 * 分析文本節奏
 */
export function analyzePace(text: string): PaceAnalysis {
  const sentences = splitSentences(text);
  const sentenceCount = sentences.length || 1;
  const totalLength = text.length;
  
  // 計算整體統計
  const avgSentenceLength = sentences.reduce((sum, sentence) => sum + sentence.text.trim().length, 0) / sentenceCount;
  const dialogueCount = (text.match(/「[^」]*」|"[^"]*"/g) || []).length;
  const dialogueRatio = dialogueCount / sentenceCount;
  
  // 動作動詞檢測
  const actionVerbs = ['跑', '衝', '撞', '躍', '跳', '飛', '擊', '打', '踢', '推', '拉', '抓', '投'];
  const actionCount = actionVerbs.reduce((count, verb) => 
    count + (text.match(new RegExp(verb, 'g')) || []).length, 0);
  const actionRatio = actionCount / sentenceCount;
  
  // 計算節奏評分
  let paceScore = 5; // 基準分
  
  // 短句增加節奏感
  if (avgSentenceLength < 15) paceScore += 2;
  else if (avgSentenceLength > 30) paceScore -= 2;
  
  // 對話增加節奏感
  paceScore += dialogueRatio * 3;
  
  // 動作描述增加節奏感
  paceScore += actionRatio * 4;
  
  paceScore = Math.max(1, Math.min(10, paceScore));
  
  // 確定整體節奏
  const overallPace: PaceAnalysis['overallPace'] = 
    paceScore > 7 ? 'fast' : paceScore > 4 ? 'moderate' : 'slow';
  
  // 分段分析（簡化版）
  const segmentSize = Math.max(100, Math.floor(totalLength / 5)); // 分成5段
  const segments: PaceSegment[] = [];
  
  for (let i = 0; i < totalLength; i += segmentSize) {
    const segment = text.slice(i, Math.min(i + segmentSize, totalLength));
    const segmentDialogueRatio = (segment.match(/「[^」]*」|"[^"]*"/g) || []).length / 
                                  (segment.match(/[。！？]/g) || []).length || 0;
    const segmentActionRatio = actionVerbs.reduce((count, verb) => 
      count + (segment.match(new RegExp(verb, 'g')) || []).length, 0) / 
      (segment.match(/[。！？]/g) || []).length || 0;
    
    const eventDensity = (segmentDialogueRatio + segmentActionRatio) * 10;
    const segmentPace: PaceSegment['pace'] = 
      eventDensity > 7 ? 'fast' : eventDensity > 3 ? 'moderate' : 'slow';
    
    segments.push({
      startPosition: i,
      endPosition: Math.min(i + segmentSize, totalLength),
      pace: segmentPace,
      eventDensity,
      dialogueRatio: segmentDialogueRatio,
      actionRatio: segmentActionRatio
    });
  }
  
  // 生成建議
  const recommendations: string[] = [];
  if (paceScore < 4) {
    recommendations.push('考慮增加對話或動作場景來提升節奏');
    recommendations.push('縮短句子長度可以增加緊張感');
  }
  if (paceScore > 8) {
    recommendations.push('可以添加一些描述性段落來讓讀者喘息');
    recommendations.push('適當的停頓能增強戲劇效果');
  }
  
  return {
    overallPace,
    paceScore: Math.round(paceScore * 10) / 10,
    segments,
    recommendations
  };
}

/**
 * 追蹤伏筆設置和回收
 */
export function trackForeshadowing(text: string): ForeshadowingAnalysis {
  // 伏筆關鍵詞和模式
  const foreshadowingPatterns = {
    character: {
      setup: ['神秘', '隱藏', '秘密', '過去', '身份', '來歷不明'],
      payoff: ['原來', '真相', '揭露', '發現', '事實上', '實際上']
    },
    plot: {
      setup: ['預言', '預兆', '暗示', '線索', '徵象', '前兆'],
      payoff: ['應驗', '實現', '成真', '證實', '果然', '如所料']
    },
    theme: {
      setup: ['象徵', '寓意', '隱喻', '暗喻', '比喻'],
      payoff: ['體現', '表達', '揭示', '展現', '闡述']
    },
    object: {
      setup: ['重要', '特殊', '古老', '神奇', '珍貴'],
      payoff: ['發揮', '使用', '關鍵', '救命', '決定性']
    }
  };
  
  const setups: ForeshadowingSetup[] = [];
  const payoffs: ForeshadowingPayoff[] = [];
  
  splitSentences(text).forEach(({ text: sentence, position }) => {
    Object.entries(foreshadowingPatterns).forEach(([type, patterns]) => {
      // 檢測伏筆設置
      const setupKeywords = patterns.setup.filter(keyword => 
        sentence.includes(keyword)
      );
      if (setupKeywords.length > 0) {
        setups.push({
          position,
          text: sentence,
          keywords: setupKeywords,
          intensity: Math.min(10, setupKeywords.length * 3),
          type: type as ForeshadowingSetup['type']
        });
      }
      
      // 檢測伏筆回收
      const payoffKeywords = patterns.payoff.filter(keyword => 
        sentence.includes(keyword)
      );
      if (payoffKeywords.length > 0) {
        payoffs.push({
          position,
          type: type as ForeshadowingSetup['type'],
          text: sentence,
          keywords: payoffKeywords,
          impact: Math.min(10, payoffKeywords.length * 4)
        });
      }
    });
  });
  
  // 建立連接關係
  const connections: ForeshadowingConnection[] = [];
  // 同一類的伏筆，由後面最近的一次回收來對應
  setups.forEach((setup, setupId) => {
    const payoffId = payoffs.findIndex(payoff => payoff.type === setup.type && payoff.position > setup.position);
    if (payoffId >= 0) {
      connections.push({
        setupId,
        payoffId,
        distance: payoffs[payoffId].position - setup.position,
        strength: Math.min(10, (setup.keywords.length + payoffs[payoffId].keywords.length) * 2)
      });
    }
  });
  
  // 找出孤立的伏筆
  const connectedSetupIds = new Set(connections.map(c => c.setupId));
  const orphanedSetups = setups.filter((_, index) => !connectedSetupIds.has(index));
  
  return {
    setups,
    payoffs,
    orphanedSetups,
    connections
  };
}

/**
 * 執行完整的劇情分析
 */
export function analyzePlot(text: string): PlotAnalysis {
  log.debug('🎭 開始劇情分析...');
  
  const conflicts = detectConflictPoints(text);
  const pace = analyzePace(text);
  const foreshadowing = trackForeshadowing(text);
  
  // 計算整體評分
  let overallScore = 5; // 基準分
  
  // 衝突點貢獻
  const avgConflictIntensity = conflicts.length > 0 ? 
    conflicts.reduce((sum, c) => sum + c.intensity, 0) / conflicts.length : 0;
  overallScore += avgConflictIntensity * 0.3;
  
  // 節奏貢獻
  overallScore += pace.paceScore * 0.4;
  
  // 伏筆完整性貢獻
  const foreshadowingCompleteness = foreshadowing.connections.length > 0 ? 
    (foreshadowing.connections.length / foreshadowing.setups.length) * 10 : 0;
  overallScore += foreshadowingCompleteness * 0.3;
  
  overallScore = Math.max(1, Math.min(10, overallScore));
  
  // 生成建議
  const recommendations: string[] = [...pace.recommendations];
  
  if (conflicts.length === 0) {
    recommendations.push('考慮添加更多衝突來增強戲劇張力');
  }
  
  if (foreshadowing.orphanedSetups.length > 0) {
    recommendations.push(`發現 ${foreshadowing.orphanedSetups.length} 個未回收的伏筆，建議安排回收`);
  }
  
  log.debug('✅ 劇情分析完成', {
    衝突點: conflicts.length,
    節奏評分: pace.paceScore,
    伏筆設置: foreshadowing.setups.length,
    整體評分: overallScore.toFixed(1)
  });
  
  return {
    conflicts,
    pace,
    foreshadowing,
    overallScore: Math.round(overallScore * 10) / 10,
    recommendations
  };
}
