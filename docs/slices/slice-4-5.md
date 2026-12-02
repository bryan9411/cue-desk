# slice-4-5 指令面板與首次啟動

> 階段：slice-4 外觀、面板與效率（對應規格 M3）
> 上一個子切片：slice-4-4 .itermcolors 匯入｜下一個子切片：slice-5-1 Hook 通道

## 目標

完成 `Cmd + P` 快速指令面板（模糊搜尋、方向鍵操作、主題即時預覽）與首次啟動「挑選你的外觀」卡片。完成 M3 驗收。

## 必讀

- `docs/PROMPT.md`「四、…」第 4 點（快速指令面板）
- `docs/PROMPT.md`「五、…」第 3 點的「入口 2」「入口 4」

## 完成條件（M3 驗收）

- 8 套風格主題的顏色、字型、圓角、邊框、分隔線、紋理、陰影、狀態燈形狀與規格表一致；每個主題切換後所有元件（含 Modal、指令面板、徽章、偏好設定視窗）都正確換色、換字型與造型；`pnpm lint:style` 找不到元件中的硬編碼顏色。
- 所有主題的 `--text-primary`、`--text-muted` 對背景，以及 `--on-accent` 對 `--accent`，對比度皆 ≥ 4.5:1（自動化測試）。
- 在偏好設定移到卡片上即時預覽、移開或按 Esc 還原、點擊才套用；`Cmd + P` 與選單列「顯示 › 主題」都能切換；首次啟動卡片只出現一次。
- 開啟「跟隨系統深淺色」後，在系統設定切換深淺色，Cue 在 1 秒內換成對應主題。
- 斷網狀態下所有主題字型都正常顯示，開發者工具中看不到任何對外的字型請求。
- 匯入 Display P3 `.itermcolors` 顏色正確且文字對比度 ≥ 4.5:1。
- 拒絕自動化權限時出現橫幅且按鈕能開啟正確系統設定頁。
- `pnpm verify` 通過。

---

## Commits

### 4-5-01a feat: 模糊搜尋比對與排分
- **UI**：否
- **預計檔案**（2）：`src/lib/fuzzy.ts`、`src/lib/__tests__/fuzzy.test.ts`
- **實作重點**：
  - `fuzzy.ts`：子序列比對＋分數（連續、字首、單字開頭加分），支援中文（逐字元比對）；回傳命中位置供高亮。
- **驗證**：Vitest：模糊排序、中文比對。

### 4-5-01b feat: 指令面板的指令註冊表
- **UI**：否
- **預計檔案**（8）：`src/commands/registry.ts`、`src/commands/__tests__/registry.test.ts`、`src/store/useCue.ts`、`src/components/CreateSessionModal.tsx`、`src/components/sidebar/SessionNode.tsx`、`src/components/newsroom/DeskCard.tsx`、`src/components/sidebar/BottomBar.tsx`、`src/hooks/useAddWorkspace.ts`
- **實作重點**：
  - store 記錄最近聚焦的工作階段（SessionNode、DeskCard 聚焦成功後寫入），供「工作區＝聚焦其最近使用的工作階段」與「目前工作區」使用。
  - 建立工作階段 Modal 可預選開啟方式；`modeBlocker` 匯出共用。
  - 「並排終端」等尚未提供的停用原因與 BottomBar 共用同一句文字。
  - 「新增工作區」與側邊欄共用 `useAddWorkspace.ts` 的資料夾對話框流程。
  - `registry.ts`：`buildCommands(state) -> Command[]`，每個指令 `{ id, group, title, keywords, run(), preview?(), disabledReason? }`：
    - 跳轉聚焦任意工作階段或工作區（工作區＝聚焦其最近使用的工作階段）
    - 新增工作區（資料夾對話框）、建立工作階段（可選版面：新視窗／新分頁／AI 上・Zsh 下／AI 左・Zsh 右，依 capabilities 停用）
    - 並排終端、分頁整理、送往螢幕 2／收回螢幕 1（7-1-05 接上前顯示停用原因）
    - 切換寬／窄版、開啟設定、在 Finder 開啟目前工作區、切換靜音
    - 主題：輸入「主題」或主題名稱即列出所有主題（依風格主題／經典配色／我的主題分組），`preview` 呼叫 `previewTheme`
- **驗證**：Vitest：主題指令分組、停用原因、工作區聚焦最近使用的工作階段。

### 4-5-02 feat: Cmd+P 指令面板
- **UI**：是
- **預計檔案**（4）：`src/components/CommandPalette.tsx`、`src/hooks/useHotkeys.ts`、`src/App.tsx`、`src-tauri/src/menu.rs`
- **實作重點**：
  - 浮動面板（`<dialog>`）：搜尋框＋結果清單（分組標題、命中字元高亮——以多個 `<span>` 純文字渲染，**不用 innerHTML**）。
  - `Cmd + P` 開啟（並加入「顯示」選單項目以顯示快捷鍵）；上下方向鍵移動、Enter 執行、Esc 關閉。
  - 主題項目：方向鍵移動到時即時 `previewTheme`；Enter `commitTheme`；Esc 或關閉時 `cancelPreview` 還原。
  - 停用項目顯示原因，Enter 不執行。
  - 樣式全用主題變數（含 `--shadow-panel`、`--radius-lg`）。
- **驗證**：本機逐項執行指令；主題預覽／還原。

### 4-5-03 feat: 首次啟動外觀卡片
- **UI**：是
- **預計檔案**（3）：`src/components/FirstRunCard.tsx`、`src/App.tsx`、`src/ipc/api.ts`
- **實作重點**：
  - `firstRunCardShown` 為 false 時，在面板上顯示一次「挑選你的外觀」卡片：列出 8 套風格主題縮圖（重用 `ThemeThumbnail`，hover 即時預覽），點選即 `commitTheme`；「之後再說」略過（使用預設 `暖紙雜誌`）。
  - 任何一種關閉方式都設定 `firstRunCardShown = true`，之後不再出現。
  - 窄版時縮圖改為兩欄。
- **驗證**：刪除 `~/.cue/config.json` 的 `firstRunCardShown` 後啟動，卡片出現；選擇或略過後重開不再出現。

### 👤 4-5-H1 M3 實機驗收
- 依本文件「完成條件（M3 驗收）」逐條操作並回報通過／失敗。斷網測試請關閉 Wi-Fi 後執行 `pnpm tauri dev`，並在 DevTools Network 分頁確認。
- Claude 把結果記錄在本文件末尾「驗收紀錄」，失敗項目以新增的 `fix` Commit 修正。

---

## 驗收紀錄

### 2026-12-02 自動化與瀏覽器模擬驗收（Claude）

方式：自動化檢查，加上以 Vite 開發伺服器與 Tauri `mockIPC` 在瀏覽器中執行真實前端程式碼（Rust 端以模擬回應代替）。需要原生視窗、系統事件或系統設定的項目未涵蓋，列於「待實機確認」。

| 驗收條件 | 結果 | 依據 |
|---|---|---|
| 8 套風格主題數值與規格表一致 | 通過 | 逐項比對 `builtin.ts` 與規格表的色彩、狀態色、字型、字重、標題大小、圓角、邊框、狀態燈形狀，8 套全部一致 |
| 切換主題後所有元件換色、換字型與造型 | 通過（瀏覽器） | 側邊欄、編輯室卡片、徽章、指令面板、首次啟動卡片、偏好設定視窗在各主題下皆跟著變；包浩斯的幾何燈號、反白徽章、色條，新粗野的硬陰影與選中列內框皆正確 |
| `pnpm lint:style` 無硬編碼顏色 | 通過 | 56 支檔案 |
| 文字與強調色對比 ≥ 4.5:1 | 通過 | `contrast.test.ts` |
| 偏好設定：移到卡片預覽、移開還原、點擊套用 | 通過 | 卡片顯示「預覽中」，點擊後寫入設定並標示目前使用 |
| 偏好設定：按 Esc 還原 | 失敗 → 已修正 | 原本以滑鼠點「外觀」分頁後焦點留在左側分頁列，游標停在卡片上按 Esc 不會還原；改為預覽期間在整個視窗監聽 Esc（重新命名輸入框的 Esc 仍只取消編輯），並加入測試 |
| `Cmd + P` 切換主題 | 通過（瀏覽器） | 輸入「主題」依風格主題／經典配色分組；方向鍵即時預覽且不寫設定；Enter 套用並寫入；Esc 還原 |
| 選單列「顯示 › 主題」切換 | 前端通過 | 收到選單事件後套用並寫入，選單重建時目前主題打勾；原生選單本身待實機確認 |
| 首次啟動卡片只出現一次 | 通過（瀏覽器） | 窄版兩欄、寬版四欄；點選主題、「之後再說」、Esc 三種關閉方式都寫入 `firstRunCardShown = true`，重新載入後不再出現；略過時維持暖紙雜誌 |
| 跟隨系統深淺色 1 秒內切換 | 前端通過 | 收到系統外觀事件後約 2 ms 換成對應主題；macOS 實際送出事件待實機確認 |
| 離線字型 | 通過 | 字型皆為本機 woff2；CSP `font-src 'self'`；建置產物中沒有任何對外網址；瀏覽器中切換 8 套主題時所有請求都在 localhost |
| Display P3 `.itermcolors` 匯入 | 通過（測試） | `tests/theme_import.rs` 的 P3 轉換與系統色彩管理比對測試；推導主題的對比度自動調整有測試；實際匯入檔案待實機確認 |
| 拒絕自動化權限時的橫幅與按鈕 | 前端通過 | 橫幅與 SVG 圖示正常顯示，按鈕呼叫 `open_automation_settings`；開啟的系統設定頁待實機確認 |
| `pnpm verify` | 通過 | |

待實機確認：原生選單「顯示 › 主題」、在系統設定切換深淺色、匯入真實的 Display P3 檔案、拒絕自動化權限後的橫幅與系統設定頁、真實視窗的毛玻璃與重啟後設定保存、斷網下的 `pnpm tauri dev`。

### 2026-12-02 實機驗收（使用者）

上方「待實機確認」各項全部通過：原生選單「顯示 › 主題」、在系統設定切換深淺色、匯入真實的 Display P3 `.itermcolors`、拒絕自動化權限後的橫幅與系統設定頁、真實視窗的毛玻璃與重啟後設定保存、斷網下的 `pnpm tauri dev`。M3 驗收完成。
