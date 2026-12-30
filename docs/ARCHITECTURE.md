# 系統架構

創世紀元的完整架構說明。README 只放高層次的資料流示意，細節在這裡。

> 統計資料來源：`.stats/latest.json`（2025-10-11 產出），共 112,756 行、465 個檔案。跑 `npm run stats` 可更新。

## 整體資料流

```
React 前端                Tauri IPC              Rust 後端
────────────             ──────────             ──────────
components/       ──┐
pages/              │
hooks/              ├──▶  api/tauri.ts  ──▶  commands/*.rs
store/ (Redux)      │      (唯一入口)          │
services/         ──┘                          ├──▶ services/     業務邏輯
                                               │     ├── ai_providers/
                                               │     ├── illustration/
                                               │     ├── story_prompt
                                               │     ├── http
                                               │     └── key_store
                                               │
                                               └──▶ database/     SQLite v22
                                                     ├── models
                                                     ├── migrations
                                                     └── connection
```

**硬規則**：前端一律 `import { api } from './api'`，不直接呼叫 `invoke()`。這條規則存在的理由是型別安全——`api` 層統一包上 `APIResponse<T>`，繞過它就繞過了錯誤處理。

## Rust 後端（`src-tauri/src/`）

### 命令層 `commands/`

每個模組對應一組 Tauri command。註冊了就要有畫面在用，`scripts/__tests__/tauri-contract.test.js` 會擋下沒人呼叫的命令：

| 模組 | 職責 |
|------|------|
| `ai.rs` | 本機 Ollama 的狀態與模型 |
| `ai_providers.rs` | 多供應商管理、AI 續寫、一般提問 |
| `ai_history.rs` | AI 生成歷史記錄 |
| `illustration/` | 插畫生成（獨立子目錄） |
| `pollinations_auth.rs` | Pollinations 服務認證 |
| `character.rs` | 角色 CRUD 與分析 |
| `chapter.rs` | 章節管理 |
| `project.rs` | 專案管理 |
| `epub.rs` | EPUB 3.0 導出 |
| `pdf_chrome.rs` | PDF 導出（Chrome Headless） |
| `database.rs` | 資料庫維護操作 |
| `settings.rs` | 設定讀寫 |
| `system.rs` | 系統層功能 |

### 服務層 `services/`

| 模組 | 內容 |
|------|------|
| `ai_providers/` | `trait.rs` 定義供應商抽象，`ollama.rs` / `openai.rs` / `gemini.rs` / `claude.rs` / `openrouter.rs` 各自實作，`request.rs` 統一送出與錯誤說明，`story_text.rs` 從回覆取出正文，`security.rs` 檢查生成參數的範圍 |
| `illustration/` | Pollinations 與 Gemini／OpenRouter 的圖像 API |
| `story_prompt.rs` | 組出續寫的提示詞：角色、前面章節、筆記，加上畫面送來的游標前後文字 |
| `key_store.rs` | 金鑰放進系統鑰匙圈，搬走舊的明文，備份副本去金鑰 |
| `http.rs` | 對外連線的共同規則：逾時、大小上限、轉址與服務位址檢查 |

### AI 供應商抽象

所有供應商實作同一個 trait（`services/ai_providers/trait.rs`），新增供應商只要實作該 trait 並註冊，不需要動呼叫端。

| 供應商 | 定位 | 建議模型 |
|--------|------|---------|
| Ollama | 本地執行、隱私優先 | llama3.2、qwen2.5 |
| OpenAI | 通用品質基準 | gpt-4o、gpt-4o-mini |
| Google Gemini | 多模態、長上下文 | gemini-2.5-flash、gemini-2.5-pro |
| Anthropic Claude | 角色心理與邏輯 | claude-3.5-sonnet、claude-3.5-haiku |
| OpenRouter | 統一接口 | 100+ 模型 |

### 資料層 `database/`

SQLite，目前 schema 版本 **v22**（`migrations.rs` 的 `MIGRATIONS` 表）。開發與正式環境使用不同檔案：

- 開發：`src-tauri/genesis-chronicle-dev.db`
- 正式：`~/Library/Application Support/genesis-chronicle/genesis-chronicle.db`

升級時所有 migration 在同一個交易裡執行，失敗就整個退回，並在升級前於備份目錄留一份 `before-upgrade-*.db`。

這兩者在 v1.0.2 之前是共用同一個檔案，導致開發時的測試資料污染正式資料庫。

**查詢規則**：明確列出欄位，不用 `SELECT *`。schema 會隨 migration 變動，`SELECT *` 在升版後會靜默拿到非預期的欄位順序。

## React 前端（`src/renderer/src/`）

| 層 | 檔案數 | 說明 |
|----|--------|------|
| `components/` | 114 | UI 元件，依功能分 18 個子目錄 |
| `pages/` | 22 | 8 個頂層頁面 |
| `hooks/` | 19 | 自訂 hooks，含 `illustration/`、`gallery/`、`visual-creation/` 三組 |
| `services/` | 23 | 前端業務邏輯，含 `ai-generation/` 子系統 |
| `store/` | 16 | Redux Toolkit |
| `utils/` | 10 | 工具函式 |
| `types/` | 10 | 型別定義 |
| `api/` | 6 | Tauri IPC 封裝層 |

### 頁面

`Dashboard`、`ProjectEditor`、`CharacterManager`、`ChapterStatus`、`IllustrationManager`、`Statistics`、`Settings`、`DatabaseMaintenance`

### 狀態管理

Redux Toolkit，`store.ts` 註冊 15 個 reducer：

```
projects  chapters  characters  templates
ai        aiHistory  ui         editor
editorStats  error   progress   notification
settings  visualCreation  ebookPreparation
```

**規則**：共用狀態一律走 Redux，不要用 local state。彈窗透過 `dispatch(openModal('name'))` 集中管理（`uiSlice.ts`），不要各自維護 `isOpen` 布林值。

middleware 有客製化的 `serializableCheck`，允許 Date 物件通過——這是為了 `progress` 與 `error` 兩個 slice 的時間戳。

### 編輯器

Slate.js，2 秒自動存檔。切換章節時必須用 `key={editor-${id}}` 強制 remount，否則 Slate 內部狀態會殘留上一章的內容。

## 導出系統

### EPUB 3.0

`commands/epub.rs`。Slate.js JSON → XHTML 轉換，嵌入中文字型，含封面生成與導出歷史。

### PDF（Chrome Headless）

`commands/pdf_chrome.rs`。這套方案是第四次嘗試的結果——前三套（printpdf、lopdf V1、lopdf V2）都卡在中文字型渲染。改用 Chrome Headless 後直接沿用瀏覽器的排版引擎，中文問題消失，同時省下 7.1MB 的內嵌字型檔。

流程：Slate.js JSON → HTML 模板 → Chrome Headless → PDF。跨平台自動偵測 Chrome 路徑，找不到時降級回 lopdf。

## 路徑管理

資料庫、圖片與垃圾桶以前各有一套「現在是不是開發環境」的判斷，條件互相矛盾，同一次執行可能資料庫走正式、圖片走開發。現在分成兩層：

- `utils/app_paths.rs`：資料放在哪裡，只看執行檔在不在原始碼樹裡。開發版可用 `GENESIS_DATA_DIR` 指到別的目錄。
- `utils/path_utils.rs`：把資料庫存的檔名變成安全的路徑。只取檔名，擋掉跳出目錄與符號連結，搬檔不覆蓋既有檔案。

**規則**：資料庫只存檔名，不要自己組路徑字串，也不要用工作目錄。安全相關的規則在 [SECURITY.md](SECURITY.md)。

Windows 上曾因為兩個路徑函式無條件附加 `.jpg` 而產生 `uuid.jpg.jpg`，花了將近一個月才定位。現在這兩個函式會先檢查副檔名是否已存在。

## 安全性

金鑰只放在作業系統的鑰匙圈，資料庫只留「有設定」的標記，後端也不會把金鑰傳回畫面。鑰匙圈不能用時會明說，不改存明文。

規則在 [SECURITY.md](SECURITY.md)，做法在 [金鑰怎麼保管](KEYRING_IMPLEMENTATION_SUMMARY.md)。

## 相關文件

- [開發工具鏈](TOOLING.md) — 版本管理、統計、發布前檢查
- [測試指南](TESTING_GUIDE.md)
- [ESLint 設定指南](ESLINT_CONFIGURATION_GUIDE.md)
- [技術債稽核報告](TECH_DEBT_AUDIT_2025-10-11.md)
