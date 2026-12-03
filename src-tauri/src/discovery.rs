//! 探索迴圈：每 2 秒探索一次終端機工作階段，合併進登錄，有變動時通知前端。
//!
//! - 連上 iTerm2 API 時，視窗與分頁的變動由事件觸發探索，探索腳本降為每 10 秒執行一次；
//!   前景程式與 cwd 沒有事件可用，仍每 2 秒更新。
//! - 每輪在 `spawn_blocking` 中執行（osascript、`ps` 都是阻塞呼叫）；一輪結束後才排下一輪，不重疊。
//! - 終端機未執行時不跑任何腳本（**不得為了輪詢把終端機開起來**），只移除先前的所有節點。
//! - 探索失敗（例如未取得自動化權限）時不合併，避免把所有節點誤判為已結束。
//! - 每輪結束時檢查自動化權限，有變動就通知前端顯示或收起權限橫幅。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager};
use tokio::time::{interval, MissedTickBehavior};

use crate::error::CueError;
use crate::iterm2_api;
use crate::model::DiscoveredSession;
use crate::notify;
use crate::osascript;
use crate::process::{self, Foreground};
use crate::registry::SessionNode;
use crate::state::{lock, workspace_roots, AppState};
use crate::terminal::TerminalBackend;

/// 輪詢間隔。
pub const POLL_INTERVAL: Duration = Duration::from_secs(2);
/// 連上 iTerm2 API 時，重新執行探索腳本的間隔。
const LAYOUT_SYNC_INTERVAL: Duration = Duration::from_secs(10);
/// 單輪超過此耗時時記錄警告，作為調整輪詢間隔的依據。
const SLOW_ROUND: Duration = Duration::from_secs(1);
/// 快照有變動時送給前端的事件。
pub const SESSIONS_UPDATED: &str = "sessions-updated";
/// 腳本因自動化權限被拒而失敗時送出的事件（沒有內容）。
pub const AUTOMATION_DENIED: &str = "automation-denied";
/// 權限被拒之後有腳本成功執行時送出的事件（沒有內容）。
pub const AUTOMATION_GRANTED: &str = "automation-granted";

/// 最後一次通知前端的權限狀態；與目前狀態相同時不重送。
static NOTIFIED_DENIED: AtomicBool = AtomicBool::new(false);

/// 只在開發版輸出的除錯紀錄。
macro_rules! debug_log {
    ($($arg:tt)*) => {
        if cfg!(debug_assertions) {
            eprintln!($($arg)*);
        }
    };
}

/// 啟動背景探索迴圈。需在 `AppState` 註冊之後呼叫。
pub fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(run_loop(app));
}

async fn run_loop(app: AppHandle) {
    let mut ticker = interval(POLL_INTERVAL);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut last_error: Option<CueError> = None;
    let mut layout: Option<Layout> = None;
    let mut was_triggered = false;

    loop {
        let triggered = {
            let state = app.state::<AppState>();
            tokio::select! {
                _ = ticker.tick() => false,
                _ = state.discovery_trigger.notified() => true,
            }
        };
        // 剛變動時腳本可能還取不到完整資料，下一輪也重新取得。
        let reusable = layout.take().filter(|l| {
            !triggered && !was_triggered && iterm2_api::is_connected() && l.taken_at.elapsed() < LAYOUT_SYNC_INTERVAL
        });
        was_triggered = triggered;

        let started = Instant::now();
        let handle = app.clone();
        let result =
            tauri::async_runtime::spawn_blocking(move || run_round(&handle.state::<AppState>(), reusable)).await;
        let elapsed = started.elapsed();

        match result {
            Ok(Ok((count, current))) => {
                layout = current;
                if let Some(e) = last_error.take() {
                    eprintln!("[cue] 探索已恢復（先前錯誤：{e}）");
                }
                debug_log!("[cue] 探索 {} ms，{count} 個工作階段", elapsed.as_millis());
            }
            Ok(Err(e)) => {
                // 同一個錯誤只記錄一次，避免每 2 秒洗版。
                if last_error.as_ref() != Some(&e) {
                    eprintln!("[cue] 探索失敗：{e}");
                }
                last_error = Some(e);
            }
            Err(e) => eprintln!("[cue] 探索工作異常結束：{e}"),
        }
        if elapsed > SLOW_ROUND {
            eprintln!("[cue] 探索耗時 {} ms，超過 1 秒", elapsed.as_millis());
        }

        publish(&app);
        // 從本輪結束起算下一輪，立即觸發的那輪也不會緊接著再跑一次。
        ticker.reset();
    }
}

/// 探索腳本取得的視窗、分頁與窗格。
struct Layout {
    backend: Arc<dyn TerminalBackend>,
    sessions: Vec<DiscoveredSession>,
    taken_at: Instant,
}

/// 終端機與程序資訊的一次取樣。
struct Sample {
    /// 終端機未執行時為 `None`。
    layout: Option<Layout>,
    foregrounds: HashMap<String, Foreground>,
    cwds: HashMap<i32, PathBuf>,
}

/// 取樣（不持有任何鎖）：探索終端機 → 一次 `ps` → 只對探索到的 tty 批次取 cwd。
/// `reusable` 屬於同一個後端時沿用，不執行探索腳本。
fn sample(backend: &Arc<dyn TerminalBackend>, reusable: Option<Layout>) -> Result<Sample, CueError> {
    if !backend.is_running() {
        return Ok(Sample { layout: None, foregrounds: HashMap::new(), cwds: HashMap::new() });
    }
    let layout = match reusable.filter(|l| Arc::ptr_eq(&l.backend, backend)) {
        Some(layout) => layout,
        None => Layout { backend: Arc::clone(backend), sessions: backend.discover()?, taken_at: Instant::now() },
    };
    let procs = process::snapshot()?;
    let mut foregrounds = process::foreground_by_tty(&procs);
    // 前景程式表只用來查詢探索到的 tty，不為其他 tty 產生工作階段。
    foregrounds.retain(|tty, _| layout.sessions.iter().any(|d| &d.tty == tty));
    let pids: Vec<i32> = foregrounds.values().map(|f| f.pid).collect();
    let cwds = process::cwds(&pids);
    Ok(Sample { layout: Some(layout), foregrounds, cwds })
}

/// 執行一輪探索並合併，回傳存活的工作階段數與這輪使用的版面。
fn run_round(state: &AppState, reusable: Option<Layout>) -> Result<(usize, Option<Layout>), CueError> {
    let backend = state.backend();
    let s = sample(&backend, reusable)?;

    let mut config = lock(&state.config);
    let roots = workspace_roots(&config);
    let mut registry = lock(&state.registry);
    // 取樣期間切換了後端：這輪是舊後端的結果，合併進已清空的登錄會讓舊節點又出現。
    // 直接丟掉，切換時已要求立即探索，下一輪會用新後端。
    if !Arc::ptr_eq(&backend, &state.backend()) {
        return Ok((registry.nodes().iter().filter(|n| n.alive).count(), None));
    }
    let discovered = s.layout.as_ref().map_or(&[][..], |l| &l.sessions);
    let outcome = registry.merge(discovered, &s.foregrounds, &s.cwds, &roots, &mut config);
    if outcome.config_changed {
        state.save_config(&config);
    }
    if outcome.nodes_changed && cfg!(debug_assertions) {
        log_summary(registry.nodes());
    }
    Ok((registry.nodes().iter().filter(|n| n.alive).count(), s.layout))
}

fn log_summary(nodes: &[SessionNode]) {
    eprintln!("[cue] 節點變動，共 {} 個：", nodes.len());
    for n in nodes {
        eprintln!(
            "[cue]   {} {} [{}] {:?} → {}",
            n.id,
            n.name(),
            n.location_hint,
            n.status,
            n.workspace_id.as_deref().unwrap_or("未歸類"),
        );
    }
}

/// 快照與上次送出的不同時才送出 `sessions-updated`；權限狀態有變動時另外送出對應事件，並同步 Dock 徽章。
/// 探索迴圈與會改變狀態的指令共用。
pub fn publish(app: &AppHandle) {
    publish_automation(app);
    // 等待中的分頁被關閉時徽章也要減少，不能只在 Hook 回報時更新。
    notify::update_dock_badge(app);
    let state = app.state::<AppState>();
    let snapshot = state.snapshot();
    let mut last = lock(&state.last_emitted);
    if last.as_ref() == Some(&snapshot) {
        return;
    }
    if let Err(e) = app.emit(SESSIONS_UPDATED, &snapshot) {
        eprintln!("[cue] 無法送出 {SESSIONS_UPDATED}：{e}");
        return;
    }
    *last = Some(snapshot);
}

fn publish_automation(app: &AppHandle) {
    let denied = osascript::automation_denied();
    if NOTIFIED_DENIED.swap(denied, Ordering::Relaxed) == denied {
        return;
    }
    let event = if denied { AUTOMATION_DENIED } else { AUTOMATION_GRANTED };
    if let Err(e) = app.emit(event, ()) {
        eprintln!("[cue] 無法送出 {event}：{e}");
        // 沒送出就當作沒通知過，下一輪再試。
        NOTIFIED_DENIED.store(!denied, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::SessionKey;
    use crate::terminal::Capabilities;
    use std::sync::atomic::AtomicUsize;

    #[derive(Default)]
    struct CountingBackend {
        discoveries: AtomicUsize,
    }

    impl TerminalBackend for CountingBackend {
        fn id(&self) -> &'static str {
            "counting"
        }
        fn capabilities(&self) -> Capabilities {
            Capabilities::default()
        }
        fn is_running(&self) -> bool {
            true
        }
        fn discover(&self) -> Result<Vec<DiscoveredSession>, CueError> {
            self.discoveries.fetch_add(1, Ordering::Relaxed);
            Ok(Vec::new())
        }
        fn focus(&self, _key: &SessionKey) -> Result<(), CueError> {
            Ok(())
        }
    }

    #[test]
    fn layout_is_reused_only_for_the_same_backend() {
        let first = Arc::new(CountingBackend::default());
        let second = Arc::new(CountingBackend::default());
        let first_dyn: Arc<dyn TerminalBackend> = first.clone();
        let second_dyn: Arc<dyn TerminalBackend> = second.clone();

        let layout = sample(&first_dyn, None).unwrap().layout;
        let layout = sample(&first_dyn, layout).unwrap().layout;
        assert_eq!(first.discoveries.load(Ordering::Relaxed), 1);

        sample(&second_dyn, layout).unwrap();
        assert_eq!(second.discoveries.load(Ordering::Relaxed), 1);
    }
}
