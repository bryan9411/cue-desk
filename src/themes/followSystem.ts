// 跟隨系統深淺色：開啟時依 macOS 外觀提交「淺色時」或「深色時」指定的主題。
import { listen } from "@tauri-apps/api/event"
import {
  getSystemAppearance,
  getThemePrefs,
  setThemePrefs,
  SYSTEM_APPEARANCE_CHANGED,
  type SystemAppearance,
  type ThemePrefs,
} from "../ipc/api"
import { onThemeChanged } from "../ipc/events"
import { syncUnlisten } from "../ipc/unlisten"
import { useCue } from "../store/useCue"
import { commitTheme } from "./engine"
import { findTheme } from "./registry"

/** 跟隨失敗只是主題沒換，不影響任何功能，下次系統切換或設定變動時會再試一次。 */
function ignoreFollowError() {}

/** 系統外觀對應的主題 id；設定裡的主題已不存在時回到預設主題。 */
export function followedThemeId(prefs: Pick<ThemePrefs, "lightTheme" | "darkTheme">, appearance: SystemAppearance) {
  return findTheme(appearance === "dark" ? prefs.darkTheme : prefs.lightTheme).id
}

/** 訂閱 `system-appearance-changed`；回傳的函式取消訂閱。 */
export function onSystemAppearanceChanged(handler: (appearance: SystemAppearance) => void): () => void {
  let active = true
  function deliver(event: { payload: SystemAppearance }) {
    if (active) handler(event.payload)
  }
  const unlisten = syncUnlisten(listen<SystemAppearance>(SYSTEM_APPEARANCE_CHANGED, deliver), ignoreFollowError)
  return () => {
    active = false
    unlisten()
  }
}

/**
 * 啟動跟隨系統深淺色。只在主視窗執行，避免兩個視窗各自提交。
 * 開啟時，系統外觀改變、剛開啟或改了「淺色時」「深色時」，就提交對應的主題；
 * 開啟期間有人手動選了別的主題（選單、偏好設定、指令面板），就關閉跟隨並保留那套主題。
 * 回傳的 Promise 在依目前系統外觀套用主題之後才完成，啟動時先等它再繪製就不會先閃一下別的主題。
 */
export async function startFollowSystem(): Promise<() => void> {
  let appearance: SystemAppearance | null = null
  let prefs: ThemePrefs | null = null
  /**
   * 自己提交、還沒收到 `theme-changed` 的主題。系統在回音到達前又切換一次時，
   * 先到的那則回音會帶著上一套主題，靠這份清單才不會誤判成手動選擇。
   */
  const ownCommits: string[] = []

  /** 收到的主題變動若是自己提交的，從清單移除並回傳 `true`。 */
  function takeOwnCommit(themeId: string): boolean {
    const index = ownCommits.indexOf(themeId)
    if (index < 0) return false
    ownCommits.splice(0, index + 1)
    return true
  }

  function sync() {
    if (!prefs?.followSystem || appearance === null) return
    const target = followedThemeId(prefs, appearance)
    // 比對 store 而不是 prefs：提交後 store 立刻更新，prefs 要等回音才更新。
    if (useCue.getState().themeId === target) return
    ownCommits.push(target)
    commitTheme(target).catch(() => takeOwnCommit(target))
  }

  function isManualPick(prev: ThemePrefs | null, next: ThemePrefs): boolean {
    if (prev === null || next.theme === prev.theme) return false
    return !takeOwnCommit(next.theme)
  }

  function handleThemeChanged(next: ThemePrefs) {
    const manual = isManualPick(prefs, next)
    prefs = next
    if (!next.followSystem || appearance === null) return
    if (manual && next.theme !== followedThemeId(next, appearance)) {
      setThemePrefs({ followSystem: false }).catch(ignoreFollowError)
      return
    }
    sync()
  }

  function handleAppearanceChanged(next: SystemAppearance) {
    appearance = next
    sync()
  }

  // 先訂閱再取初始值；等待期間已收到事件時，事件較新，捨棄取回的值。
  const stopTheme = onThemeChanged(handleThemeChanged)
  const stopAppearance = onSystemAppearanceChanged(handleAppearanceChanged)
  const [initialAppearance, initialPrefs] = await Promise.all([
    getSystemAppearance().catch(() => null),
    getThemePrefs().catch(() => null),
  ])
  appearance ??= initialAppearance
  prefs ??= initialPrefs
  sync()

  return () => {
    stopTheme()
    stopAppearance()
  }
}
