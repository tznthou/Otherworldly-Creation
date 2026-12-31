export interface HelpTopic {
  id: string;
  title: string;
  /** 依序做的步驟 */
  steps?: string[];
  points?: string[];
  /** 搜尋時也找得到的別名 */
  keywords?: string;
  link?: { label: string; url: string };
}

export interface HelpSection {
  title: string;
  topics: HelpTopic[];
}

/** 每一條都要是程式現在真的會做的事。改功能的時候這裡一起改 */
export const HELP_SECTIONS: HelpSection[] = [
  {
    title: '開始',
    topics: [
      {
        id: 'first-book',
        title: '寫第一本書',
        steps: [
          '在總覽按「創世神模式」，填書名。',
          '選類型：空白、異世界、校園、科幻或奇幻。空白以外的類型會帶入那一類的設定。',
          '打開書，在左邊的章節列表按「＋」新增章節，就可以寫了。',
        ],
        keywords: '新增 建立 專案 類型 模板',
      },
      {
        id: 'cost-and-privacy',
        title: '要付費嗎？稿子會不會被上傳？',
        points: [
          '程式免費，寫作、排版、匯出都不用帳號，也不用網路。',
          '稿子存在這台電腦。只有你按下 AI 功能時，才會把需要的內容送給你選的服務。',
          '用 Ollama 時，內容留在這台電腦。用 OpenAI、Google、Claude、OpenRouter 時會送到它們的伺服器，費用和資料政策以各家為準。',
          '程式不收集使用資料。只有按下檢查更新時，才會連到 GitHub。',
        ],
        keywords: '免費 隱私 雲端 費用 安全',
      },
    ],
  },
  {
    title: '寫作',
    topics: [
      {
        id: 'saving',
        title: '稿子什麼時候會存？',
        points: [
          '停筆半秒就存，一直打字時每 2 秒存一次。',
          '換章節和關閉程式之前會先存完。',
          '也可以按 Ctrl+S（Mac 是 Cmd+S）。',
        ],
        keywords: '自動儲存 存檔',
      },
      {
        id: 'chapters',
        title: '整理章節',
        points: [
          '拖著章節可以換順序。「批次」可以依標題、日期排序，或把順序反過來。',
          '章節旁邊的選單可以重新命名、管理和刪除。刪掉的章節救不回來，只能從備份還原。',
          '每一章可以寫筆記。筆記不會出現在書裡，但用 AI 續寫時會交給 AI 參考。',
        ],
        keywords: '排序 刪除 筆記 重新命名',
      },
      {
        id: 'shortcuts',
        title: '快捷鍵和格式',
        points: [
          '粗體 Ctrl+B、斜體 Ctrl+I、底線 Ctrl+U、程式碼 Ctrl+`、儲存 Ctrl+S、復原 Ctrl+Z。Mac 把 Ctrl 換成 Cmd。',
          '標題和引用在工具列。',
          '閱讀模式和專注模式按 Esc 離開。',
          '目前沒有搜尋與取代。',
        ],
        keywords: '粗體 斜體 復原 搜尋 取代 專注 閱讀',
      },
      {
        id: 'appearance',
        title: '調整字體和版面',
        points: ['編輯器工具列的「編輯器設定」可以改字體、大小、行高、字距、對齊和主題。這只影響畫面，不會影響匯出的書。'],
        keywords: '字型 行距 主題 深色',
      },
    ],
  },
  {
    title: '角色',
    topics: [
      {
        id: 'characters',
        title: '建立角色和關係',
        points: [
          '在角色管理按「新增角色」。可以填年齡、性別、外觀、性格和背景，也可以先套用角色原型再改。',
          '關係是單向的。「甲暗戀乙」不會自動變成「乙暗戀甲」，兩邊要各自設定。',
          'AI 續寫會參考角色資料和關係。AI 插畫會參考性別、年齡、外觀和性格。',
        ],
        keywords: '人物 原型 關係圖',
      },
      {
        id: 'analysis',
        title: '劇情線索和角色台詞',
        points: [
          '在編輯器上方按「劇情」，會用常見字眼找出可能的衝突、伏筆和揭曉，也列出每一章的平均句長和對話占比。',
          '按「角色」，會把一個角色說過的話排在一起，方便你檢查口氣。',
          '兩個都不連 AI，也不改稿子。它們讀不懂劇情，沒找到不代表沒有。',
        ],
        keywords: '衝突 節奏 伏筆 一致性 分析',
      },
    ],
  },
  {
    title: 'AI',
    topics: [
      {
        id: 'ai-setup',
        title: '接上 AI 服務',
        steps: [
          '在設定按「AI 服務與金鑰」，新增一個服務。',
          'Ollama 要先在這台電腦安裝並下載模型。其他服務要貼上你申請的金鑰。',
          '按搜尋模型，選一個模型，再測試連線。',
        ],
        points: [
          '金鑰存在系統的鑰匙圈，不會寫進備份、匯出檔或日誌。',
          '把服務改到別的網址時，要重新輸入金鑰。',
        ],
        keywords: 'API key 金鑰 OpenAI Gemini Claude OpenRouter Ollama 模型',
      },
      {
        id: 'ai-writing',
        title: '用 AI 續寫',
        steps: [
          '把游標放在要接著寫的地方，按工具列的「AI 續寫」。',
          '選服務和模型，按生成。',
          '看過之後，按下插入才會放進稿子。不要的就丟掉。',
        ],
        points: [
          '會送給 AI 的有：書名、簡介、類型、角色和關係、這一章的筆記、游標前後的文字，還有前一章的結尾。',
          '想讓它記得更早的劇情，到設定打開「帶入前面的章節」。這樣比較慢，也比較花額度。',
        ],
        keywords: '生成 上下文 創意 溫度',
      },
      {
        id: 'ai-pictures',
        title: '畫插畫',
        steps: [
          '在總覽按「幻想具現」，選角色和畫面。',
          '寫下想畫的內容，加入清單，再按「開始畫」。',
          '畫好的先存成草稿。採用的圖才會放進電子書。',
        ],
        points: [
          'Pollinations 沒有金鑰也能畫，但要隔一段時間才能畫下一張。Google 和 OpenRouter 用你在 AI 設定存的金鑰，可能會收費。',
          '描述太長或太複雜時，試著按「翻成英文」，或只留下最重要的東西。',
        ],
        keywords: '圖片 產圖 封面 Pollinations 草稿',
      },
      {
        id: 'ai-trouble',
        title: 'AI 沒有反應或失敗',
        points: [
          '先看畫面上的原因。金鑰不對、額度用完、模型下架，服務都會說明。',
          '用 Ollama 時，確認它開著，而且已經下載模型。',
          '在 AI 設定按測試連線，可以分辨是設定問題還是這一次的內容問題。',
        ],
        keywords: '連線 錯誤 逾時 失敗',
      },
    ],
  },
  {
    title: '做成書',
    topics: [
      {
        id: 'epub-or-pdf',
        title: '要選 EPUB 還是 PDF？',
        points: [
          'EPUB（次元物語・零式記錄）的字會跟著螢幕大小排，適合手機和電子書閱讀器。',
          'PDF（絕對文書・完全具現化）每一頁固定不變，適合列印和交稿。電腦要有 Google Chrome 或 Microsoft Edge。',
          'EPUB 可以把思源宋體放進書裡，每台裝置看起來都一樣，檔案會多大約 4 MB。',
        ],
        keywords: '電子書 匯出 列印 字型',
      },
      {
        id: 'book-pictures',
        title: '把插畫放進書裡',
        steps: [
          '匯出 EPUB 時勾選「放入這本作品的插畫」，插畫會集中放在第一章前面。',
          '匯出 PDF 時在「插畫位置」選每章開頭、每章結尾，或全部放在書末。',
        ],
        points: [
          '草稿不會放進書裡，要先採用。',
          '圖庫的「電子書排版」可以整批改圖片名稱，也可以先排出每一章想放的圖，但匯出還不會照這裡放。',
        ],
        keywords: '圖庫 章節 排版 封面',
      },
    ],
  },
  {
    title: '保護作品',
    topics: [
      {
        id: 'backup',
        title: '備份作品',
        points: [
          '在設定的「備份設定」可以打開自動備份，選多久備份一次、保留幾份、存在哪裡。',
          '總覽的「資料管理」可以把全部作品另存成一個檔案，建議放一份在別的硬碟。',
        ],
        keywords: '自動備份 另存 資料管理',
      },
      {
        id: 'restore',
        title: '從備份還原',
        points: [
          '在總覽的「資料管理」選擇備份檔案。還原會用備份取代現在的全部作品，不是只加回少掉的部分。',
          '還原之前會先自動留一份現在的資料，選錯了還可以換回來。',
          '存放作品的檔案壞掉時也能還原。打不開的時候，程式一開啟就會說明原因並帶你選備份，壞掉的那份會留著。',
          '備份裡沒有金鑰。換電腦之後，AI 服務的金鑰要重新輸入。',
        ],
        keywords: '復原 遺失 救回 換電腦',
      },
      {
        id: 'report',
        title: '回報問題',
        points: [
          '在設定的「日誌管理」可以複製最新的日誌。',
          'GitHub 是公開的頁面，貼上之前先看一下有沒有不想公開的內容。',
        ],
        link: { label: '到 GitHub 回報', url: 'https://github.com/tznthou/Otherworldly-Creation/issues/new' },
        keywords: '日誌 錯誤 GitHub 支援',
      },
    ],
  },
];

export function findTopics(query: string): HelpSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return HELP_SECTIONS;
  return HELP_SECTIONS
    .map(section => ({
      ...section,
      topics: section.topics.filter(({ title, steps = [], points = [], keywords = '' }) => {
        const text = [section.title, title, ...steps, ...points, keywords].join('\n').toLowerCase();
        return words.every(word => text.includes(word));
      }),
    }))
    .filter(section => section.topics.length > 0);
}
