# 更新日誌

[English](CHANGELOG.md)

創世紀元的所有版本變更都記在這裡。格式遵循 [Keep a Changelog](https://keepachangelog.com)，版本號遵循 [語意化版本](https://semver.org)。

專案在 2025-07-26 以 Electron 應用起步，三天後開始遷移到 Tauri，07-31 就把 Electron 拔乾淨了。本檔最下方那幾個 `v0.4.x` 條目，屬於那段短命的前身。

版本條目與 git tag 的對應有兩點要說明：1.0.0 與 1.0.1 當時沒有建立 tag，所以沒有發布連結。1.0.5 與 1.0.8 各自在安裝程式與 CI 出狀況的那陣子累積了好幾個中間 tag（`-beta`、`-unified`、`-powershell-fix`、`-debug`），這裡各自併成一條。

## [未發布]

### 新增
- 圖庫垃圾桶。刪掉的圖可以看到、還原，或確認後永久刪除。以前移到垃圾桶之後就沒有任何地方能找回來
- 還原備份前會先確認，並自動另存一份目前的資料，選錯檔案還退得回去
- 資料庫升級前自動留一份副本
- 圖庫的每張圖都能看大圖，用方向鍵換張
- 「帶入前面的章節」設定：續寫時把前面章節一起交給 AI，可以調字數
- AI 生成歷史可以看全文、複製
- Claude 與 Gemini 的模型清單改成向服務查詢，新模型出來不必等更新
- 舊版匯出的 JSON 備份可以加回書庫。一律當成新書加入，不會蓋掉現有的書；中途失敗會整本收回
- 畫好的插畫先存成草稿，看過按「採用」才會放進書裡。關掉視窗也不會弄丟
- 匯出插畫可以選 JPG、PNG 或無損 WebP，存到自己選的資料夾，同名檔案會加編號
- 使用說明可以搜尋；AI 設定列出五個服務能做什麼、去哪裡拿金鑰
- 章節可以用拖曳換順序，拖完或排序完都能復原。編號照位置算，不會跳號或重號
- 作品的檔案損壞或打不開時，會說明原因並讓你直接從備份還原。原本的檔案另外收好，不會刪掉

### 變更
- 插畫改名只改顯示名稱，不再動硬碟檔名，也不會覆蓋當初的提示詞
- 圖庫不再只顯示最近 100 張
- 移除「電子書虛擬檔名」開關。改名現在一律不動原檔，開關沒有作用
- 移除約四萬六千行走不到的程式：插畫版本管理、角色外觀一致性、後端批次佇列，以及 13 個 npm 套件；畫面從來沒呼叫的 43 個後端命令也一併拿掉

- 「智能上下文」的七個選項換成一個開關加字數。原本的選項算出來的結果從來沒有送給 AI
- 編輯器的稿子、章節列表、AI 面板各自捲動，稿子不再只佔半個畫面
- 稿子停筆半秒就存，一直打字時每 2 秒存一次。以前每打一個字就整章寫一次
- 移除編輯器裡的「自動儲存」開關與間隔，以及「儲存管理」視窗。關掉開關稿子照樣會存，那個視窗則永遠是空的
- 開啟更快：啟動到 AI 服務連上從 2.0 秒縮到 0.45 秒，安裝檔裡的畫面資源從 11.5 MB 降到 2.5 MB
- 創作統計只列算得出來的數字：作品、章節、完成度、總字數、最長的一章、最近修改。寫作時間、每日趨勢這些沒有紀錄可以算的圖表拿掉了
- 設定頁拿掉按了沒有作用的項目：隱私、動畫、通知、語言、自動更新開關，以及匯出與匯入設定。檢查更新改成按下才查
- 插畫中心重做：左邊選色彩、畫風和服務，右邊照「誰要入鏡、哪種畫面、想畫什麼、畫出來」四步走。產圖模型向服務查詢，不再是寫死的舊名單
- 「劇情分析」改成「劇情線索」，「角色分析」改成「角色台詞」：直接列出稿子裡找到的句子和出處。以前的分數、比例與建議有些是寫死的，有些是亂算的
- 視窗與按鈕全面換成暖色，金色按鈕上的字改成深色，看得清楚
- 開啟作品、打開分析視窗時不再跳通知。那些通知會蓋住右上角的按鈕
- 資料庫頁直接列出作品數量、佔用空間與檔案位置，按鈕只留「整理資料庫」和「另存備份或還原」。自動修復、WAL 開關、漸進式清理這些按了沒有作用，拿掉了
- 電子書排版拿掉「拖放分類」「開始處理」和沒有依據的「適合度」分數。圖片資訊只列尺寸、方向與檔案大小，像素太少會提醒印出來可能會糊

### 修復
- 看完一本再開另一本時，編輯器裡還是前一本的章節
- 存檔剛好碰上繼續打字，畫面可能退回舊稿；改章節名稱或狀態也可能用舊稿蓋掉新打的字
- 關視窗或按 Cmd+Q 時，最後打的字會先存完。寫不進去會問，不會直接關掉
- 存檔失敗會說原因、留著稿子並繼續重試
- 打開章節沒有修改也會寫入，還跳「儲存成功」
- 總覽只列最近六本，第七本之後的書找不到；現在全部列出，也能用鍵盤開啟
- 程式出錯時，部分錯誤訊息被刻意藏起來
- AI 續寫收到的是夾著存檔格式的破碎文字，標點被刪掉、不分段，也不知道要從哪裡接。現在收到的是游標前後的故事、角色、角色關係和章節筆記
- 續寫的多段內容擠成一段，選取文字時還會蓋掉原文
- 取消續寫沒有真的停；重新生成說「已更新」卻沒有換掉內容；換章節後結果跑到別的章節
- 模型只回思考過程或拒絕回答時，內容被當成故事或只說失敗。現在會說原因
- 較新的 Claude、OpenAI 推理模型一續寫就出錯
- 從小說建立模板時固定使用一個本機模型，全部失敗也顯示「分析完成」
- PDF 的紙張、字級、封面、分頁選項沒有作用；匯出失敗不說原因，還可能蓋掉同名檔案
- 配不到章節的插圖在匯出時悄悄消失，現在放到書末
- 劇情與角色分析把整段中文當成一句，也認不出人名和說話的人
- 部分按鈕的圖示是空白的
- 沒有開 Ollama 時，其他正常的 AI 服務被標成不可用
- 從很舊的版本升級時，章節會被一起刪光
- 資料庫升級到一半失敗，會停在半新半舊的狀態
- 還原備份直接覆蓋使用中的資料庫，選到壞檔也照蓋
- 備份失敗時弄壞原本那份備份
- Gemini 生成的圖刪不掉，畫面卻說成功；一次刪多張只有最後一張真的被刪
- 「批次重命名」按下去沒有反應
- 匯出 PDF 會夾帶其他作品的插畫
- 插畫還原、暫存圖等十多個功能因為前後端參數名稱不同，一按就失敗
- Windows 使用者名稱含有 `dev`，或直接從下載資料夾開啟時，讀到錯誤的資料位置
- 大部分通知從來沒出現過：匯出、備份、刪除、存檔失敗的訊息，都送到一個沒有畫面的地方
- 失敗訊息現在會說原因。以前真正的原因在半路就不見了，只剩「請稍後再試」
- 章節讀取失敗時會明說，不再顯示成一本空的書
- 打開插畫中心會一直吃滿一顆 CPU：每秒重複查詢 API 金鑰近千次
- 圖庫的搜尋框被擠到剩幾個像素，圖片名稱也幾乎看不見
- 圖庫選「按服務」或「按模型」排序沒有作用
- 「創建變體」「切換角色」「管理版本」按了沒有反應，已移除
- 讀不到圖庫或角色時，插畫視窗會說原因，不再看起來像沒有；圖庫可以重試
- 設定、還原預設值、刪除模板等動作會先問再做。以前確認視窗還沒按，事情就已經做完了
- 章節改名恢復可用，直接在列表上改
- AI 設定頁按儲存後沒有真的存下預設服務
- 視窗變窄時，AI 寫作面板會被擠出畫面
- 彈出視窗的背景變成全黑
- 匯出電子書與 PDF 時預選目前的作品
- **Mac 上按「創建完整備份」、匯出設定或匯出專案，會說成功，實際上沒有產生任何檔案。以前這樣做的備份並不存在，請改用「設定 → 備份 → 另存備份或還原」**
- 備份間隔清空或填很大的數字，會變成不停地備份。現在限制在 1 到 168 小時
- 音效開關與編輯器的字體、主題、行高，重開之後會跑回預設值
- 「顯示狀態列」開關沒有作用，狀態列其實從來沒出現過；行數與游標位置也永遠是 1
- 閱讀模式可以打字，打進去的字又不會存。現在只能讀
- 閱讀與專注模式被側邊欄蓋住一塊，全螢幕按鈕在 Mac 上沒有反應，字數把標點也算進去
- 部分設定視窗的左半邊被側邊欄蓋住
- 章節的「⋮」選單掉到卡片外面，打開後又被下一章蓋住
- 側邊欄的作品進度條是寫死的 60%，已移除
- 錯誤畫面的「回報錯誤」只是等一秒就說「已發送」，沒有送出任何東西。現在改成複製內容、自己到 GitHub 貼上；重新啟動畫面前也會先存稿
- 統計讀取失敗時顯示一整頁的 0，現在會說原因並可重試
- **新增角色只存了名字和背景，年齡、性別、外觀、性格、原型都沒有存。以前從角色頁新增的角色，請打開檢查並補填**
- **編輯角色會刪掉別人指向他的關係。以前編輯過的角色，關係可能少了，請檢查一次**
- 刪除角色前會列出一起消失的關係；刪不掉會說原因
- **建立新書時填的魔法系統、轉生設定等欄位沒有存下來。現在會接在專案描述後面，續寫時 AI 也會參考。以前沒存到的補不回來，可以到「編輯專案」自己寫進描述**
- 匯入、複製、停用的模板，重新開啟就不見了
- 建立、修改、刪除專案失敗時不說原因；角色或第一章沒建成也不提
- 在 AI 設定新增或改了服務，續寫和側邊欄還在用舊的；回到總覽又會被切回預設服務
- 讀不到 AI 服務清單時，總覽、續寫面板、AI 設定、翻成英文和匯入模板都說成「還沒有設定」。現在會說原因，在總覽和 AI 設定可以重試
- 生成歷史的「取消選擇」按了沒有作用；翻到空白的那一頁，或換到別的章節之後，記錄看起來像不見了；讀不到時說成沒有記錄
- 在 AI 設定搜尋模型後，編輯另一個服務看到的還是上一個服務的清單
- 作品讀不到時，總覽顯示 0 本，編輯器過三秒自己跳回總覽。現在會說原因並可重試
- 還原備份時，別的創世紀元還開著就會先停下來說明；還原到一半關掉程式，會等它做完
- 還原之後，畫面上打開著的舊稿會再寫回去，蓋掉剛還原的內容
- 自動備份失敗沒有任何提醒；磁碟滿了只說「not an error」
- 批次排序完不能復原，排到一半失敗會停在一半；按標題排序時第 10 章排在第 2 章前面
- 章節管理頁不管按哪一章的「編輯」，打開的都是第一章
- 同一章在不同畫面的字數不一樣，狀態列的字數慢一拍
- 電子書排版裡把圖片拖到章節沒有反應
- 電子書排版裡剛放好的圖，馬上換分頁就不見；圖片名稱中文約 66 個字就被擋，現在可以到 200 字
- 部分標題和數字在深色背景上看不見
- Google 與 OpenRouter 的產圖用的是已經下架的模型，一畫就失敗
- 產圖服務回傳壞掉的檔案或錯誤網頁，也被當成圖片存起來
- 產圖服務已停用時會說「目前停用」，不再叫人重新輸入金鑰
- 還沒有書的時候按「建立新書」沒有反應
- 匯出 PDF 時可能跳出「找不到鑰匙圈來儲存 Chrome」。匯出不需要鑰匙圈，現在不會去碰
- 任何程式佔用 Ollama 的連接埠，都會被當成 Ollama 已連線
- AI 連得很快時，總覽會把已經連上的服務顯示成「未連接」
- AI 還在連線時會說「連線中」。連不上時總覽會說原因，也可以直接再試一次
- 在 AI 設定改好金鑰或換了預設服務，會馬上重新連線，不必重開程式

### 安全
- API 金鑰現在只放在系統鑰匙圈（macOS 鑰匙圈、Windows 認證管理員）。之前是編碼後放在資料庫裡，那不是加密。第一次開啟新版會自動搬過去
- 備份檔不再帶著金鑰，以前刪掉、還殘留在資料庫檔案裡的也不會跟過去。**舊備份檔仍然有，如果曾經把備份給過別人，或放在別人看得到的地方，請更換金鑰並刪掉舊備份**
- 金鑰不會傳回畫面，也不會出現在日誌與錯誤訊息
- 鑰匙圈沒有真的刪掉金鑰時會直接說，那個服務也會留在清單上讓你再刪一次
- 金鑰只會送到存它的時候填的那個位址，換了位址要重新輸入。還原的備份如果把位址換成別的主機，也不會沿用金鑰，會請你先確認位址
- 帶金鑰的連線一定要加密，除非服務在自己的電腦或區域網路
- 每個連線都有逾時與大小上限，不會跟著轉址把金鑰帶到別的網站
- 伺服器回傳看不懂的內容時，錯誤訊息不再引用其中的文字，那裡面可能有金鑰
- 圖片只從自己的圖片資料夾讀取，外部連結只能開啟網頁
- 更新有已知漏洞的套件，之後每週自動檢查

### 已知限制
- macOS 每次更新後第一次讀取金鑰會要求授權，因為安裝檔沒有簽章。按「永遠允許」即可

## [2.0.1] - 2025-11-05

### 新增
- 設定 → 一般裡加了明顯的 API 設定卡片，新手不用再到處翻哪裡貼金鑰
- 空白專案模板：沒有類型、沒有預設世界觀、不強迫填小說長度。有些人就是想要一張白紙
- 日誌清理功能，保留最近兩天、其餘刪除

### 變更
- 專案類型圖示改成跟產品官網一致（Heart、Bolt、實心變體），不再各走各的
- 建立專案時的小說長度改為選填

## [2.0.0] - 2025-10-17

視覺語言從宇宙科幻換成溫暖的人文調性。七個頂層頁面加上 20 多個彈窗全部重做。

### 變更
- **BREAKING：** 設計 token 改建在 Tailwind CSS v4 上。照舊版 v3 token 名稱寫的自訂樣式要跟著改
- 全站換新配色：暖金 `#d4a574`、大地橘 `#c17d5a`、木質棕 `#8b7355`
- 宇宙主題留下的藍色與紫色邊框全部轉成暖金色
- 側邊欄、設定頁、編輯器與所有彈窗，分七個階段逐頁改造

### 移除
- 整套 `cosmic` 配色，連沒有元件在用的殘留變數一起清掉

## [1.3.10] - 2025-10-14

### 修復
- 正式版資料庫初始化崩潰

## [1.3.9] - 2025-10-14

### 變更
- 依實際使用回饋做了一批使用體驗與系統層調整

## [1.3.8] - 2025-10-13

### 新增
- 完整的新手 API 設定指南：該選哪家供應商、金鑰去哪拿、各家怎麼收費

### 移除
- 誤 commit 進 repo 的臨時批次處理腳本

## [1.3.7] - 2025-10-11

技術債清理在這一版收尾。總共 54 個批次，把散落各處的 `console.*` 全部收攏到統一的 logger 服務。

### 新增
- Logger 服務，加上擋住裸 `console.*` 再長回來的 ESLint 規則
- Console 使用分析工具，這次清理就是照它產出的稽核報告在走

### 變更
- 全專案的 `console.*` 改走 logger 服務，橫跨 45 個以上檔案、約 1,000 個呼叫點

### 修復
- 自動化清理腳本捅出來的編譯與啟動問題，包括被改壞的 `import` 語句和重複的 `from` 關鍵字

## [1.3.5] - 2025-10-11

### 新增
- MIT LICENSE 檔案（在此之前專案一直沒有授權檔）

### 變更
- 調整設定預設值，讓全新安裝不用設定就能正常用

## [1.3.4] - 2025-10-10

Windows 的圖片從九月中就壞著。將近一個月的修補全部落空，最後是印出詳細的 Windows log、真的去看那條路徑，才破案。

### 修復
- Windows 圖片路徑重複副檔名。資料庫存的是 `uuid.jpg`，而 `get_temp_image_path()` 與 `get_final_image_path()` 無條件再接一次 `.jpg`，湊出 `uuid.jpg.jpg`。兩個函式現在會先檢查有沒有副檔名。macOS 與 Linux 行為不變——那邊傳進來的本來就不帶副檔名

## [1.3.3] - 2025-10-10

### 新增
- 日誌管理系統
- `Cargo.toml` 裡的版本鎖定註解，警告不要用寬鬆的 Tauri 版本範圍

### 修復
- 無效的 `COMMENT` 欄位導致 `npm install` 失敗
- Tauri `plugin-log` 的 Rust 端與 NPM 端版本對不上；所有 Tauri plugin 版本改為精確鎖定
- Release workflow 現在能處理 GitHub release 已存在的狀況

## [1.3.2] - 2025-10-10

### 新增
- GitHub Actions 建置的手動觸發選項

### 修復
- Windows 圖片顯示，改為一致使用完整路徑

## [1.3.1] - 2025-10-09

### 變更
- 僅版本號更新

## [1.3.0] - 2025-10-09

### 修復
- Pollinations 與 Gemini 的圖片載入。兩邊回傳的路徑格式不同，程式只處理了其中一種

## [1.2.10] - 2025-10-09

### 修復
- Gemini 圖片無法預覽——圖片路徑欄位在各層的命名不一致

## [1.2.9] - 2025-10-09

### 變更
- 專案檔案重組：清空根目錄，建立結構化的 `docs/` 樹

### 修復
- Windows 圖片顯示

## [1.2.8] - 2025-10-08

### 新增
- API 金鑰改存進作業系統原生的 keyring——macOS Keychain、Windows 認證管理員、Linux Secret Service。Rust、TypeScript 與命令層合計約 260 行

### 安全性
- API 金鑰不再明文躺在 `localStorage`。首次使用自動遷移，並同時寫入 keyring 與 localStorage，keyring 掛掉時能優雅降級而不是把使用者鎖在門外

### 修復
- keyring 在 CI 建置失敗，補上平台專屬 features 後解決
- Tauri 的 NPM 套件版本降級以對齊鎖定的 Rust `tauri` 版本。這個版本不匹配在找到原因前，害 CI 連續失敗九次

## [1.2.7] - 2025-09-17

### 修復
- Windows 圖片顯示相容性

## [1.2.6] - 2025-09-17

### 修復
- Windows 環境的圖片顯示

## [1.2.5] - 2025-09-16

### 變更
- 跨平台相容性處理，以及視覺創作流程的改善

## [1.2.3] - 2025-09-15

### 修復
- OpenRouter 偵測不到 Gemini 模型
- 正式版的圖片顯示

### 移除
- `debug` 資料夾及其所有測試元件

## [1.2.1] - 2025-09-13

### 變更
- 文檔全面重構

## [1.2.0] - 2025-09-13

### 新增
- Gemini 圖像生成 API 整合
- PathManager：統一的路徑管理系統，取代散在各處的路徑邏輯

### 變更
- 臨時圖片改用延遲刪除，原本的立即清理會跟還在讀取的請求打架
- TypeScript 錯誤 21 → 0，ESLint 警告 10 → 0

## [1.1.9] - 2025-09-12

一個問題卡了兩週。圖片生成系統的不穩定，用表層修補怎麼弄都弄不好。

### 變更
- 路徑系統重寫，`temp/` 與 `final/` 目錄真正分離。六個冗餘的圖片生成命令收攏進新架構
- 資料庫與檔案系統狀態改為同步，先前兩邊是各說各話
- NotificationSystem 全面整合——以前默默做完的操作，現在會回報進度與結果

### 修復
- TypeScript 錯誤 63 → 0

## [1.1.8] - 2025-09-01

### 新增
- `gemini_image_api.rs`、`provider_trait.rs`、`features.ts`
- PathManager 統一架構（首次實作，v1.1.9 再精修）

### 修復
- 57 個檔案共 63 個 TypeScript 錯誤。大宗是 `useVersionComparison.ts` 的重複函式宣告（光這支就 32 個）、版本相關 hooks 的錯誤型別處理，以及批次提交流程裡不安全的巢狀型別映射
- 錯誤處理統一成 `error instanceof Error ? error.message : String(error)`

## [1.1.7] - 2025-08-31

### 變更
- GitHub Actions timeout 延長到 45 分鐘、改善 Rust cache 設定——建置常常編到一半被砍

## [1.1.6] - 2025-08-30

核心程式碼突破十萬行。

### 新增
- 圖片收藏系統（資料庫升級至 v19）

### 變更
- 圖片路徑架構統一，開發與正式環境走同一套
- 版本號改為 `package.json`、`Cargo.toml`、`tauri.conf.json` 一起管理

### 修復
- CSP 造成的圖片顯示失敗，修正 SafeImage 元件

## [1.1.5] - 2025-08-29

### 修復
- Windows 的圖片路徑

## [1.1.4] - 2025-08-29

### 新增
- AI 插圖預覽系統——批次生成的圖片會先進圖庫讓你挑，不用再盲選盲套
- StyleResolver 模組，支援寫實、動漫、概念藝術、漫畫四種風格，附單元測試

## [1.1.3] - 2025-08-26

### 修復
- Rust 模組衝突造成的 GitHub Actions 建置失敗

## [1.1.2] - 2025-08-26

### 修復
- AI 插圖圖庫載不出來

## [1.1.0] - 2025-08-24

### 變更
- AI 續寫從一支 200 行的巨型函式拆成七個服務模組：ValidationService、ContextPreparationService、ParameterOptimizer、GenerationExecutor、ProgressManager，以及把它們串起來的 `useAIGeneration` hook
- 上下文處理針對 10 萬字以上的文件最佳化
- 依模型特性分別調參：o1 系列、Gemini Flash、GPT-4、Claude

### 新增
- 視覺創作中心，把原本散開的插畫功能收進同一個介面
- Pollinations.AI 整合，提供免費的插畫生成
- 測試基礎設施

## [1.0.9] - 2025-08-20

### 新增
- 專注寫作模式——非編輯區的元素會淡出，減少干擾

### 修復
- Windows MSI 建置，補上 `msi` 到 bundle targets

## [1.0.8] - 2025-08-19

### 新增
- 設定介面裡的 AI 參數說明
- 支援模型數量大幅擴充

### 變更
- macOS 發行改推薦 DMG，不再以 PKG 為主
- ESLint 警告 74 → 0

### 修復
- OpenRouter API 整合
- 章節筆記存不進去

## [1.0.5] - 2025-08-16

### 新增
- 角色分析介面，搭配 Recharts 圖表
- AI 插畫系統與角色整合
- 設定檔之間的版本統一管理
- macOS 雙軌安裝機制

### 修復
- PKG 安裝權限，確保所有使用者都看得到應用程式
- 批次插畫系統的 React 無限重渲染

## [1.0.4] - 2025-08-11

### 修復
- PKG 安裝程式解壓縮失敗

## [1.0.3] - 2025-08-11

### 新增
- macOS 的 PKG 安裝程式支援

### 修復
- 一連串 GitHub Actions 失敗：YAML 語法、縮排、條件表達式、棄用警告。最後是照 Tauri 官方 CI 指引把整個 workflow 重寫

## [1.0.2] - 2025-08-10

### 新增
- EPUB 3.0 生成與劇情分析引擎
- PDF 生成，支援中文字型與排版引擎
- 角色分析系統
- Intel Mac 建置支援
- GitHub Actions CI/CD

### 變更
- Context Engineering 重構，把系統提示與使用者上下文分離
- AI 供應商架構統一

### 修復
- 開發與正式環境的資料庫路徑分離——先前兩邊共用同一個檔案
- AI 續寫產出重複內容
- AI 續寫輸出夾帶思考標籤
- 所有 slice 的 Redux Date 物件唯讀錯誤

## [1.0.1] - 2025-08-09

### 新增
- 統計頁面的金色捲軸
- AI 供應商自動選擇邏輯改良

## [1.0.0] - 2025-07-31

### 變更
- **BREAKING：** Electron 完全移除。應用改為純 Tauri，Electron 時期的 IPC handler、建置腳本、打包路徑全部不復存在

### 修復
- 錯誤邊界元件引用問題（同日 hotfix）

## [0.4.14-electron-final] - 2025-07-31

掛著 Electron 名字的最後一個 tag，不過這時候開發主線早就是 Tauri 版了。

### 新增
- AI 續寫的視覺回饋
- Tauri 版的角色管理與 AI 設定
- Tauri 版的 SQLite 連接

### 變更
- 國際化系統重構

### 修復
- 擋住 Tauri 建置的 CSP 設定與資料庫 schema 問題

### 移除
- Tauri 版本裡殘留的所有 Electron API 依賴

## [0.4.12-electron-stable] - 2025-07-29

最後一個穩定的 Electron 版本。Tauri 遷移就在同一天啟動。

### 新增
- 資料管理、教學系統、幫助系統、輕小說模板、創作統計
- 自動更新系統
- 一鍵安裝與使用者文檔

### 修復
- Ollama 連線，從 v0.3.3 一路修到 v0.4.6 共六次。真正的原因是 IPC handler 重複註冊，加上 Electron 主進程的網路請求處理
- 應用啟動時卡住不動
- 編輯器重寫，補上真正的資料庫儲存

[2.0.1]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v2.0.1
[2.0.0]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v2.0.0
[1.3.10]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.10
[1.3.9]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.9
[1.3.8]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.8
[1.3.7]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.7
[1.3.5]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.5
[1.3.4]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.4
[1.3.3]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.3
[1.3.2]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.2
[1.3.1]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.1
[1.3.0]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.0
[1.2.10]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.10
[1.2.9]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.9
[1.2.8]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.8
[1.2.7]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.7
[1.2.6]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.6
[1.2.5]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.5
[1.2.3]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.3
[1.2.1]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.1
[1.2.0]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.0
[1.1.9]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.9
[1.1.8]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.8
[1.1.7]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.7
[1.1.6]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.6
[1.1.5]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.5
[1.1.4]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.4
[1.1.3]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.3
[1.1.2]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.2
[1.1.0]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.0
[1.0.9]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.9
[1.0.8]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.8
[1.0.5]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.5-complete
[1.0.4]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.4
[1.0.3]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.3
[1.0.2]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.2
[0.4.14-electron-final]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v0.4.14-electron-final
[0.4.12-electron-stable]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v0.4.12-electron-stable
