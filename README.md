# Cue

Cue 是 macOS 原生的多工作區 AI CLI 指揮中心，把散落在各個終端機視窗裡的 `claude`、`gemini` 與 `zsh` 工作階段集中在一個面板管理。

- **不內嵌終端機**：你繼續使用 iTerm2（或 macOS 內建的終端機），Cue 負責找到、切換與建立工作階段。已經開著的分頁會自動出現在面板上，結束 Cue 也不會關閉它們。
- **適用任何本機資料夾**：把資料夾加入成為工作區，工作階段會依目前所在的目錄自動歸類，不必是 Git 專案。
- **0 額外 AI Token**：燈號、提示音與通知由 AI CLI 的 Hook 在本機回報，不會增加送給模型的內容。

## 安裝

需要 macOS 26 以上。建議搭配 [iTerm2](https://iterm2.com)，沒有安裝時會改用內建的終端機。

```bash
curl -fsSL https://raw.githubusercontent.com/bryan9411/cue-desk/main/install.sh | bash
```

**更新**：再執行一次同一行指令。

**指定版本**：在 `bash` 前加上 `CUE_VERSION`，把 `vX.Y.Z` 換成[發佈頁](https://github.com/bryan9411/cue-desk/releases)上的版本。

```bash
curl -fsSL https://raw.githubusercontent.com/bryan9411/cue-desk/main/install.sh | CUE_VERSION=vX.Y.Z bash
```

**解除安裝**：設定與資料（`~/.cue`）會保留，不需要時可自行刪除。設定過 Hook 的話，請自行從 `~/.claude/settings.json` 與 `~/.gemini/settings.json` 移除含有 `cue-notify` 的項目。

```bash
curl -fsSL https://raw.githubusercontent.com/bryan9411/cue-desk/main/uninstall.sh | bash
```

請使用上面的指令安裝。Cue 沒有 Apple Developer ID 簽章，從瀏覽器手動下載 zip 再開啟會被 Gatekeeper 阻擋。

## 第一次使用

1. macOS 會詢問「Cue 想要控制 iTerm2」，請選擇允許，Cue 才能列出與切換工作階段。不小心拒絕時，可到 `系統設定 › 隱私權與安全性 › 自動化` 開啟。
2. 在 Cue 加入你的專案資料夾。
3. 依下方的 [Hook 設定](#hook-設定)讓燈號顯示 AI 的狀態。

因為沒有 Developer ID 簽章，每次更新後 macOS 可能再次詢問控制 iTerm2 的授權。

## 選配：精準分頁

在 iTerm2 勾選 `Settings › General › Magic › Enable Python API` 後，Cue 可以：

- 從混裝多個工作區的視窗中，單獨搬動一個分頁；未開啟時會移動整個視窗。
- 把同一個工作區的分頁合併到一個視窗，或把所有終端機合併成一個視窗的分頁。

不需要安裝 Python，也不需要開啟輔助使用權限。首次連線時 iTerm2 可能詢問一次。

## 使用內建終端機時的限制

沒有安裝 iTerm2，或在偏好設定選擇「終端機」時，以下功能無法使用：

- 分割窗格（改為開新視窗）
- 新分頁（改為開新視窗）
- 拖檔派工

## Hook 設定

Cue 的 `running`／`waiting`／`done` 燈號、提示音、通知與 Dock 徽章，全部由 AI CLI 的 Hook 回報。沒有設定 Hook 時，工作階段仍會出現在側邊欄，但燈號會一直停在 `idle`。

Cue 每次啟動時會把輔助腳本寫到 `~/.cue/bin/cue-notify`。Hook 只要呼叫 `cue-notify <狀態>`，腳本會用自己所在的終端機（tty）找到對應的工作階段，經本機 socket `~/.cue/run/cue.sock` 回報給 Cue。所以就算是 Cue 啟動前已經開好的分頁，狀態也能正常顯示。

**Cue 不會修改你的設定檔**，請依下方範例自行加入。

### Claude Code

範例：[`docs/hooks/claude-settings.example.json`](docs/hooks/claude-settings.example.json)，加到使用者層的 `~/.claude/settings.json`。

| 事件 | matcher | 回報狀態 |
|---|---|---|
| `UserPromptSubmit` | （無） | `running` |
| `PermissionRequest` | 省略（所有工具） | `waiting` |
| `Notification` | `elicitation_dialog\|elicitation_url_dialog` | `waiting` |
| `Stop` | （無） | `done` |
| `StopFailure` | （無） | `idle` |

- `PermissionRequest` 讓燈號在 Claude 詢問權限時立刻變成 `waiting`。`cue-notify` 不輸出任何內容、一律 `exit 0`，只是旁觀，不會替你核准或拒絕。
- `Notification` 只比對需要你輸入的對話框，不含 `idle_prompt`（回應結束一段時間後的閒置提醒，不代表在等你）；也不含 `permission_prompt`，因為已經由 `PermissionRequest` 處理。
- `StopFailure`（API 錯誤而結束）讓燈號回到 `idle`，不會停在 `running`。

### Gemini CLI

範例：[`docs/hooks/gemini-settings.example.json`](docs/hooks/gemini-settings.example.json)，加到使用者層的 `~/.gemini/settings.json`。

| 事件 | matcher | 回報狀態 |
|---|---|---|
| `BeforeAgent` | `""` | `running` |
| `Notification` | `""` | `waiting` |
| `AfterAgent` | `""` | `done` |

- 每個 handler 都要有 `name` 與 `type: "command"`。
- Hook 預設就是啟用的（`hooksConfig.enabled` 預設為 `true`），寫入 `hooks` 即生效。

### 合併到既有的設定

1. 先備份原本的設定檔。
2. 設定檔裡還沒有 `hooks` 時，把範例的整個 `hooks` 物件加到最外層。
3. 已經有 `hooks` 時，逐一處理範例中的事件：
   - 你的設定沒有這個事件：整個事件陣列照抄過去。
   - 已經有同名事件：把範例陣列裡的項目**附加**到你的陣列後面，不要取代原有項目。
4. 存檔後重新啟動已在執行的 `claude`／`gemini`，新的 Hook 才會套用。

想確認 Hook 有沒有送到 Cue，可以在任一個分頁手動執行，對應節點的燈號應會改變：

```bash
~/.cue/bin/cue-notify waiting
```

腳本平常完全不輸出。需要看原因時加上 `CUE_DEBUG=1`，除錯訊息會寫到 stderr：

```bash
CUE_DEBUG=1 ~/.cue/bin/cue-notify waiting
```

### `timeout` 的單位不同

- Claude Code 的 `timeout` 單位是**秒**，範例設 `5`。
- Gemini CLI 的 `timeout` 單位是**毫秒**，範例設 `5000`。

兩者實際上都是 5 秒。`cue-notify` 連線本身有 1 秒逾時，Cue 沒在執行或卡住時會直接結束，不會拖住 AI。

### 為什麼不會多花 Token

Hook 是 CLI 在本機執行的外部指令，指令本身不會送給模型。有些事件會把 Hook 的 stdout 加進對話（例如 Claude Code 的 `UserPromptSubmit`），而 `cue-notify` 的 stdout 一律為空，所以不會增加任何內容。Cue 只接收「哪個 tty 變成什麼狀態」，燈號、提示音與通知都是 0 額外 Token。

### 已知限制

- 在 Claude Code 按 Esc 中斷回應時，Claude Code 不會觸發 `Stop` 或 `StopFailure`，燈號可能停在 `running`，直到下一次送出提示或完成。Cue 不解析終端機輸出、也不用閒置時間推測狀態，所以不會自動校正。
- 如果你另外設定了會自動核准權限的 `PermissionRequest` Hook，燈號可能短暫亮起 `waiting`。

## 資安

- **不開任何網路 Port**：Hook 只經由本機的 Unix Domain Socket `~/.cue/run/cue.sock` 回報；iTerm2 的進階連線同樣只走 iTerm2 的本機 socket。
- **iTerm2 的 Cookie 與 Key 只存在記憶體**，不寫入設定檔或記錄。
- **不跳過 AI 的權限確認**：Cue 啟動 `claude`／`gemini` 時不會加上略過確認的參數；拖檔派工只填入文字，不會替你按下 Enter。

## 開發

開發預覽、打包與發佈方式見 [開發指南](docs/DEVELOPMENT.md)。

## 授權

Cue 以 [MIT](LICENSE) 授權釋出。使用的第三方套件與字型列在 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

與 iTerm2 連線的訊息格式是參考 [iTerm2 Python API 公開文件](https://iterm2.com/python-api/)自行撰寫，只描述欄位編號與型別，不包含 iTerm2 的 `api.proto` 或其他 GPL 原始碼。Cue 與 iTerm2 沒有隸屬關係。
