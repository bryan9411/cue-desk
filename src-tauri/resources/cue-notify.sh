#!/bin/bash
# Cue 的 Hook 輔助腳本：Claude Code／Gemini CLI 的 Hook 呼叫它，把工作階段狀態送給 Cue。
# 用法：cue-notify <idle|running|waiting|done|exited>
#
# 這支腳本絕不能干擾 AI CLI：
# - stdout 完全不輸出：Gemini CLI 會把 Hook 的 stdout 當成 JSON 解析。
# - stderr 也靜默：Gemini CLI 在 stdout 為空時會把 stderr 顯示給使用者。CUE_DEBUG=1 才寫除錯訊息。
# - 不用 set -e，任何錯誤都 exit 0；絕不 exit 2（Gemini 會因此放棄該回合）。
# - 讀 stdin 與連線都有 1 秒逾時：CLI 會同步等待 Hook，Cue 卡住時不能連帶卡住 AI。
#
# 這個檔案由 Cue 每次啟動時覆寫，手動修改不會保留。

exec 1>/dev/null
if [ "${CUE_DEBUG:-}" != "1" ]; then
  exec 2>/dev/null
fi

# 只用系統內建的工具，不受使用者 PATH 影響。
PATH=/usr/bin:/bin
export PATH

debug() {
  if [ "${CUE_DEBUG:-}" = "1" ]; then
    printf 'cue-notify: %s\n' "$*" >&2
  fi
}

status="${1:-}"
case "$status" in
  idle | running | waiting | done | exited) ;;
  *)
    debug "不支援的狀態：$status"
    exit 0
    ;;
esac

if [ -z "${HOME:-}" ]; then
  exit 0
fi
sock="$HOME/.cue/run/cue.sock"
# socket 不存在代表 Cue 沒在執行。
if [ ! -S "$sock" ]; then
  debug "找不到 $sock"
  exit 0
fi
if [ ! -x /usr/bin/nc ]; then
  exit 0
fi

tty_of() {
  ps -o tty= -p "$1" | tr -d ' '
}

# Hook 程序通常繼承 AI CLI 的控制終端機；沒有時改看 CLI 本身。送原始值，正規化由 Cue 處理。
tty="$(tty_of "$$")"
case "$tty" in
  '' | '??') tty="$(tty_of "$PPID")" ;;
esac
case "$tty" in
  '' | '??' | *[!A-Za-z0-9/]*)
    debug "取不到 tty"
    exit 0
    ;;
esac

# 從 Hook JSON 取第一個 "key": "value" 字串欄位；值只允許安全字元，避免組出的 JSON 被注入。
json_field() {
  local value
  value="$(printf '%s\n' "$input" |
    grep -o -E "\"$1\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" |
    head -n 1 |
    sed -E 's/^.*:[[:space:]]*"([^"]*)"$/\1/')"
  case "$value" in
    '' | *[!A-Za-z0-9._/~-]*) return ;;
  esac
  printf '%s' "$value"
}

input=""
session_id=""
transcript_path=""
if [ ! -t 0 ]; then
  # 讀到 EOF 為止；逾時或讀不到就略過這兩個欄位。
  IFS= read -r -t 1 -d '' input
  if [ -n "$input" ]; then
    session_id="$(json_field session_id)"
    transcript_path="$(json_field transcript_path)"
  fi
fi

json="{\"tty\":\"$tty\",\"status\":\"$status\""
if [ -n "$session_id" ]; then
  json="$json,\"cliSessionId\":\"$session_id\""
fi
if [ -n "$transcript_path" ]; then
  json="$json,\"transcriptPath\":\"$transcript_path\""
fi
json="$json}"

debug "送出 $json"
printf '%s\n' "$json" | /usr/bin/nc -U -w 1 "$sock"
exit 0
