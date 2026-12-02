#!/usr/bin/env bash
# 驗證 cue-notify：不干擾 AI CLI（無輸出、exit 0、有逾時），並正確送出 Hook 訊息。
# 需要 python3（建立測試用 socket 伺服器）與 script（建立虛擬終端機，讓腳本取得 tty）。
set -u

cd "$(dirname "$0")/.."
NOTIFY="$PWD/src-tauri/resources/cue-notify.sh"
export NOTIFY

if ! command -v python3 >/dev/null; then
  echo "需要 python3" >&2
  exit 1
fi

# Unix socket 路徑長度上限約 104 字元，暫存目錄放在 /tmp 以縮短路徑。
WORK="$(mktemp -d /tmp/cue-notify-test.XXXXXX)"
export HOME="$WORK/home"
SOCK="$HOME/.cue/run/cue.sock"
mkdir -p "$HOME/.cue/run"
SERVER_PID=""

cleanup() {
  if [ -n "$SERVER_PID" ]; then
    kill -CONT "$SERVER_PID" 2>/dev/null
    kill "$SERVER_PID" 2>/dev/null
    wait "$SERVER_PID" 2>/dev/null
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

FAILED=0
pass() { printf '  ok    %s\n' "$1"; }
fail() {
  printf '  FAIL  %s\n' "$1"
  FAILED=1
}
check() {
  if eval "$2"; then pass "$1"; else fail "$1"; fi
}
le() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a <= b) }'; }
elapsed() { awk '/^real/ { print $2 }' "$1"; }

cat >"$WORK/server.py" <<'PY'
import socket, sys, time
path, mode = sys.argv[1], sys.argv[2]
s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
s.bind(path)
s.listen(8)
if mode == "stall":
    # 不 accept 也不回應，模擬卡住的 Cue。
    time.sleep(60)
else:
    s.settimeout(10)
    conn, _ = s.accept()
    conn.settimeout(5)
    data = b""
    while not data.endswith(b"\n"):
        chunk = conn.recv(4096)
        if not chunk:
            break
        data += chunk
    conn.close()
    with open(mode, "wb") as f:
        f.write(data)
PY

# start_server <stall|輸出檔>：在 $SOCK 啟動測試伺服器並等它 bind 完成。
start_server() {
  rm -f "$SOCK"
  python3 "$WORK/server.py" "$SOCK" "$1" &
  SERVER_PID=$!
  local i
  for i in $(seq 1 100); do
    [ -S "$SOCK" ] && return 0
    sleep 0.05
  done
  echo "測試伺服器沒有啟動" >&2
  exit 1
}

stop_server() {
  kill -CONT "$SERVER_PID" 2>/dev/null
  kill "$SERVER_PID" 2>/dev/null
  wait "$SERVER_PID" 2>/dev/null
  SERVER_PID=""
  rm -f "$SOCK"
}

# run_plain <輸出目錄> <status>：在目前環境（可能沒有 tty）執行，stdin 為 /dev/null。
run_plain() {
  mkdir -p "$1"
  /usr/bin/time -p -o "$1/time" /bin/bash "$NOTIFY" "$2" </dev/null >"$1/out" 2>"$1/err"
  echo $? >"$1/code"
}

# run_in_pty <輸出目錄> <status> [stdin 檔]：在虛擬終端機中執行，讓腳本取得 tty。
cat >"$WORK/in_pty.sh" <<'SH'
dir=$1 status=$2 input=${3:-/dev/null}
ps -o tty= -p $$ | tr -d ' ' >"$dir/tty"
/usr/bin/time -p -o "$dir/time" /bin/bash "$NOTIFY" "$status" <"$input" >"$dir/out" 2>"$dir/err"
echo $? >"$dir/code"
SH
run_in_pty() {
  mkdir -p "$1"
  script -q /dev/null /bin/bash "$WORK/in_pty.sh" "$@" </dev/null >/dev/null 2>&1
  case "$(cat "$1/tty" 2>/dev/null)" in
    ttys*) ;;
    *)
      echo "無法建立虛擬終端機，無法測試需要 tty 的情境" >&2
      exit 1
      ;;
  esac
}

silent_and_ok() {
  [ "$(cat "$1/code")" = 0 ] && [ ! -s "$1/out" ] && [ ! -s "$1/err" ]
}

echo "1. socket 不存在"
run_plain "$WORK/t1" waiting
check "exit 0 且 stdout、stderr 皆為空" "silent_and_ok '$WORK/t1'"
check "耗時 < 1 秒（$(elapsed "$WORK/t1/time")s）" "le $(elapsed "$WORK/t1/time") 0.99"
run_in_pty "$WORK/t1b" waiting
check "有 tty 時同樣靜默結束" "silent_and_ok '$WORK/t1b'"

echo "2. 非法 status（socket 存在且伺服器卡住）"
start_server stall
kill -STOP "$SERVER_PID"
run_in_pty "$WORK/t2" bogus
check "exit 0 且 stdout、stderr 皆為空" "silent_and_ok '$WORK/t2'"
check "立即結束，不連線（$(elapsed "$WORK/t2/time")s）" "le $(elapsed "$WORK/t2/time") 0.3"
run_in_pty "$WORK/t2b" ""
check "缺少 status 也立即結束" "silent_and_ok '$WORK/t2b' && le $(elapsed "$WORK/t2b/time") 0.3"

echo "3. 伺服器被 kill -STOP 暫停"
run_in_pty "$WORK/t3" waiting
check "exit 0 且 stdout、stderr 皆為空" "silent_and_ok '$WORK/t3'"
check "≤ 1.5 秒結束（$(elapsed "$WORK/t3/time")s）" "le $(elapsed "$WORK/t3/time") 1.5"
stop_server

echo "4. 由 stdin 的 Hook JSON 帶出欄位"
cat >"$WORK/hook.json" <<'JSON'
{
  "session_id": "abc-123_X.y",
  "transcript_path": "~/.claude/projects/-Users-u-code/abc-123.jsonl",
  "prompt": "請看 \"session_id\": \"evil\"",
  "hook_event_name": "UserPromptSubmit"
}
JSON
start_server "$WORK/t4.recv"
run_in_pty "$WORK/t4" running "$WORK/hook.json"
wait "$SERVER_PID"
SERVER_PID=""
tty4="$(cat "$WORK/t4/tty")"
expected4="{\"tty\":\"$tty4\",\"status\":\"running\",\"cliSessionId\":\"abc-123_X.y\",\"transcriptPath\":\"~/.claude/projects/-Users-u-code/abc-123.jsonl\"}"
check "exit 0 且 stdout、stderr 皆為空" "silent_and_ok '$WORK/t4'"
check "收到的訊息正確" "[ \"\$(cat '$WORK/t4.recv')\" = '$expected4' ]"

echo "5. 含不安全字元的欄位略過，其餘照送"
printf '%s' '{"session_id":"a\"b","transcript_path":"/Users/u/My Files/x.jsonl"}' >"$WORK/hook5.json"
start_server "$WORK/t5.recv"
run_in_pty "$WORK/t5" waiting "$WORK/hook5.json"
wait "$SERVER_PID"
SERVER_PID=""
expected5="{\"tty\":\"$(cat "$WORK/t5/tty")\",\"status\":\"waiting\"}"
check "exit 0 且 stdout、stderr 皆為空" "silent_and_ok '$WORK/t5'"
check "只送 tty 與 status" "[ \"\$(cat '$WORK/t5.recv')\" = '$expected5' ]"
rm -f "$SOCK"

if [ "$FAILED" != 0 ]; then
  echo "cue-notify 測試失敗" >&2
  exit 1
fi
echo "cue-notify 測試全部通過"
