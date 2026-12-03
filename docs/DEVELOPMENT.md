# 開發指南

## 準備環境

- macOS 26 以上
- Xcode Command Line Tools：`xcode-select --install`
- Rust stable：以 [rustup](https://rustup.rs) 安裝
- Node.js 22.22.2、24.15 或 26 以上
- [pnpm](https://pnpm.io)（不使用 npm）

## 開發預覽

```bash
pnpm install
```

```bash
pnpm tauri dev
```

第一次需要編譯全部 Rust 依賴，會花幾分鐘。之後修改前端會立即更新，修改 Rust 會重新編譯並重啟 App。

開發版與已安裝的 Cue 共用 `~/.cue` 的設定與 Hook socket。同時執行時，Hook 只會送到後啟動的那一個，請先結束已安裝的 Cue。

## 檢查

提交前執行：

```bash
pnpm verify
```

依序執行以下檢查，任何一項失敗就停止。GitHub Actions 也會在推送到 `main` 與 Pull Request 時執行同一支指令。

| 檢查 | 內容 |
|---|---|
| `cargo check`、`cargo clippy` | Rust 編譯與 Lint，警告視為錯誤 |
| `cargo test` | Rust 單元測試 |
| `pnpm build` | TypeScript 型別檢查與前端建置 |
| `pnpm test` | 前端測試 |
| `pnpm format:check` | 前端格式；以 `pnpm format` 修正 |
| `pnpm lint:style` | 元件中不得有硬編碼的顏色、字型或圓角 |

## 本機打包

```bash
pnpm tauri build --bundles app
```

產物在 `src-tauri/target/release/bundle/macos/Cue.app`，只支援目前這台 Mac 的處理器架構。省略 `--bundles app` 會另外製作 dmg。

要同時支援 Apple 晶片與 Intel，先安裝兩種編譯目標：

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
```

```bash
pnpm tauri build --target universal-apple-darwin --bundles app
```

產物在 `src-tauri/target/universal-apple-darwin/release/bundle/macos/Cue.app`。

## 發佈新版本

1. 確認在 `main`，而且沒有未提交的變更。
2. 執行以下指令，把 `X.Y.Z` 換成新版本號。它會先跑 `pnpm verify`，再更新 `package.json`、`src-tauri/Cargo.toml` 與 `src-tauri/tauri.conf.json` 的版本號，並在本機建立 commit 與 tag `vX.Y.Z`，不會推送。

   ```bash
   pnpm release X.Y.Z
   ```

3. 推送 commit 與 tag：

   ```bash
   git push origin main vX.Y.Z
   ```

4. 等待 GitHub Actions 的 Release 流程完成，確認該版 Release 有 `Cue-macos-universal.zip` 與 `Cue-macos-universal.zip.sha256`。`install.sh` 會從這裡下載最新版本。

Bundle identifier（`io.github.bryan9411.cue`）發佈後不得更改，否則使用者的自動化授權與設定會失效。

## Hook 設定範例

範例放在 [`docs/hooks/`](hooks/)，說明在 [README 的「Hook 設定」](../README.md#hook-設定)。Cue 只提供範例，不會自動修改使用者的 `~/.claude/settings.json` 或 `~/.gemini/settings.json`。

修改 `src-tauri/resources/cue-notify.sh` 後，執行以下指令確認它不會干擾 AI CLI：

```bash
bash scripts/test-cue-notify.sh
```

## 專案結構與開發流程

- [`CLAUDE.md`](../CLAUDE.md)：目錄結構、產品規則、程式碼風格與 commit 規範，修改前請先讀。
- [`docs/STATUS.md`](STATUS.md)：所有工作項目的勾選清單。每一項對應 [`docs/slices/`](slices/) 裡的一份說明，一次只做一項。
- [`docs/design/`](design/)：技術決策與調查筆記。
