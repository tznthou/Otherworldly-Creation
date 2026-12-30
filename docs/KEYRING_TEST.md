# 金鑰保管的驗證方法

做法說明在 [KEYRING_IMPLEMENTATION_SUMMARY.md](KEYRING_IMPLEMENTATION_SUMMARY.md)。全程用假金鑰與隔離資料，不碰真正的作品。

## 自動測試

```bash
cargo test --manifest-path src-tauri/Cargo.toml
npm test
```

`end_to_end_tests.rs` 從命令入口走一遍：舊版明文搬進鑰匙圈、升級副本與備份都沒有明文、還原舊備份、還原被改過位址的備份。

## 手動驗證

```bash
GENESIS_DATA_DIR=/絕對路徑/測試資料 npm run dev
```

這樣啟動時，鑰匙圈的服務名稱是 `genesis-chronicle-isolated`，不會和平常用的混在一起。

| 步驟 | 應該看到 |
|------|----------|
| 新增一個 AI 服務，填假金鑰 | 列表顯示已設定金鑰，畫面上沒有金鑰內容 |
| 編輯它，金鑰欄留白，按搜尋模型 | 用已存的金鑰連線 |
| 把服務位址換到別的主機，金鑰欄留白 | 要求重新輸入金鑰 |
| 備份，再用下面的指令搜尋備份檔 | 0 筆 |
| 刪除這個服務 | 鑰匙圈裡的那一筆也不見 |

```bash
strings 備份檔.db | grep -c 假金鑰的內容
security find-generic-password -s genesis-chronicle-isolated   # macOS，只列項目，不印金鑰
```

隔離模式不會跳出授權視窗。macOS 用簽章認程式，所以重新編譯之後，上一版存的假金鑰會讀不到、改不了也刪不掉，畫面會說「沒有取得鑰匙圈的授權」。先從鑰匙圈刪掉舊項目再測。

測完把 `genesis-chronicle-isolated` 的項目從鑰匙圈刪掉。
