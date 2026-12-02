# Cue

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
