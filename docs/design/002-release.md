# 002 發佈設定

| 項目 | 值 |
|---|---|
| GitHub repo | `bryan9411/cue-desk`（public） |
| Bundle identifier | `io.github.bryan9411.cue` |
| 最低 macOS 版本 | `26.0`（依據 `001-tech-decisions.md` 第 9 節） |

- **Bundle identifier 發佈後不得更改**：macOS 以它辨識 App，改了會讓使用者的自動化授權與設定失效。
- 最低版本寫在 `src-tauri/tauri.conf.json` 與 `install.sh`，兩處要一致。
