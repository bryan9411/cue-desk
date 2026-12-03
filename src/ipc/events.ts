// Rust 端事件的訂閱與取消。
import { listen } from "@tauri-apps/api/event"
import type { BranchChange, CueError, Snapshot, StatusUpdate } from "../types"
import {
  CUSTOM_THEMES_CHANGED,
  getAutomationDenied,
  getIterm2ApiStatus,
  getScreenCount,
  getSnapshot,
  getUiPrefs,
  ITERM2_API_STATUS_CHANGED,
  SCREENS_CHANGED,
  THEME_CHANGED,
  toCueError,
  UI_PREFS_CHANGED,
  type CustomTheme,
  type Iterm2ApiStatus,
  type PrefsTab,
  type ThemePrefs,
  type UiPrefs,
} from "./api"
import { syncUnlisten } from "./unlisten"

/** 快照有變動時 Rust 送出的事件名稱，內容為完整快照。 */
export const SESSIONS_UPDATED = "sessions-updated"
/** 工作區分支變動時 Rust 送出的事件名稱，內容只有該工作區的分支。 */
export const GIT_BRANCH_CHANGED = "git-branch-changed"
/** 單一工作階段狀態變動時 Rust 送出的事件名稱，內容只有該工作階段的新狀態。 */
export const SESSION_STATUS_UPDATE = "session-status-update"
/** 原生選單的自訂項目被點擊時 Rust 送給主視窗的事件名稱。 */
export const MENU_ACTION = "menu-action"
/** 偏好設定視窗已開啟時，再次要求開啟會送給它的事件名稱，內容為要切換到的分頁。 */
export const PREFS_TAB = "prefs-tab"
/** 終端機腳本因自動化權限被拒而失敗時 Rust 送出的事件名稱（沒有內容）。 */
export const AUTOMATION_DENIED = "automation-denied"
/** 權限被拒之後有終端機腳本成功執行時 Rust 送出的事件名稱（沒有內容）。 */
export const AUTOMATION_GRANTED = "automation-granted"

/** 原生選單的動作；內建項目（拷貝、結束等）由系統處理，偏好設定由 Rust 直接開視窗，都不會送來。 */
export type MenuAction =
  { action: "toggle-layout" } | { action: "command-palette" } | { action: "theme"; themeId: string }

/** 訂閱 `sessions-updated`；回傳的函式可在任何時候呼叫以取消（含訂閱尚未完成時）。 */
export function onSessionsUpdated(handler: (snapshot: Snapshot) => void): () => void {
  return subscribe(SESSIONS_UPDATED, handler)
}

/**
 * 訂閱 `git-branch-changed`；取消方式同 `onSessionsUpdated`。
 * 與快照的先後順序可能交錯，被較舊的快照蓋掉時，Rust 下一次送出的快照會帶回正確分支。
 */
export function onBranchChanged(handler: (change: BranchChange) => void): () => void {
  return subscribe(GIT_BRANCH_CHANGED, handler)
}

/**
 * 訂閱 `session-status-update`；取消方式同 `onSessionsUpdated`。
 * 狀態變動不會另外送完整快照，只靠這個事件更新燈號。
 */
export function onStatusUpdate(handler: (update: StatusUpdate) => void): () => void {
  return subscribe(SESSION_STATUS_UPDATE, handler)
}

/** 訂閱 `theme-changed`（任何視窗提交主題後送出，提交的視窗自己也會收到）；取消方式同 `onSessionsUpdated`。 */
export function onThemeChanged(handler: (prefs: ThemePrefs) => void): () => void {
  return subscribe(THEME_CHANGED, handler)
}

/** 訂閱 `custom-themes-changed`（匯入、重新命名或刪除自訂主題後送出）；取消方式同 `onSessionsUpdated`。 */
export function onCustomThemesChanged(handler: (themes: CustomTheme[]) => void): () => void {
  return subscribe(CUSTOM_THEMES_CHANGED, handler)
}

/** 訂閱置頂、音效與通知開關，並取得目前的開關。 */
export function subscribeUiPrefs(onChange: (prefs: UiPrefs) => void, onError: (error: CueError) => void): () => void {
  return subscribeWithInitial((handler) => subscribe(UI_PREFS_CHANGED, handler), getUiPrefs, onChange, onError)
}

/** 訂閱螢幕數量，並取得目前的數量。 */
export function subscribeScreenCount(
  onChange: (count: number) => void,
  onError: (error: CueError) => void,
): () => void {
  return subscribeWithInitial((handler) => subscribe(SCREENS_CHANGED, handler), getScreenCount, onChange, onError)
}

/** 訂閱 `menu-action`；取消方式同 `onSessionsUpdated`。 */
export function onMenuAction(handler: (action: MenuAction) => void): () => void {
  return subscribe(MENU_ACTION, handler)
}

/** 訂閱 `prefs-tab`（只送給偏好設定視窗）；取消方式同 `onSessionsUpdated`。 */
export function onPrefsTab(handler: (tab: PrefsTab) => void): () => void {
  return subscribe(PREFS_TAB, handler)
}

/** 訂閱失敗時沒有可做的補救；初始快照仍會載入。 */
function ignoreSubscribeError() {}

/** 取不到目前狀態時維持預設值，之後的事件仍會帶回正確狀態。 */
function ignoreInitialStatusError() {}

function subscribe<T>(name: string, handler: (payload: T) => void): () => void {
  // 取消後、底層監聽真正移除前仍可能收到事件，這段期間的事件要丟掉。
  let active = true
  function deliver(event: { payload: T }) {
    if (active) handler(event.payload)
  }
  const unlisten = syncUnlisten(listen<T>(name, deliver), ignoreSubscribeError)
  return () => {
    active = false
    unlisten()
  }
}

/**
 * 先訂閱變動再取目前的值，兩者之間的變動不會遺漏。
 * 若目前的值回來之前已收到變動，變動較新，捨棄取回的值。
 */
function subscribeWithInitial<T>(
  subscribeChanges: (handler: (value: T) => void) => () => void,
  getInitial: () => Promise<T>,
  onChange: (value: T) => void,
  onError: (error: CueError) => void,
): () => void {
  let cancelled = false
  let receivedChange = false
  const stop = subscribeChanges((value) => {
    receivedChange = true
    onChange(value)
  })
  getInitial()
    .then((value) => {
      if (!cancelled && !receivedChange) onChange(value)
    })
    .catch((e: unknown) => {
      if (!cancelled) onError(toCueError(e))
    })
  return () => {
    cancelled = true
    stop()
  }
}

/** 訂閱快照，並取得初始快照。 */
export function subscribeSnapshots(
  onSnapshot: (snapshot: Snapshot) => void,
  onError: (error: CueError) => void,
): () => void {
  return subscribeWithInitial(onSessionsUpdated, getSnapshot, onSnapshot, onError)
}

/** 訂閱自動化權限是否被拒的兩個事件。 */
function onAutomationChanged(handler: (denied: boolean) => void): () => void {
  const stopDenied = subscribe(AUTOMATION_DENIED, () => handler(true))
  const stopGranted = subscribe(AUTOMATION_GRANTED, () => handler(false))
  return () => {
    stopDenied()
    stopGranted()
  }
}

/** 訂閱自動化權限是否被拒，並取得目前狀態。 */
export function subscribeAutomation(onChange: (denied: boolean) => void): () => void {
  return subscribeWithInitial(onAutomationChanged, getAutomationDenied, onChange, ignoreInitialStatusError)
}

/** 訂閱與 iTerm2 API 的連線狀態，並取得目前狀態。 */
export function subscribeIterm2ApiStatus(onChange: (status: Iterm2ApiStatus) => void): () => void {
  return subscribeWithInitial(
    (handler) => subscribe(ITERM2_API_STATUS_CHANGED, handler),
    getIterm2ApiStatus,
    onChange,
    ignoreInitialStatusError,
  )
}
