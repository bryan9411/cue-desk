//! Hook 訊息格式與驗證。
//!
//! 每次連線一行 JSON：`{"tty":"ttys003","status":"waiting"}`，可附帶 `cliSessionId`、`transcriptPath`。
//! 任何不合法的內容一律丟棄，不回應錯誤（送出端是 Hook 腳本，不會處理回應）。

use serde::Deserialize;

use crate::model::{normalize_tty, Status};
use crate::registry::HookExtra;

/// 收到的原始訊息。未知欄位忽略，讓較新的腳本也能送給較舊的 Cue。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookMessage {
    pub tty: String,
    pub status: String,
    #[serde(default)]
    pub cli_session_id: Option<String>,
    #[serde(default)]
    pub transcript_path: Option<String>,
}

/// 驗證通過、可套用到登錄的更新。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HookUpdate {
    /// 已正規化的 tty（`ttysNNN`）。
    pub tty: String,
    pub status: Status,
    pub extra: HookExtra,
}

/// 解析一行訊息；JSON 格式錯誤、缺欄位、狀態不在五種之內或 tty 不合法時回傳 `None`。
pub fn parse(line: &[u8]) -> Option<HookUpdate> {
    let message: HookMessage = serde_json::from_slice(line).ok()?;
    // 白名單格式同時擋掉 `??`、空字串與任何夾帶其他字元的值。
    let tty = normalize_tty(&message.tty)?;
    let status = parse_status(&message.status)?;
    Some(HookUpdate {
        tty,
        status,
        extra: HookExtra { cli_session_id: message.cli_session_id, transcript_path: message.transcript_path },
    })
}

fn parse_status(raw: &str) -> Option<Status> {
    match raw {
        "idle" => Some(Status::Idle),
        "running" => Some(Status::Running),
        "waiting" => Some(Status::Waiting),
        "done" => Some(Status::Done),
        "exited" => Some(Status::Exited),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_message_with_optional_fields() {
        let line = br#"{"tty":"ttys003","status":"waiting","cliSessionId":"abc-1","transcriptPath":"/t/x.jsonl"}"#;
        let update = parse(line).unwrap();
        assert_eq!(update.tty, "ttys003");
        assert_eq!(update.status, Status::Waiting);
        assert_eq!(update.extra.cli_session_id.as_deref(), Some("abc-1"));
        assert_eq!(update.extra.transcript_path.as_deref(), Some("/t/x.jsonl"));
    }

    #[test]
    fn optional_fields_may_be_missing() {
        let update = parse(br#"{"tty":"ttys000","status":"done"}"#).unwrap();
        assert_eq!(update.status, Status::Done);
        assert_eq!(update.extra, HookExtra::default());
    }

    #[test]
    fn accepts_trailing_newline_and_unknown_fields() {
        assert!(parse(b"{\"tty\":\"ttys1\",\"status\":\"idle\",\"future\":1}\n").is_some());
    }

    #[test]
    fn all_five_statuses_are_accepted() {
        for s in ["idle", "running", "waiting", "done", "exited"] {
            let line = format!(r#"{{"tty":"ttys001","status":"{s}"}}"#);
            assert!(parse(line.as_bytes()).is_some(), "{s}");
        }
    }

    #[test]
    fn rejects_unknown_status() {
        for s in ["", "Waiting", "busy", " running"] {
            let line = format!(r#"{{"tty":"ttys001","status":"{s}"}}"#);
            assert!(parse(line.as_bytes()).is_none(), "{s:?}");
        }
    }

    #[test]
    fn rejects_missing_fields_and_malformed_json() {
        assert!(parse(br#"{"status":"running"}"#).is_none());
        assert!(parse(br#"{"tty":"ttys001"}"#).is_none());
        assert!(parse(br#"{"tty":1,"status":"running"}"#).is_none());
        assert!(parse(b"not json").is_none());
        assert!(parse(b"").is_none());
    }

    #[test]
    fn dev_prefix_and_bare_tty_are_the_same() {
        let a = parse(br#"{"tty":"/dev/ttys000","status":"running"}"#).unwrap();
        let b = parse(br#"{"tty":"ttys000","status":"running"}"#).unwrap();
        assert_eq!(a, b);
    }

    #[test]
    fn rejects_ttys_without_a_terminal_or_in_other_formats() {
        for tty in ["??", "", "console", "ttys", "ttysabc", "pts/0", "ttys001;rm", "/dev/../ttys001"] {
            let line = serde_json::json!({ "tty": tty, "status": "running" }).to_string();
            assert!(parse(line.as_bytes()).is_none(), "{tty:?}");
        }
    }
}
