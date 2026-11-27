// 主題的套用、預覽與提交。已提交的主題記在 store，預覽只改畫面、不寫設定。
import { emit, listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import type { CSSProperties } from "react"
import { getThemePrefs, setThemePrefs, setVibrancy, type ThemePrefs, type VibrancyStatus } from "../ipc/api"
import { onThemeChanged } from "../ipc/events"
import { syncUnlisten } from "../ipc/unlisten"
import { useCue } from "../store/useCue"
import { DEFAULT_THEME_ID } from "./builtin"
import { findTheme } from "./registry"
import { CHARACTER_VAR_KEYS, type CharacterVarKey, type ThemeAppearance, type ThemeDef } from "./types"

/** 主題沒有指定角色色板時的對應。 */
const CHARACTER_FALLBACKS: Record<CharacterVarKey, string> = {
  "--char-ink": "var(--text-primary)",
  "--char-fill": "var(--accent)",
  "--char-fill-2": "var(--bg-selected)",
  "--char-paper": "var(--bg-surface)",
}

/** 只有主視窗是透明視窗、底下鋪著毛玻璃；其他視窗的背景一律不透明。 */
const MAIN_WINDOW_LABEL = "main"
const OPAQUE = 1

/** 使用者設定的背景不透明度。實色主題或無法套用毛玻璃時畫面改用不透明，但保留這個值。 */
let savedOpacity = OPAQUE
/** 系統無法套用毛玻璃時為 `false`：半透明背景底下會直接露出沒有模糊的桌面，所以改回不透明。 */
let vibrancyAvailable = true
/** 畫面上正在顯示的主題（含預覽中的），不透明度或毛玻璃狀態改變時用它重畫背景。 */
let shownTheme: ThemeDef | null = null
/** 畫面上的預覽是哪個視窗發起的（視窗 label）；沒有預覽時為 `null`。 */
let previewSource: string | null = null

/**
 * 預覽在視窗間同步的事件名稱。`id` 為 `null` 表示結束預覽。
 * 送出的視窗自己也會收到，所以帶上 `source`，收到自己的事件時略過。
 */
export const THEME_PREVIEW = "theme-preview"

export interface ThemePreviewEvent {
  id: string | null
  source: string
}

/** 主題要寫入的所有變數，含補上的角色色板。 */
export function resolveVars(theme: ThemeDef): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const [key, value] of Object.entries(theme.vars)) {
    if (value !== undefined) vars[key] = value
  }
  for (const key of CHARACTER_VAR_KEYS) vars[key] ??= CHARACTER_FALLBACKS[key]
  return vars
}

/**
 * 把主題變數寫到 `<html>` 的 inline style。透過 CSSOM 寫入，不受 CSP 的 `style-src` 限制。
 * 每套主題都定義同一組變數，所以直接覆寫即可，不需要先清掉上一套。
 */
export function applyVars(theme: ThemeDef, root: HTMLElement = document.documentElement): void {
  for (const [key, value] of Object.entries(resolveVars(theme))) root.style.setProperty(key, value)
}

/**
 * 把主題變數設在單一元素上（例如主題縮圖），只影響它和它的子元素。
 * 以 React 的 `style` 寫入，同樣走 CSSOM，不受 CSP 限制。
 */
export function scopedThemeStyle(theme: ThemeDef): CSSProperties {
  return resolveVars(theme) as CSSProperties
}

/** 外殼背景實際使用的變數：把主題底色依不透明度與透明混合。 */
export function backgroundVars(opacity: number): Record<string, string> {
  const percent = `${Math.round(opacity * 100)}%`
  return {
    "--bg-base-effective": `color-mix(in srgb, var(--bg-base) ${percent}, transparent)`,
    "--bg-sidebar-effective": `color-mix(in srgb, var(--bg-sidebar) ${percent}, transparent)`,
  }
}

function windowLabel(): string {
  return getCurrentWindow().label
}

function isMainWindow(): boolean {
  return windowLabel() === MAIN_WINDOW_LABEL
}

/** 這套主題在目前視窗實際使用的不透明度。 */
function effectiveOpacity(theme: ThemeDef): number {
  if (!theme.vibrancy || !vibrancyAvailable || !isMainWindow()) return OPAQUE
  return savedOpacity
}

function applyBackground(theme: ThemeDef, root: HTMLElement = document.documentElement): void {
  for (const [key, value] of Object.entries(backgroundVars(effectiveOpacity(theme)))) root.style.setProperty(key, value)
}

function redrawBackground(): void {
  if (shownTheme) applyBackground(shownTheme)
}

/** 毛玻璃是否可用只在結果明確時更新；實色主題的停用不代表系統能不能套用。 */
function handleVibrancyStatus(status: VibrancyStatus): void {
  let available = vibrancyAvailable
  if (status.active) available = true
  else if (status.reason === "unavailable") available = false
  if (available === vibrancyAvailable) return
  vibrancyAvailable = available
  redrawBackground()
}

/** 呼叫失敗時無從得知毛玻璃是否生效，當作無法套用，背景維持不透明。 */
function handleVibrancyError(): void {
  handleVibrancyStatus({ active: false, reason: "unavailable" })
}

/** 讓主視窗的毛玻璃跟隨主題：實色風格的主題清除毛玻璃。 */
function syncVibrancy(theme: ThemeDef): void {
  if (!isMainWindow()) return
  setVibrancy(theme.vibrancy).then(handleVibrancyStatus, handleVibrancyError)
}

/** 設定失敗只影響紅黃綠燈、捲軸與原生選單的明暗，不影響主題本身。 */
function ignoreWindowThemeError() {}

/** 讓視窗外框跟隨主題明暗。 */
function setWindowAppearance(appearance: ThemeAppearance): void {
  getCurrentWindow().setTheme(appearance).catch(ignoreWindowThemeError)
}

function show(theme: ThemeDef): void {
  shownTheme = theme
  applyVars(theme)
  applyBackground(theme)
  setWindowAppearance(theme.appearance)
  syncVibrancy(theme)
}

/** 記為已提交並套用到畫面，不寫設定。已提交的主題取代任何預覽。 */
function adopt(theme: ThemeDef): void {
  previewSource = null
  useCue.getState().setThemeId(theme.id)
  show(theme)
}

/** 目前已提交的主題；引擎啟動前為預設主題。 */
function committedTheme(): ThemeDef {
  return findTheme(useCue.getState().themeId ?? DEFAULT_THEME_ID)
}

/** 預覽只影響畫面，其他視窗沒跟上也不影響任何功能，所以送不出去時不處理。 */
function ignorePreviewSyncError() {}

function broadcastPreview(id: string | null): void {
  const payload: ThemePreviewEvent = { id, source: windowLabel() }
  emit(THEME_PREVIEW, payload).catch(ignorePreviewSyncError)
}

/**
 * 套用其他視窗的預覽。結束預覽只在畫面上的預覽正是那個視窗發起的時候才還原，
 * 不會蓋掉這個視窗自己正在進行的預覽。
 */
function handleRemotePreview({ id, source }: ThemePreviewEvent): void {
  if (source === windowLabel()) return
  if (id !== null) {
    previewSource = source
    show(findTheme(id))
    return
  }
  if (previewSource !== source) return
  previewSource = null
  show(committedTheme())
}

/** 暫時套用主題（例如游標停在主題卡片上），不寫設定；其他視窗同步預覽。 */
export function previewTheme(id: string): void {
  previewSource = windowLabel()
  show(findTheme(id))
  broadcastPreview(id)
}

/** 結束預覽，還原為已提交的主題。沒有預覽時不做任何事。 */
export function cancelPreview(): void {
  if (previewSource === null) return
  const ownPreview = previewSource === windowLabel()
  previewSource = null
  show(committedTheme())
  if (ownPreview) broadcastPreview(null)
}

/**
 * 套用並持久化主題。Rust 寫入後送出 `theme-changed`，其他視窗隨之切換。
 * 持久化失敗時以 `CueError` reject；畫面維持新主題，下次啟動回到原本的主題。
 *
 * 正在預覽時先把其他視窗的預覽換成這套：提交的若正是目前的主題，Rust 不會送出 `theme-changed`，
 * 其他視窗就會一直停在先前預覽的主題。
 */
export async function commitTheme(id: string): Promise<void> {
  const theme = findTheme(id)
  const wasPreviewing = previewSource === windowLabel()
  adopt(theme)
  if (wasPreviewing) broadcastPreview(theme.id)
  await setThemePrefs({ theme: theme.id })
}

/**
 * 套用其他視窗提交的主題與不透明度。主題與已提交的相同時不動畫面：
 * 自己提交後也會收到同一則事件，這時若正在預覽別的主題，不能被它蓋掉。
 * 不透明度變動只重畫背景，預覽中的主題維持不變。
 */
export function applyThemePrefs(prefs: ThemePrefs): void {
  if (prefs.opacity !== savedOpacity) {
    savedOpacity = prefs.opacity
    redrawBackground()
  }
  const theme = findTheme(prefs.theme)
  if (theme.id === useCue.getState().themeId) return
  adopt(theme)
}

/** 收到的預覽事件交給 `handleRemotePreview`。 */
function deliverRemotePreview(event: { payload: ThemePreviewEvent }): void {
  handleRemotePreview(event.payload)
}

/**
 * 啟動主題引擎：先訂閱 `theme-changed` 再取目前的偏好，兩者之間的變動不會遺漏。
 * 取不到偏好時維持預設主題（主題不影響任何功能，不另外顯示錯誤）。
 * 回傳的函式取消訂閱。
 */
export async function startThemeEngine(): Promise<() => void> {
  const stopThemeChanged = onThemeChanged(applyThemePrefs)
  const stopPreview = syncUnlisten(listen(THEME_PREVIEW, deliverRemotePreview), ignorePreviewSyncError)
  function stop() {
    stopThemeChanged()
    stopPreview()
  }
  const prefs = await getThemePrefs().catch(() => null)
  // 等待期間已收到事件時，事件較新，不再套用初始偏好。
  if (useCue.getState().themeId === null) {
    savedOpacity = prefs?.opacity ?? OPAQUE
    adopt(findTheme(prefs?.theme ?? DEFAULT_THEME_ID))
  }
  return stop
}
