// 主題的套用、預覽與提交。已提交的主題記在 store，預覽只改畫面、不寫設定。
import { getCurrentWindow } from "@tauri-apps/api/window"
import { getThemePrefs, setThemePrefs, type ThemePrefs } from "../ipc/api"
import { onThemeChanged } from "../ipc/events"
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

/** 設定失敗只影響紅黃綠燈、捲軸與原生選單的明暗，不影響主題本身。 */
function ignoreWindowThemeError() {}

/** 讓視窗外框跟隨主題明暗。 */
function setWindowAppearance(appearance: ThemeAppearance): void {
  getCurrentWindow().setTheme(appearance).catch(ignoreWindowThemeError)
}

function show(theme: ThemeDef): void {
  applyVars(theme)
  setWindowAppearance(theme.appearance)
}

/** 記為已提交並套用到畫面，不寫設定。 */
function adopt(theme: ThemeDef): void {
  useCue.getState().setThemeId(theme.id)
  show(theme)
}

/** 目前已提交的主題；引擎啟動前為預設主題。 */
function committedTheme(): ThemeDef {
  return findTheme(useCue.getState().themeId ?? DEFAULT_THEME_ID)
}

/** 暫時套用主題（例如游標停在選單項目上），不寫設定。 */
export function previewTheme(id: string): void {
  show(findTheme(id))
}

/** 結束預覽，還原為已提交的主題。 */
export function cancelPreview(): void {
  show(committedTheme())
}

/**
 * 套用並持久化主題。Rust 寫入後送出 `theme-changed`，其他視窗隨之切換。
 * 持久化失敗時以 `CueError` reject；畫面維持新主題，下次啟動回到原本的主題。
 */
export async function commitTheme(id: string): Promise<void> {
  const theme = findTheme(id)
  adopt(theme)
  await setThemePrefs({ theme: theme.id })
}

/**
 * 套用其他視窗提交的主題。與已提交的主題相同時不動畫面：
 * 自己提交後也會收到同一則事件，這時若正在預覽別的主題，不能被它蓋掉。
 */
export function applyThemePrefs(prefs: ThemePrefs): void {
  const theme = findTheme(prefs.theme)
  if (theme.id === useCue.getState().themeId) return
  adopt(theme)
}

/**
 * 啟動主題引擎：先訂閱 `theme-changed` 再取目前的偏好，兩者之間的變動不會遺漏。
 * 取不到偏好時維持預設主題（主題不影響任何功能，不另外顯示錯誤）。
 * 回傳的函式取消訂閱。
 */
export async function startThemeEngine(): Promise<() => void> {
  const stop = onThemeChanged(applyThemePrefs)
  const prefs = await getThemePrefs().catch(() => null)
  // 等待期間已收到事件時，事件較新，不再套用初始偏好。
  if (useCue.getState().themeId === null) adopt(findTheme(prefs?.theme ?? DEFAULT_THEME_ID))
  return stop
}
