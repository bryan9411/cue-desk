//! 與 iTerm2 API 的常駐連線：視窗或分頁有變動時立即探索，斷線後重新申請憑證並重連。

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::net::UnixStream;
use tokio::time::{sleep, timeout, Instant};

use super::conn::{self, Connection, Credentials};
use super::proto::{EventKind, Request, Response, Subscribe};
use super::{TIMEOUT, UNEXPECTED};
use crate::error::CueError;
use crate::state::{lock, AppState};

/// 連線狀態有變動時送給前端的事件。
const STATUS_CHANGED: &str = "iterm2-api-status";
/// 確認 iTerm2 是否執行、是否已開啟 Python API 的間隔；只查詢本機狀態，不執行腳本。
const CHECK_INTERVAL: Duration = Duration::from_secs(5);
const MAX_RETRY_DELAY: Duration = Duration::from_secs(30);
/// 事件停止這麼久才探索。探索腳本在版面變動途中取值會漏掉整個視窗，連同使用者取的名稱一起刪除。
const SETTLE_TIME: Duration = Duration::from_millis(300);

static STATUS: Mutex<ApiStatus> = Mutex::new(ApiStatus::Disabled);

/// 是否已連上，可以搬動單一分頁並即時收到變動。
pub fn is_connected() -> bool {
    *lock(&STATUS) == ApiStatus::Connected
}

/// 目前的連線狀態。
#[tauri::command]
pub fn get_iterm2_api_status() -> ApiStatus {
    *lock(&STATUS)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ApiStatus {
    /// iTerm2 未執行，或不是目前使用的終端機。
    Disabled,
    /// 使用者沒有在 iTerm2 開啟 Python API。
    NotEnabledInIterm,
    Connecting,
    Connected,
    /// 沒有自動化權限，或 iTerm2 拒絕連線。
    Unauthorized,
}

/// 在背景維持連線。需在 `AppState` 註冊之後呼叫。
pub fn spawn(app: AppHandle) {
    let handle = app.clone();
    let is_used = move || {
        let backend = handle.state::<AppState>().backend();
        backend.id() == "iterm2" && backend.is_running()
    };
    let handle = app.clone();
    let on_status = move |status| {
        *lock(&STATUS) = status;
        // 能不能搬動單一分頁是快照的一部分，由探索送給前端。
        handle.state::<AppState>().trigger_discovery();
        if let Err(e) = handle.emit(STATUS_CHANGED, status) {
            eprintln!("[cue] 無法送出 {STATUS_CHANGED}：{e}");
        }
    };
    let on_layout_change = move || app.state::<AppState>().trigger_discovery();
    tauri::async_runtime::spawn(keep_connected(is_used, on_status, on_layout_change));
}

/// `is_used` 會阻塞；`on_status` 只在狀態變動時呼叫。
async fn keep_connected(
    is_used: impl Fn() -> bool + Clone + Send + 'static,
    on_status: impl Fn(ApiStatus),
    on_layout_change: impl Fn(),
) {
    let mut status = ApiStatus::Disabled;
    let mut report = |next| {
        // 重試期間維持「未授權」，避免畫面在兩種狀態間來回切換。
        let retrying = status == ApiStatus::Unauthorized && next == ApiStatus::Connecting;
        if status != next && !retrying {
            status = next;
            on_status(next);
        }
    };
    let mut failures = 0;

    loop {
        if !check(&is_used).await {
            report(ApiStatus::Disabled);
            sleep(CHECK_INTERVAL).await;
            continue;
        }
        // 先確認有人接聽才申請憑證。
        let Ok(stream) = conn::connect().await else {
            report(ApiStatus::NotEnabledInIterm);
            sleep(CHECK_INTERVAL).await;
            continue;
        };

        report(ApiStatus::Connecting);
        match authorize(stream).await {
            Ok(mut connection) => {
                report(ApiStatus::Connected);
                let connected_at = Instant::now();
                tokio::select! {
                    _ = watch_layout(&mut connection, &on_layout_change) => {}
                    _ = until_unused(&is_used) => {}
                }
                report(ApiStatus::Connecting);
                // 剛連上就斷線仍算失敗，避免不停重新申請憑證。
                if connected_at.elapsed() > MAX_RETRY_DELAY {
                    failures = 0;
                }
            }
            Err(e) => report(failure_status(&e)),
        }
        sleep(retry_delay(failures)).await;
        failures += 1;
    }
}

async fn authorize(stream: UnixStream) -> Result<Connection, CueError> {
    let credentials = tauri::async_runtime::spawn_blocking(Credentials::request)
        .await
        .map_err(|_| conn::REFUSED)??;
    let work = async {
        let mut connection = Connection::open(stream, credentials).await?;
        for kind in [EventKind::SessionOpened, EventKind::SessionClosed, EventKind::LayoutChanged] {
            subscribe(&mut connection, kind).await?;
        }
        Ok(connection)
    };
    timeout(TIMEOUT, work).await.map_err(|_| CueError::Timeout)?
}

async fn subscribe(connection: &mut Connection, kind: EventKind) -> Result<(), CueError> {
    let request = Subscribe { enable: Some(true), kind: Some(kind.into()) };
    match connection.send(Request::Subscribe(request)).await? {
        // 4 為先前已訂閱。
        Response::Subscribed(result) if matches!(result.status.unwrap_or_default(), 0 | 4) => Ok(()),
        _ => Err(UNEXPECTED),
    }
}

/// 連續的變動合併成一次通知；連線中斷時結束。
async fn watch_layout(connection: &mut Connection, on_layout_change: &impl Fn()) {
    while connection.next_event().await {
        while let Ok(true) = timeout(SETTLE_TIME, connection.next_event()).await {}
        on_layout_change();
    }
}

async fn check(is_used: &(impl Fn() -> bool + Clone + Send + 'static)) -> bool {
    tauri::async_runtime::spawn_blocking(is_used.clone()).await.unwrap_or(false)
}

async fn until_unused(is_used: &(impl Fn() -> bool + Clone + Send + 'static)) {
    while check(is_used).await {
        sleep(CHECK_INTERVAL).await;
    }
}

/// 逾時、iTerm2 剛結束等情況稍後會再試，視為仍在連線。
fn failure_status(error: &CueError) -> ApiStatus {
    if *error == CueError::AutomationDenied || *error == conn::REFUSED {
        ApiStatus::Unauthorized
    } else {
        ApiStatus::Connecting
    }
}

/// 1、2、4… 秒，最長 30 秒。
fn retry_delay(failures: u32) -> Duration {
    Duration::from_secs(2u64.saturating_pow(failures)).min(MAX_RETRY_DELAY)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::mpsc;

    #[test]
    fn retry_delay_doubles_up_to_limit() {
        assert_eq!([0, 1, 4, 5, 100].map(|n| retry_delay(n).as_secs()), [1, 2, 16, 30, 30]);
    }

    #[test]
    fn only_denied_connections_are_unauthorized() {
        assert_eq!(failure_status(&CueError::AutomationDenied), ApiStatus::Unauthorized);
        assert_eq!(failure_status(&conn::REFUSED), ApiStatus::Unauthorized);
        assert_eq!(failure_status(&CueError::Timeout), ApiStatus::Connecting);
        assert_eq!(failure_status(&CueError::AppNotRunning), ApiStatus::Connecting);
    }

    /// 本機手動：`cargo test -- --ignored iterm2_link_local --nocapture`
    /// 只連線，不動任何視窗；確認連上後不會馬上被 iTerm2 中斷。
    #[tokio::test]
    #[ignore = "需要執行中且已開啟 Python API 的 iTerm2"]
    async fn iterm2_link_local() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let link = keep_connected(|| true, move |status| tx.send(status).unwrap(), || {});
        assert!(timeout(Duration::from_secs(12), link).await.is_err());
        let mut statuses = Vec::new();
        while let Ok(status) = rx.try_recv() {
            statuses.push(status);
        }
        assert_eq!(statuses, [ApiStatus::Connecting, ApiStatus::Connected]);
    }

    /// 本機手動：`cargo test -- --ignored iterm2_events_local --nocapture`
    /// 開一個測試視窗再關閉它，確認 1 秒內各收到一次通知。
    #[tokio::test]
    #[ignore = "操作本機 iTerm2"]
    async fn iterm2_events_local() {
        use crate::shell::SessionKindToCreate;
        use crate::terminal::{iterm2::ITerm2Backend, CreateSpec, OpenMode, TerminalBackend};

        let (tx, mut changes) = mpsc::unbounded_channel();
        let (connected_tx, mut connected) = mpsc::unbounded_channel();
        tokio::spawn(keep_connected(
            || true,
            move |status| connected_tx.send(status).unwrap(),
            move || tx.send(()).unwrap(),
        ));
        while connected.recv().await != Some(ApiStatus::Connected) {}

        let spec = CreateSpec {
            workspace_path: std::env::temp_dir(),
            kind: SessionKindToCreate::Zsh,
            label: None,
            mode: OpenMode::NewWindow,
            target_window: None,
        };
        let second = Duration::from_secs(1);
        let created = tokio::task::spawn_blocking(move || ITerm2Backend::new().create(&spec)).await.unwrap().unwrap();
        let opened = timeout(second, changes.recv()).await;
        sleep(second).await;
        while changes.try_recv().is_ok() {}
        tokio::task::spawn_blocking(move || ITerm2Backend::new().close(&created.key)).await.unwrap().unwrap();
        let closed = timeout(second, changes.recv()).await;
        println!("開啟 {opened:?}；關閉 {closed:?}");
        assert!(opened.is_ok() && closed.is_ok());
    }
}
