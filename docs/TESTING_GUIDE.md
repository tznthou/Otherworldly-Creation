# 測試指南 - Genesis Chronicle

**建立日期**: 2025-10-11
**最後校正**: 2026-12-31
**策略**: 方案 A - 保守派（漸進式改進），TDD 只往前套用

---

## 📋 測試策略總覽

### 核心原則
1. **測試失敗就不發布** - PR 的 CI、`npm run pre-release`、發版的 workflow 都會擋下來
2. **新功能優先** - 為新功能寫測試，舊程式碼可選
3. **簡單優先** - 優先寫單元測試，避免複雜的集成測試
4. **務實主義** - 不追求 100% 覆蓋率，只測關鍵路徑
5. **綠燈必須代表產品行為** - 測自己寫的 mock 比沒有測試更糟，
   它讓「有測試」變成假象。見下方〈2026-08-05 的清除〉

### 當前狀態
- **靜態檢查**: TypeScript / ESLint / Rust 都在 CI 裡跑，型別檢查包含 `src/__tests__`
- **前端測試**: 分三組。`unit` 在 `src/renderer` 裡、`integration` 在 `src/__tests__/integration`、`scripts` 測發布腳本
- **後端測試**: 寫在各個 `.rs` 檔裡；`src-tauri/src/end_to_end_tests.rs` 用真的資料庫把主要流程從頭走到尾
- **目前有幾個**: 看 `main` 最新一次 CI，數字不寫在這裡

---

## 🚀 快速開始

### 運行測試
```bash
# 運行所有測試
npm test

# 運行特定測試
npm test -- path/to/test.test.ts

# 運行測試並生成覆蓋率報告
npm test -- --coverage

# Watch 模式（開發時使用）
npm test -- --watch
```

### Pre-release 檢查
```bash
# 完整檢查，前端或 Rust 測試有一個沒過就不能發布
npm run pre-release

# 發布準備（統計 + README + 檢查）
npm run release-ready
```

---

## 📝 為新功能寫測試

### 測試模板：簡單單元測試

創建文件：`src/renderer/src/utils/__tests__/myNewFeature.test.ts`

放在 `src/renderer` 和 `src/__tests__/integration` 以外的測試不會被執行。

```typescript
/**
 * 測試：[功能名稱]
 *
 * 這是一個簡單的單元測試範例
 * 不依賴 Tauri APIs，不依賴瀏覽器 APIs
 */

import { myNewFunction } from '../myNewFeature';

describe('myNewFunction', () => {
  it('應該正確處理正常輸入', () => {
    const result = myNewFunction('test');
    expect(result).toBe('expected output');
  });

  it('應該處理邊界條件', () => {
    expect(myNewFunction('')).toBe('');
    expect(myNewFunction(null)).toBe(null);
  });

  it('應該處理錯誤情況', () => {
    expect(() => myNewFunction(undefined)).toThrow();
  });
});
```

### 測試模板：React 組件測試

創建文件：`src/renderer/src/components/__tests__/MyComponent.test.tsx`

會讀寫資料的畫面不要用這個，改用下面〈要餵資料給元件〉的寫法，放在 `src/__tests__/integration/workflows/`。

```typescript
/**
 * 測試：MyComponent
 *
 * 簡單的 React 組件測試
 * 使用 @testing-library/react
 */

import { render, screen } from '@testing-library/react';
import { MyComponent } from '../MyComponent';

describe('MyComponent', () => {
  it('應該渲染基本內容', () => {
    render(<MyComponent title="Test" />);
    expect(screen.getByText('Test')).toBeInTheDocument();
  });

  it('應該處理用戶互動', () => {
    const handleClick = jest.fn();
    render(<MyComponent onClick={handleClick} />);

    screen.getByRole('button').click();
    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});
```

---

## ⚠️ 避免的陷阱

### ❌ 不要把整個模組換成 mock 再測那個 mock

這是最危險的一種，因為它永遠是綠燈：

```typescript
// ❌ 這個測試什麼都沒驗證 —— 它驗證的是 jest.fn 有沒有記住自己的參數
jest.mock('../../renderer/src/api', () => ({
  api: { context: { buildSeparatedContext: jest.fn() } },
}));

it('should build context', async () => {
  (api.context.buildSeparatedContext as jest.Mock).mockResolvedValue(['a', 'b']);
  const result = await api.context.buildSeparatedContext(id, chapterId, pos);
  expect(result).toEqual(['a', 'b']);   // 當然相等，是同一個值繞了一圈
});
```

2026-08-05 刪掉的 `context-engineering.test.ts` 就是這樣，
而且它「測試」的三個 API 在前端根本不存在（後端有、前端沒接），
假綠燈整整掩蓋了這個缺口。

同理，也不要在測試裡 inline 寫一個 `<div onKeyDown={...}>` 再驗證自己的 handler 被呼叫，
那測的是 React 而不是產品。

### ✅ 要餵資料給元件，走 Tauri 命令通道

元件的資料一律經過 api 層 → `safeInvoke` → `invoke`，
所以唯一有效的入口是 `mockTauriCommand()`：

```typescript
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand, createMockTauriProject } from '../setup';

it('有專案時列出專案名稱', async () => {
  mockTauriCommand('get_all_projects', () => [
    createMockTauriProject({ id: '1', name: '專案一' }),
  ]);

  renderWithProviders(<Dashboard />);

  await waitFor(() => {
    expect(screen.getByText('專案一')).toBeInTheDocument();
  });
});
```

覆寫會在 `afterEach` 自動還原。完整範例見
`src/__tests__/integration/workflows/dashboard.test.tsx`。

### ❌ 不要寫依賴瀏覽器 API 的測試（現階段）
```typescript
// ❌ 避免這樣寫（需要 mock AudioContext 等）
test('播放聲音', () => {
  const sound = new SoundManager();
  sound.play('click');
});
```

### ✅ 應該寫的測試
```typescript
// ✅ 純邏輯測試（推薦）
import { calculateDiscount } from '../utils';

test('計算折扣', () => {
  expect(calculateDiscount(100, 10)).toBe(90);
  expect(calculateDiscount(100, 0)).toBe(100);
});
```

---

## 🔧 已知問題與解決方案

### 問題 1：import.meta.env 解析錯誤
**狀態**: ✅ 已修復
**方案**: 修改 `logService.ts` 使用 `process.env` 替代

### 問題 2：Tauri plugin-store 無法載入（`Class extends value undefined`）
**狀態**: ✅ 已修復（2026-08-05）
**根因**: 舊 setup 用 `jest.mock('@tauri-apps/api/core', () => ({ invoke }))`
把整個模組換成物件字面值，連帶弄丟 `Resource`，而 `class Store extends core.Resource` 靠它。
**方案**: 用 `jest.requireActual` 展開再覆寫特定 export，不要整個換掉。

### 問題 3：AudioContext 不存在
**狀態**: ✅ 已修復（2026-08-05）
**方案**: polyfill 移到環境層 `src/__tests__/setup-env.ts`

### 問題 4：`src/__tests__` 不在 tsconfig 的 include 內
**狀態**: ✅ 已修復，測試碼也會做型別檢查

---

## 🗑️ 2026-08-05 的清除

jest 基礎設施修好後（`12a5823`），六個 suite 從「載入失敗」變成「真的執行」，
浮出 53 個失敗。逐個追下去發現它們不是選擇器過時，而是**對著想像中的 API 寫的**：

| 測試假設 | 真實架構 |
|---|---|
| `mockElectronAPI.projects.getAll` 餵資料 | 元件走 Tauri `invoke`，這份替身對畫面沒有作用 |
| `<CreateProjectModal isOpen onClose>` | 元件不吃 props，關閉走 `dispatch(closeModal())` |
| `getByTestId('modal-backdrop')` | 全 repo 不存在 |
| `ProjectGrid` 的「搜索專案...」 | `ProjectGrid` 是死碼，沒有任何元件 import |

**量化實證**：把資料流 mock 改對（讓 `get_all_projects` 真的回傳專案）之後，
53 個失敗**一個都沒有變綠**。修復成本等同重寫，卻要揹著錯誤前提。

這批測試建於 2025-08-24，因為 jest 一直是壞的，**從未通過過，也從未接住任何 regression**。
依「TDD 只往前套用」原則刪除：

- `workflows/projectManagement.test.tsx`（9）
- `workflows/characterManagement.test.tsx`（11）
- `workflows/editorWorkflow.test.tsx`（11）
- `e2e/completeWorkflow.test.tsx`（7）
- `components/componentInteractions.test.tsx`（17，其中 2 個「通過」的是渲染自己 inline 寫的 div 再驗證自己的 handler）
- `context-engineering.test.ts`（7，**全部是綠的**，但 `jest.mock` 掉整個 api 再測那份 mock）
- 連帶死碼：`components/TestApp.tsx`、`utils/testUtils.tsx`、setup 裡 90 行的 `mockElectronAPI`

清除後：**11 passed / 1 skipped**，每一個都真的碰到產品程式碼。
在此之前檯面上的「20 passing」，扣掉重複註冊的佔位測試、測自己 handler 的兩個、
以及整組測 mock 的七個，真正有效的只有 `CharacterModal` 的 8 個。

### 還沒有畫面測試的地方

2026-12-31 用 `npm test -- --coverage` 量的。當時刪掉的那些流程大多已經補上，剩這幾塊：

- **角色關係**：編輯視窗（`Characters/RelationshipEditor.tsx`）與關係圖（`RelationshipVisualization.tsx`）。存取本身有後端測試
- **AI 生成歷史**：採用、刪除、清理舊紀錄（`AI/AIHistoryPanel.tsx`）
- **進度面板**：`Progress/ProgressIndicator.tsx`
- **音效與粒子特效**：`SoundManager.ts`、`UI/ParticleEffect.tsx`

補的時候一個一個來，先確認畫面真的長那樣，別憑想像寫。

### 順帶挖出的產品缺口：Context Engineering 前端沒接

刪掉的那個假測試「測」的三個命令，後端做了、前端從來沒接，綠燈讓缺口一直沒被看見。
2026-12-30 連同其他沒人呼叫的命令一起移除，續寫走的是 `ai_providers.rs` 的 `build_context`。
現在命令註冊了卻沒有畫面呼叫，契約測試會直接紅。

---

## 📊 測試覆蓋率目標

### 不強制要求
- ❌ 不要求 100% 覆蓋率
- ❌ 不要求所有舊程式碼補測試

### 建議目標（可選）
- ✅ 新功能：50%+ 覆蓋率（關鍵邏輯）
- ✅ 關鍵模組：30%+ 覆蓋率（PathManager, Keyring, AI Providers）
- ✅ 工具函數：70%+ 覆蓋率（純函數，容易測試）

---

## 🎯 階段式改進計劃

### 階段 1：基礎建設（已完成）✅
- [x] 修復 Jest 配置（2026-08-05 才真正修好：`@/` 別名、testMatch、Tauri v2 的 `__TAURI_INTERNALS__`）
- [x] 測試沒過就不能發布（2026-08-08 起）
- [x] 建立測試模板
- [x] 清除殭屍測試，讓綠燈代表產品行為
- [x] `mockTauriCommand()` 命令通道 + `createAppStore()` 共用 store 組裝

### 階段 2：新功能測試（進行中）
- [x] 新功能先寫測試
- [x] CI 跑 `npm test` 與 `cargo test`，含 Windows
- [ ] 改到上方〈還沒有畫面測試的地方〉時順便補

### 階段 3：關鍵路徑（未來）
- [x] 路徑與搬檔測試
- [x] 金鑰保管與對外連線測試
- [x] AI 服務的請求與回應

---

## 💡 最佳實踐

### 1. 測試命名
```typescript
// ✅ 好的命名（描述行為）
it('should return empty array when no projects exist', () => {});

// ❌ 不好的命名（描述實現）
it('calls getProjects', () => {});
```

### 2. 測試隔離
```typescript
// ✅ 每個測試獨立
beforeEach(() => {
  // 重置狀態
});

// ❌ 測試間有依賴
let sharedState;
test('test 1', () => { sharedState = 1; });
test('test 2', () => { expect(sharedState).toBe(1); }); // 危險！
```

### 3. 測試覆蓋
```typescript
// ✅ 測試關鍵路徑 + 邊界條件
test('normal case', () => {});
test('empty input', () => {});
test('null input', () => {});
test('error case', () => {});

// ❌ 只測試 happy path
test('works', () => {});
```

### 4. 不打斷正在用電腦的人

自動跑的測試不能在使用者的畫面上跳出要他處理的視窗。2026-12-30 變異測試跳了兩次鑰匙圈授權視窗，而且關不掉。

1. **讓視窗不會出現。** 設了 `GENESIS_DATA_DIR` 的隔離模式會關掉鑰匙圈的授權視窗，需要授權時直接回錯誤。背景的 Chrome 一律帶 `--use-mock-keychain`；還沒有這個參數的版本，不要在測試裡真的匯出 PDF
2. **還是出現時，那一項立刻停，不重試。** 先停止開新的一輪，等視窗關閉才關掉叫出它的程式。順序反過來，視窗會留在畫面上，按「拒絕」也關不掉
3. **標成「沒驗證」，繼續做別的，最後一起回報。** 不替使用者按「允許」或「重設」：前者是替他授權，後者會動到他真正的鑰匙圈

---

## 📚 參考資源

### 內部文檔
- [critical-development-rules](serena://memory/critical-development-rules) - 開發規範
- [system-architecture-details](serena://memory/system-architecture-details) - 系統架構

### 外部資源
- [Jest 官方文檔](https://jestjs.io/)
- [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/)
- [Testing Best Practices](https://github.com/goldbergyoni/javascript-testing-best-practices)

---

## 🆘 遇到問題？

### 測試失敗
- 先看是哪一個、錯在哪一行，修好才能發布
- 不要跳過或刪掉測試讓它變綠

### 不確定怎麼寫測試
- 從簡單的純函數開始
- 參考現有測試（CharacterModal.test.tsx）

### 測試太複雜
- 考慮簡化功能設計
- 記住：**測試是工具，不是目的**

---

**最後更新**: 2026-12-31
**維護者**: Genesis Chronicle Team
**問題回報**: 透過 GitHub Issues
