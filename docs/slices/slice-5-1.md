# slice-5-1 Hook 通道

> 階段：slice-5 Hook 與通知（對應規格 M4）
> 上一個子切片：slice-4-5 指令面板與首次啟動｜下一個子切片：slice-5-2 提示與通知

## 目標

建立 `~/.cue/run/cue.sock` Unix Domain Socket Hook 伺服器與 `~/.cue/bin/cue-notify` 輔助腳本，讓 Claude Code／Gemini CLI 的 Hook 以 0 額外 Token 驅動狀態燈號。

## 必讀

- `docs/PROMPT.md`「五、…」第 4、5 點（狀態型別、Hook 通道）
- `docs/design/001-tech-decisions.md` 第 2、7 節

## 完成條件

- 在 Cue 啟動**前**就開好的 iTerm2 分頁執行 `~/.cue/bin/cue-notify waiting`，對應節點變為 waiting 燈號。
- Cue 未執行時同一指令 1 秒內靜默 `exit 0`、stdout 與 stderr 皆為空；以 `kill -STOP` 暫停 Cue 時 1 秒內逾時結束、不卡住。

---

## Commits

### 5-1-01 feat: Unix Domain Socket Hook 伺服器
- **UI**：否
- **預計檔案**（5）：`src-tauri/src/hook/mod.rs`、`src-tauri/src/hook/server.rs`、`src-tauri/src/hook/protocol.rs`、`src-tauri/src/registry.rs`、`src-tauri/src/lib.rs`
- **實作重點**：
  - 路徑 `~/.cue/run/cue.sock`；目錄 `~/.cue/run` 權限 `0700`、socket 檔 `0600`（bind 後立即 `set_permissions`）。啟動時刪除殘留的舊 socket；App 結束（`RunEvent::Exit`）時刪除。
  - `tokio::net::UnixListener`；**不得監聽任何 TCP/UDP Port**。每次連線讀一行 JSON，**上限 4 KB**、讀取逾時 1 秒，超過即丟棄並關閉連線。
  - `protocol.rs`：`HookMessage { tty: String, status: String, cli_session_id: Option<String>, transcript_path: Option<String> }`（JSON 欄位 `tty`、`status`、`cliSessionId`、`transcriptPath`）。`status` 必須是 `idle`｜`running`｜`waiting`｜`done`｜`exited` 之一，否則丟棄。`cue-notify` 送的是 `ps` 原始值（`ttys000`），伺服器端一律經 `model::normalize_tty`（001 第 2 節），結果為 `None` 就丟棄——白名單格式同時擋掉不合法的值。
  - `registry.set_status_by_tty(tty, status, extra)`：以 tty 對應**目前探索到**的存活工作階段（多個同 tty 不應發生，若有則全部更新）；找不到就丟棄。`cliSessionId`、`transcriptPath` 只儲存在節點上，本版不使用。合法則 emit `session-status-update`（`{ sessionId, status }`）。
  - 狀態規則：`focus_session` 成功時若狀態為 `done` 自動回到 `idle` 並 emit 更新；`exited` 只由探索設定。**嚴禁解析終端機輸出或以閒置計時推測狀態**。
- **驗證**：單元測試：合法訊息、非法 status、超過 4 KB、缺 tty、未知 tty、`/dev/ttys000` 與 `ttys000` 視為同一個、`??` 與非 `ttysNNN` 格式丟棄；整合測試：在 tempdir 啟動伺服器，以 `UnixStream` 送訊息收到事件、權限為 0600。

### 5-1-02 feat: cue-notify 輔助腳本
- **UI**：否
- **預計檔案**（4）：`src-tauri/resources/cue-notify.sh`、`src-tauri/src/hook/install_script.rs`、`src-tauri/src/lib.rs`、`scripts/test-cue-notify.sh`
- **實作重點**：
  - 腳本以 `include_str!` 內嵌；App **每次啟動**時寫入（覆蓋）`~/.cue/bin/cue-notify` 並設為 `0755`（目錄 `0700`）。
  - 用法：`cue-notify <status>`。同一支腳本供 Claude Code 與 Gemini CLI 使用。腳本規格（`#!/bin/bash`，相容 macOS 內建 bash 3.2）：
    - 第一行就 `exec 1>/dev/null`——**stdout 完全不輸出任何內容**（Gemini CLI 會把 Hook 的 stdout 當成 JSON 解析）。
    - **stderr 也要靜默**（001 第 7.3 節）：Gemini CLI 在 stdout 為空、stderr 有內容且 `exit 0` 時，會把 stderr 當成 `systemMessage` 顯示給使用者。非 `CUE_DEBUG=1` 時緊接著 `exec 2>/dev/null`；除錯訊息只在 `CUE_DEBUG=1` 時寫 stderr。
    - 不使用 `set -e`；任何錯誤都靜默 `exit 0`，**絕不阻擋 CLI**；**絕不 `exit 2`**（Gemini 會因此放棄該回合）。
    - status 不在五種之內 → `exit 0`。
    - socket（`$HOME/.cue/run/cue.sock`）不存在（Cue 沒在執行）→ 直接 `exit 0`。
    - 以 `ps -o tty= -p $$` 取得自己所在的 tty（Hook 程序繼承 AI CLI 的控制終端）；結果為 `??` 或空時，再試 `ps -o tty= -p $PPID`（CLI 本身有控制終端）；仍取不到 → `exit 0`。送出原始值即可，正規化由伺服器端處理。兩個 CLI 啟動的 Hook 程序是否繼承控制終端，於 5-2-H1 實機確認。
    - stdin 非終端機時，以 `read -t 1` 讀取 CLI 傳入的 Hook JSON（**讀取也要有逾時**），用 `sed` 擷取 `session_id`、`transcript_path`；值只允許 `[A-Za-z0-9._/~-]` 字元，含其他字元就略過該欄位（避免 JSON 注入）。讀不到就略過。
    - 以 `printf '%s\n' "$json" | /usr/bin/nc -U -w 1 "$sock"` 送出（**必須有 1 秒逾時**：兩個 CLI 都會同步等待 Hook，Cue 卡住時不可連帶卡住 AI）。
  - 因為以 tty 辨識，Cue 啟動前就開好的工作階段也能正常顯示狀態。
  - `scripts/test-cue-notify.sh`：驗證 (1) 無 socket 時 `exit 0`、stdout 與 stderr 皆為空、耗時 < 1 秒；(2) 非法 status 立即結束；(3) 以 `python3` 或 `nc -lU` 建立不回應的 socket 並讓伺服器 `kill -STOP`，腳本 ≤ 1.5 秒結束（`/usr/bin/time` 量測）；(4) stdin 給 Hook JSON 時正確帶出欄位（以 `nc -lU` 接收比對）。
- **驗證**：`bash scripts/test-cue-notify.sh`；`shellcheck`（若已安裝）無錯誤。

### 5-1-03 feat: 前端狀態燈號連動
- **UI**：是
- **預計檔案**（4）：`src/ipc/events.ts`、`src/store/useCue.ts`、`src/components/sidebar/SessionNode.tsx`、`src/components/newsroom/DeskCard.tsx`
- **實作重點**：
  - 訂閱 `session-status-update`，經 store 統一函式 `applyStatusUpdate(sessionId, status)` 更新（並記錄上一個狀態，供 5-2 的提示音與 slice-6 的過場判斷）。
  - 側邊欄節點與編輯室卡片的燈號即時改變；`waiting` 節點加上低調強調（例如 `--status-waiting` 左側細線）。
  - 點擊節點聚焦後，後端會把 `done` 改回 `idle` 並 emit，前端不自行改狀態。
- **驗證**：Vitest：`applyStatusUpdate` 記錄前一狀態；本機在既有 iTerm2 分頁執行 `~/.cue/bin/cue-notify running|waiting|done`，燈號即時改變，點擊 `done` 節點回到 `idle`。

### 5-1-04 fix: 以狀態版本號排定事件與快照的先後
- **UI**：否
- **預計檔案**（7）：`src-tauri/src/registry.rs`、`src-tauri/src/state.rs`、`src/types.ts`、`src/store/useCue.ts`、`src/App.tsx`、`src/__tests__/useCue.test.ts`、`src/__tests__/events.test.ts`
- **背景**：完整快照（`sessions-updated`、`get_snapshot`）與單一狀態事件（`session-status-update`）走不同管道，前端無從判斷新舊：
  - 快照在 Hook 改狀態前組好、改狀態後才送出時，較舊的快照會把燈號蓋回去（下一輪探索才修正）。
  - 啟動時狀態事件比初始快照先到，節點還不存在而被丟掉；初始快照又是改狀態前組的，且「上次送出的快照」剛好等於目前狀態時，燈號會停在錯的狀態直到下一次 Hook。
- **實作重點**：
  - `Registry` 加上單調遞增的狀態版本號：每次 `set_status_by_tty`、`acknowledge_done` 改變狀態時加一。切換後端清空登錄時**保留版本號**，否則前端會把新事件當成舊的。
  - `StatusUpdate` 加 `revision`；`Snapshot` 加 `statusRevision`（組快照當下的版本號，與節點在同一把鎖內讀取）。
  - 前端 store：
    - 記錄已套用快照的最大版本號、各節點最後套用事件的版本號。
    - 狀態事件版本號不大於已套用快照的版本號，或不大於該節點已套用的版本號時忽略。
    - 節點尚不存在時暫存事件；下一份快照套用後，只補上版本號比快照新且節點存在的事件，其餘丟棄。
    - 套用快照時，節點已套用過比快照新的事件就保留目前狀態，不被舊快照蓋掉。
- **驗證**：`cargo test`：版本號遞增、切換後端後不歸零、快照帶出版本號；Vitest：舊事件忽略、舊快照不蓋掉較新的事件狀態、初始快照前的事件在快照後補上、比快照舊的暫存事件丟棄。

### 5-1-05a fix: iTerm2 分頁關閉後直接移除節點
- **UI**：否
- **預計檔案**（4）：`src-tauri/src/registry.rs`、`src-tauri/src/discovery.rs`、`docs/PROMPT.md`、`docs/slices/slice-5-1.md`
- **背景**：實機驗收時，已關閉的節點留在清單上像殘留，點擊又會重新開一個終端機，不直覺。使用者決定改成「關掉就消失」。
- **實作重點**：
  - `Registry::merge`：本輪沒探索到的節點直接移除（不再標為 `Exited` 保留），並以 `config.forget_node` 刪掉它的自訂名稱等紀錄；有刪到紀錄時 `config_changed` 為真。
  - 終端機未執行（探索結果為空）時所有節點一併移除；探索失敗時照舊不合併。
  - 同步更新 `docs/PROMPT.md`「生命週期」：關閉即移除；iTerm2 重新啟動後舊節點一併移除，新探索到的依歸屬規則認領。
  - `exited` 狀態型別、主題的已關閉配色先保留不動。
- **驗證**：`cargo test`：分頁消失的節點被移除且設定檔紀錄刪除、終端機未執行時清空、仍存在的節點不受影響；實機在 iTerm2 關掉分頁約 2 秒內從 Cue 消失。

### 5-1-05b refactor: 移除已關閉節點的重新開啟與移除
- **UI**：否（只刪除不會再出現的畫面分支）
- **預計檔案**（約 7）：`src-tauri/src/commands.rs`、`src-tauri/src/lib.rs`、`src-tauri/src/error.rs`、`src/ipc/api.ts`、`src/components/sidebar/SessionNode.tsx`、`src/components/newsroom/DeskCard.tsx`、相關測試
- **實作重點**：刪除 `reopen_session`、`remove_node` 指令與其輔助函式、前端對應的 API 包裝、已關閉節點的右鍵選單、淡化樣式與點擊重新開啟；不再使用的錯誤代碼一併移除。
- **驗證**：`pnpm verify`。

