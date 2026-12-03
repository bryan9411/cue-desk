#!/bin/bash
# 解除安裝 Cue；終端機裡的工作階段不受影響。
#
#   curl -fsSL https://raw.githubusercontent.com/bryan9411/cue-desk/main/uninstall.sh | bash
#
# 以上方式執行時一律保留 ~/.cue；要一併刪除，請下載後再執行。
set -euo pipefail

BUNDLE_ID="io.github.bryan9411.cue"
DATA_DIR="$HOME/.cue"

fail() {
  printf '錯誤：%s\n' "$1" >&2
  exit 1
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

remove_app() {
  local app found=""
  for app in "/Applications/Cue.app" "$HOME/Applications/Cue.app"; do
    [ -e "$app" ] || continue
    found=1
    rm -rf "$app" || fail "無法移除 ${app}，請手動移到垃圾桶。"
    echo "已移除 $app"
  done
  [ -n "$found" ] || echo "沒有找到已安裝的 Cue.app。"
}

# 預設保留；無法詢問時（例如經由管線執行）也保留。
offer_to_remove_data() {
  [ -d "$DATA_DIR" ] || return 0
  local answer=""
  if [ -t 0 ]; then
    read -r -p "要一併刪除設定與資料（${DATA_DIR}）嗎？[y/N] " answer || true
  fi
  case "$answer" in
    y | Y)
      rm -rf "$DATA_DIR" || fail "無法刪除 ${DATA_DIR}，請手動刪除。"
      echo "已刪除 $DATA_DIR"
      ;;
    *) echo "已保留 $DATA_DIR" ;;
  esac
}

remind_hooks() {
  echo "若設定過 Hook，請自行從 ~/.claude/settings.json 與 ~/.gemini/settings.json 移除含有 cue-notify 的項目。"
}

main() {
  quit_cue
  remove_app
  offer_to_remove_data
  remind_hooks
}

# 放在最後一行：下載不完整時不會執行到一半。
main "$@"
