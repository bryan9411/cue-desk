#!/bin/bash
# 安裝 Cue；重跑一次即為更新。
#
#   curl -fsSL https://raw.githubusercontent.com/bryan9411/cue-desk/main/install.sh | bash
#
# 指定版本：在 bash 前加上 CUE_VERSION=vX.Y.Z。
set -euo pipefail

REPO="bryan9411/cue-desk"
BUNDLE_ID="io.github.bryan9411.cue"
MIN_MACOS=26
ARCHIVE="Cue-macos-universal.zip"
TMP_DIR=""
INSTALLED_APP=""

fail() {
  printf '錯誤：%s\n' "$1" >&2
  exit 1
}

cleanup() {
  if [ -n "$TMP_DIR" ]; then rm -rf "$TMP_DIR"; fi
}

check_system() {
  [ "$(uname -s)" = "Darwin" ] || fail "Cue 只支援 macOS。"
  local version
  version="$(sw_vers -productVersion)"
  [ "${version%%.*}" -ge "$MIN_MACOS" ] || fail "Cue 需要 macOS $MIN_MACOS 以上，目前是 ${version}。"
}

download_base() {
  local version="${CUE_VERSION:-}"
  if [ -n "${CUE_DOWNLOAD_BASE:-}" ]; then
    # 只供測試安裝流程。
    printf '%s' "$CUE_DOWNLOAD_BASE"
  elif [ -z "$version" ]; then
    printf 'https://github.com/%s/releases/latest/download' "$REPO"
  elif [[ "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]]; then
    printf 'https://github.com/%s/releases/download/%s' "$REPO" "$version"
  else
    fail "CUE_VERSION 的格式應為 vX.Y.Z，目前是 ${version}。"
  fi
}

# 下載、驗證並準備好可直接開啟的 App；全部成功才會動到已安裝的版本。
prepare_app() {
  local base="$1" file
  for file in "$ARCHIVE" "$ARCHIVE.sha256"; do
    curl -fsSL --proto-redir '=https' -o "$TMP_DIR/$file" "$base/$file" || fail "無法下載 $base/$file"
  done
  (cd "$TMP_DIR" && shasum -a 256 -c "$ARCHIVE.sha256" >/dev/null 2>&1) || fail "檔案驗證失敗，已中止安裝。"

  ditto -x -k "$TMP_DIR/$ARCHIVE" "$TMP_DIR/new"
  [ -d "$TMP_DIR/new/Cue.app" ] || fail "下載的檔案裡沒有 Cue.app。"
  xattr -dr com.apple.quarantine "$TMP_DIR/new/Cue.app"
  codesign --force --deep --sign - "$TMP_DIR/new/Cue.app" 2>/dev/null || fail "無法簽署 Cue.app。"
}

is_running() {
  pgrep -f '/Cue\.app/Contents/MacOS/' >/dev/null
}

quit_cue() {
  is_running || return 0
  echo "正在結束 Cue…"
  osascript -e "quit app id \"$BUNDLE_ID\"" >/dev/null 2>&1 || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    is_running || return 0
    sleep 0.5
  done
  fail "無法結束 Cue，請手動結束後再執行一次。"
}

install_app() {
  local dir="/Applications"
  if [ ! -w "$dir" ]; then
    dir="$HOME/Applications"
    mkdir -p "$dir"
  fi
  INSTALLED_APP="$dir/Cue.app"
  if [ -e "$INSTALLED_APP" ]; then
    mv "$INSTALLED_APP" "$TMP_DIR/old.app" || fail "無法移除舊的 ${INSTALLED_APP}，請手動移到垃圾桶後再執行一次。"
  fi
  mv "$TMP_DIR/new/Cue.app" "$INSTALLED_APP" || fail "無法安裝到 ${dir}。"
}

has_iterm2() {
  [ -d /Applications/iTerm.app ] || [ -n "$(mdfind "kMDItemCFBundleIdentifier == 'com.googlecode.iterm2'" 2>/dev/null)" ]
}

# 只提示，不代為安裝。
suggest_missing_tools() {
  has_iterm2 || echo "未安裝 iTerm2，Cue 會改用內建的終端機。安裝方式：https://iterm2.com"
  command -v claude >/dev/null || echo "未安裝 Claude Code。安裝方式：https://claude.com/claude-code"
  command -v gemini >/dev/null || echo "未安裝 Gemini CLI。安裝方式：https://github.com/google-gemini/gemini-cli"
}

main() {
  check_system
  local base
  base="$(download_base)"
  trap cleanup EXIT
  TMP_DIR="$(mktemp -d)"

  echo "正在下載 Cue…"
  prepare_app "$base"
  quit_cue
  install_app
  echo "已安裝到 $INSTALLED_APP"
  suggest_missing_tools
  open "$INSTALLED_APP"
  echo "要讓燈號顯示 AI 的狀態，請設定 Hook：https://github.com/$REPO#hook-設定"
}

# 放在最後一行：下載不完整時不會執行到一半。
main "$@"
