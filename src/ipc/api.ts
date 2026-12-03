// 每個 Rust command 一個具型別的包裝函式；新增 command 時都加在這裡。
import { invoke } from "@tauri-apps/api/core"
import type { BackendInfo, CueError, Snapshot } from "../types"

/** 判斷是否為 Rust 端序列化的 `CueError`（`{ kind, message }`）。 */
export function isCueError(value: unknown): value is CueError {
  if (typeof value !== "object" || value === null) return false
  const v = value as Record<string, unknown>
  return typeof v.kind === "string" && typeof v.message === "string"
}

/** 把任何 rejection 轉成 `CueError`，方便統一顯示。 */
export function toCueError(value: unknown): CueError {
  if (isCueError(value)) return value
  if (value instanceof Error) return { kind: "unknown", message: value.message }
  if (typeof value === "string") return { kind: "unknown", message: value }
  return { kind: "unknown", message: "發生未知錯誤" }
}

/** 呼叫 command；失敗時一律以 `CueError` reject。 */
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args)
  } catch (e) {
    throw toCueError(e)
  }
}

/** 目前的完整狀態。 */
export function getSnapshot(): Promise<Snapshot> {
  return call<Snapshot>("get_snapshot")
}

/** 聚焦工作階段。 */
export function focusSession(id: string): Promise<void> {
  return call<void>("focus_session", { id })
}

/** 主題偏好；`followSystem` 開啟時依系統明暗改用 `lightTheme`／`darkTheme`。 */
export interface ThemePrefs {
  theme: string
  followSystem: boolean
  lightTheme: string
  darkTheme: string
  firstRunCardShown: boolean
  /** 外殼背景的不透明度（0.7～1.0）。實色主題一律不透明，但不改寫這個值。 */
  opacity: number
}

/** 主題偏好的部分更新，省略的欄位維持原值。不透明度另以 `setOpacity` 設定。 */
export type ThemePrefsPatch = Partial<Omit<ThemePrefs, "opacity">>

/** 主題偏好有變動時 Rust 送出的事件名稱，內容為完整的 `ThemePrefs`（提交的視窗自己也會收到）。 */
export const THEME_CHANGED = "theme-changed"

/** 目前的主題偏好。 */
export function getThemePrefs(): Promise<ThemePrefs> {
  return call<ThemePrefs>("get_theme_prefs")
}

/** 部分更新主題偏好並持久化，回傳更新後的完整偏好。id 格式不合法時以 `invalid_theme` reject。 */
export function setThemePrefs(patch: ThemePrefsPatch): Promise<ThemePrefs> {
  return call<ThemePrefs>("set_theme_prefs", { patch })
}

/** 記下首次啟動的外觀卡片已經出現過，之後不再顯示。 */
export async function markFirstRunCardShown(): Promise<void> {
  await setThemePrefs({ firstRunCardShown: true })
}

/** 設定外殼背景的不透明度並持久化（超出 0.7～1.0 時夾回），回傳更新後的完整偏好；有變動時送出 `theme-changed`。 */
export function setOpacity(value: number): Promise<ThemePrefs> {
  return call<ThemePrefs>("set_opacity", { value })
}

/** macOS 的深淺色外觀（不是主題的明暗）。 */
export type SystemAppearance = "light" | "dark"

/** 系統切換深淺色時 Rust 送出的事件名稱，內容為 `SystemAppearance`。 */
export const SYSTEM_APPEARANCE_CHANGED = "system-appearance-changed"

/** 目前的系統外觀。 */
export function getSystemAppearance(): Promise<SystemAppearance> {
  return call<SystemAppearance>("get_system_appearance")
}

/** 毛玻璃沒有生效的原因：目前是實色主題，或系統無法套用。 */
export type VibrancyOffReason = "solid_theme" | "unavailable"

export interface VibrancyStatus {
  active: boolean
  reason: VibrancyOffReason | null
}

/** 開啟或清除主視窗的毛玻璃，回傳是否生效與停用原因。 */
export function setVibrancy(enabled: boolean): Promise<VibrancyStatus> {
  return call<VibrancyStatus>("set_vibrancy", { enabled })
}

/** 匯入的配色，全部是 sRGB 的小寫 `#rrggbb`；`ansi` 固定 16 色（0–7 一般色、8–15 亮色）。 */
export interface CustomThemePalette {
  background: string
  foreground: string
  ansi: string[]
}

/** 「我的主題」中的一套主題；`name` 是使用者可改的名稱，一律當純文字顯示。 */
export interface CustomTheme {
  id: string
  name: string
  palette: CustomThemePalette
}

/** 自訂主題清單有變動時 Rust 送出的事件名稱，內容為完整清單（`CustomTheme[]`）。 */
export const CUSTOM_THEMES_CHANGED = "custom-themes-changed"

/** 所有自訂主題，依建立順序排列。 */
export function listCustomThemes(): Promise<CustomTheme[]> {
  return call<CustomTheme[]>("list_custom_themes")
}

/** 匯入 `.itermcolors`，名稱取檔名。檔案不合法時以 `theme_import_failed` reject，訊息說明原因。 */
export function importItermcolors(path: string): Promise<CustomTheme> {
  return call<CustomTheme>("import_itermcolors", { path })
}

/** 重新命名自訂主題。名稱空白、過長或含控制字元時以 `invalid_theme_name` reject。 */
export function renameCustomTheme(id: string, name: string): Promise<CustomTheme> {
  return call<CustomTheme>("rename_custom_theme", { id, name })
}

/** 刪除自訂主題；正在使用的話 Rust 先改回預設主題並送出 `theme-changed`。 */
export function deleteCustomTheme(id: string): Promise<void> {
  return call<void>("delete_custom_theme", { id })
}

/** 原生選單「顯示 › 主題」中的一個分組；沒有主題的分組不顯示。 */
export interface ThemeMenuSection {
  label: string
  themes: { id: string; name: string }[]
}

/** 以主題分組重建原生選單列，`current` 對應的主題打勾。id 格式不合法時以 `invalid_theme` reject。 */
export function rebuildMenu(sections: ThemeMenuSection[], current: string | null): Promise<void> {
  return call<void>("rebuild_menu", { sections, current })
}

/** 螢幕接上、拔除或排列改變時 Rust 送出的事件名稱，內容為螢幕數量。 */
export const SCREENS_CHANGED = "screens-changed"

/** 目前的螢幕數量。 */
export async function getScreenCount(): Promise<number> {
  const screens = await call<unknown[]>("get_screens")
  return screens.length
}

/** 並排終端：把最前面的終端機視窗移到 Cue 右側。終端機未執行時以 `app_not_running` reject。 */
export function arrangeBesideTerminal(): Promise<void> {
  return call<void>("arrange_beside_terminal")
}

/** 把工作階段送到螢幕 2 並聚焦；沒有 `preciseTabs` 時整個視窗一起移動。 */
export function sendToScreen2(sessionId: string): Promise<void> {
  return call<void>("send_to_screen2", { sessionId })
}

/** 把工作階段收回螢幕 1 並聚焦；沒有 `preciseTabs` 時整個視窗一起移動。 */
export function returnToScreen1(sessionId: string): Promise<void> {
  return call<void>("return_to_screen1", { sessionId })
}

/** 收攏視窗的結果。 */
export interface GatherOutcome {
  /** 實際收攏的視窗數。 */
  gatheredWindows: number
  /** 混裝了其他窗格而留在原位的視窗數。 */
  mixedWindows: number
}

/** 只把這個工作區的專屬視窗收攏到螢幕 1。 */
export function recallWorkspace(workspaceId: string): Promise<GatherOutcome> {
  return call<GatherOutcome>("recall_workspace", { workspaceId })
}

/** 把所有終端機視窗合併成一個視窗的分頁，回傳搬動的分頁數。需要 `preciseTabs`。 */
export function mergeAllTabs(): Promise<number> {
  return call<number>("merge_all_tabs")
}

/** 合併工作區分頁的結果。 */
export interface MergeTabsOutcome {
  /** 搬動的分頁數。 */
  movedTabs: number
  /** 混裝了其他窗格而留在原位的分頁數。 */
  mixedTabs: number
}

/** 只把這個工作區的分頁合併到同一個視窗，並放回螢幕 1。需要 `preciseTabs`。 */
export function mergeWorkspaceTabs(workspaceId: string): Promise<MergeTabsOutcome> {
  return call<MergeTabsOutcome>("merge_workspace_tabs", { workspaceId })
}

/** 無法合併分頁時的分頁整理：把所有工作區的專屬視窗收攏到螢幕 1。 */
export function tidyTabs(): Promise<GatherOutcome> {
  return call<GatherOutcome>("tidy_tabs")
}

/**
 * 與 iTerm2 API 的連線狀態。`disabled` 表示 iTerm2 未執行或不是目前使用的終端機，
 * `notEnabledInIterm` 表示使用者沒有在 iTerm2 開啟 Python API。
 */
export type Iterm2ApiStatus = "disabled" | "notEnabledInIterm" | "connecting" | "connected" | "unauthorized"

/** 與 iTerm2 API 的連線狀態有變動時 Rust 送出的事件名稱，內容為新的狀態。 */
export const ITERM2_API_STATUS_CHANGED = "iterm2-api-status"

/** 目前與 iTerm2 API 的連線狀態。 */
export function getIterm2ApiStatus(): Promise<Iterm2ApiStatus> {
  return call<Iterm2ApiStatus>("get_iterm2_api_status")
}

/** 主視窗型態：窄版只有側邊欄，寬版多一個編輯室舞台。 */
export type Layout = "narrow" | "wide"

/** 切到另一個型態，套用它保存的位置大小（沒有時用預設尺寸），回傳切換後的型態。 */
export function toggleLayout(): Promise<Layout> {
  return call<Layout>("toggle_layout")
}

/** 偏好設定視窗的分頁。 */
export type PrefsTab = "general" | "terminal" | "appearance" | "notifications" | "advanced"

/** 開啟偏好設定視窗；已開啟時聚焦，有指定分頁就切過去，沒指定時維持原本的分頁。 */
export function openPrefs(tab?: PrefsTab): Promise<void> {
  return call<void>("open_prefs", { tab: tab ?? null })
}

/** 主視窗與通知的開關：視窗置頂、通知音效與 macOS 通知。 */
export interface UiPrefs {
  alwaysOnTop: boolean
  soundEnabled: boolean
  notificationsEnabled: boolean
}

/** 開關有變動時 Rust 送出的事件名稱，內容為完整的 `UiPrefs`（修改的視窗自己也會收到）。 */
export const UI_PREFS_CHANGED = "ui-prefs-changed"

/** 目前的置頂、音效與通知開關。 */
export function getUiPrefs(): Promise<UiPrefs> {
  return call<UiPrefs>("get_ui_prefs")
}

/** 設定主視窗是否置頂並持久化，回傳更新後的開關。 */
export function setAlwaysOnTop(enabled: boolean): Promise<UiPrefs> {
  return call<UiPrefs>("set_always_on_top", { enabled })
}

/** 設定是否播放通知音效並持久化，回傳更新後的開關。 */
export function setSoundEnabled(enabled: boolean): Promise<UiPrefs> {
  return call<UiPrefs>("set_sound_enabled", { enabled })
}

/** 設定是否送出 macOS 通知並持久化，回傳更新後的開關。 */
export function setNotificationsEnabled(enabled: boolean): Promise<UiPrefs> {
  return call<UiPrefs>("set_notifications_enabled", { enabled })
}

/** 使用者選擇的終端機後端；`auto` 為有 iTerm2 用 iTerm2，否則用終端機。 */
export type TerminalBackendPref = "auto" | "iterm2" | "terminal"

/** 偏好設定視窗開啟時需要的設定。 */
export interface PrefsOverview {
  terminalBackend: TerminalBackendPref
  /** `null` 表示記住上次選擇。 */
  defaultOpenMode: OpenMode | null
  backend: BackendInfo
}

/** 偏好設定視窗開啟時取得的設定。 */
export function getPrefsOverview(): Promise<PrefsOverview> {
  return call<PrefsOverview>("get_prefs_overview")
}

/** 設定終端機後端並立即重新選擇與探索，回傳新後端的狀態；主視窗經由快照更新。 */
export function setTerminalBackend(backend: TerminalBackendPref): Promise<BackendInfo> {
  return call<BackendInfo>("set_terminal_backend", { backend })
}

/** 設定新工作階段的預設開啟方式；`null` 改回記住上次選擇。回傳更新後的值。 */
export function setDefaultOpenMode(mode: OpenMode | null): Promise<OpenMode | null> {
  return call<OpenMode | null>("set_default_open_mode", { mode })
}

/** Hook 腳本的絕對路徑；取不到使用者主目錄時為 `null`。 */
export function getHookScriptPath(): Promise<string | null> {
  return call<string | null>("get_hook_script_path")
}

/** 在 Finder 開啟 `~/.cue`（不存在時先建立）。 */
export function revealCueDir(): Promise<void> {
  return call<void>("reveal_cue_dir")
}

/** 加入工作區，回傳工作區 id（已存在時回傳既有的 id）。 */
export function addWorkspace(path: string): Promise<string> {
  return call<string>("add_workspace", { path })
}

/** 設定工作區收合狀態並持久化。 */
export function setWorkspaceCollapsed(id: string, collapsed: boolean): Promise<void> {
  return call<void>("set_workspace_collapsed", { id, collapsed })
}

/** 可以建立的工作階段類型；指令名稱由 Rust 端的固定列舉決定。 */
export type CreatableKind = "claude" | "gemini" | "zsh"

/** 建立工作階段的開啟方式。 */
export type OpenMode = "newWindow" | "newTab" | "aiTopZshBottom" | "aiLeftZshRight"

/** 就地補開 zsh 的位置。 */
export type SplitDirection = "right" | "below"

/** 在工作區建立工作階段，回傳新節點 id。後端不支援的開啟方式以 `unsupported` reject。 */
export function createSession(
  workspaceId: string,
  kind: CreatableKind,
  label: string | null,
  mode: OpenMode,
): Promise<string> {
  return call<string>("create_session", { workspaceId, kind, label, mode })
}

/** 在工作階段旁補開同工作區的 zsh；後端改開新視窗時回傳提示文字。 */
export function splitZsh(sessionId: string, direction: SplitDirection): Promise<string | null> {
  return call<string | null>("split_zsh", { sessionId, direction })
}

/** 重新命名工作階段；空字串清除標籤，回到預設名稱。 */
export function renameSession(id: string, label: string): Promise<void> {
  return call<void>("rename_session", { id, label })
}

/** 關閉工作階段；程式仍在執行時由終端機自己詢問。 */
export function closeSession(id: string): Promise<void> {
  return call<void>("close_session", { id })
}

/** 以未歸類工作階段的 cwd 加入工作區，回傳工作區 id。 */
export function setAsWorkspace(sessionId: string): Promise<string> {
  return call<string>("set_as_workspace", { sessionId })
}

/** 不再把這個工作階段列入未歸類區。 */
export function ignoreSession(sessionId: string): Promise<void> {
  return call<void>("ignore_session", { sessionId })
}

/** 從清單移除工作區，不刪除任何檔案。 */
export function removeWorkspace(id: string): Promise<void> {
  return call<void>("remove_workspace", { id })
}

/** 拖入路徑的分類結果。 */
export interface ClassifiedPaths {
  folders: string[]
  others: string[]
}

/** 由 Rust 判斷拖入的路徑哪些是資料夾。 */
export function classifyPaths(paths: string[]): Promise<ClassifiedPaths> {
  return call<ClassifiedPaths>("classify_paths", { paths })
}

/**
 * 把路徑跳脫後填入工作階段的輸入列，不送出 Enter。
 * 不符合派工條件時以 `dispatch_rejected` reject，`message` 為給使用者看的原因。
 */
export function dispatchFiles(sessionId: string, paths: string[]): Promise<void> {
  return call<void>("dispatch_files", { sessionId, paths })
}

/** 自動化權限目前是否被拒（最近一次終端機腳本因權限被拒而失敗，之後還沒有腳本成功）。 */
export function getAutomationDenied(): Promise<boolean> {
  return call<boolean>("get_automation_denied")
}

/** 開啟「系統設定 › 隱私權與安全性 › 自動化」。 */
export function openAutomationSettings(): Promise<void> {
  return call<void>("open_automation_settings")
}
