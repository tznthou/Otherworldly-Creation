# 金鑰怎麼保管

規則在 [SECURITY.md](SECURITY.md)，這裡說明程式怎麼做到。驗證方法在 [KEYRING_TEST.md](KEYRING_TEST.md)。

## 放在哪裡

金鑰只放在作業系統的鑰匙圈（macOS 鑰匙圈、Windows 認證管理員）。資料庫的 `api_key_encrypted` 與 `api_token` 欄位只放標記 `keychain:v1`，意思是「金鑰在鑰匙圈」。

| 怎麼執行 | 鑰匙圈裡的服務名稱 |
|----------|--------------------|
| 安裝版 | `genesis-chronicle` |
| 開發版 | `genesis-chronicle-dev` |
| 設了 `GENESIS_DATA_DIR` | `genesis-chronicle-isolated` |
| `cargo test` | 不碰鑰匙圈，放在記憶體 |

帳號名稱由 `provider_account(服務 id)` 決定，Pollinations 是 `pollinations-token`。

## 程式在哪

| 檔案 | 負責什麼 |
|------|----------|
| `services/key_store.rs` | 讀寫鑰匙圈、搬走舊的明文、備份副本去金鑰、還原後的檢查 |
| `commands/ai_providers.rs` | 新增與修改 AI 服務、測試連線、搜尋模型 |
| `commands/pollinations_auth.rs` | Pollinations token |
| `services/http.rs` | 逾時、大小上限、轉址與服務位址的檢查 |

畫面只能知道 `has_api_key`，沒有任何命令會把金鑰傳回去。

## 幾個時機

- **啟動**：資料庫裡還有舊版留下的明文，就搬進鑰匙圈，讀回來確認一致才清掉明文。鑰匙圈不能用時先保留原狀，照常可用，下次啟動再搬。
- **備份與升級前的副本**：副本裡的明文一律換成標記，再壓縮檔案，不留殘影。
- **還原**：備份裡的明文搬進鑰匙圈，鑰匙圈原本就有的優先。這台電腦沒有金鑰的服務，會列出來請使用者重新輸入。
- **還原後位址不同**：備份檔可能被改過。自訂位址和還原前不同的服務不會沿用金鑰，要使用者確認位址後重新輸入。
- **修改服務位址**：換了主機就要重新輸入金鑰，已存的那組不會跟過去。
- **刪除服務**：鑰匙圈裡的金鑰一起刪。

## 已知的不方便

macOS 用程式的簽章認人。我們沒有簽章，所以每次更新或重新編譯後，第一次讀金鑰會跳出授權視窗，按「永遠允許」即可。
