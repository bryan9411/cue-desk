// 原生選單列與前端狀態的同步：主題變動時重建選單，選單點擊轉成前端操作。
import { useEffect } from "react"
import { rebuildMenu, toggleLayout, type ThemeMenuSection } from "../ipc/api"
import { onMenuAction, type MenuAction } from "../ipc/events"
import { useCue, type CueState } from "../store/useCue"
import { commitTheme } from "../themes/engine"
import { allThemes } from "../themes/registry"

/** 「顯示 › 主題」的分組，順序與名稱和其他主題挑選介面相同。 */
export function themeMenuSections(): ThemeMenuSection[] {
  return allThemes().map(({ label, themes }) => ({ label, themes: themes.map(({ id, name }) => ({ id, name })) }))
}

/** 以目前已提交的主題重建選單；失敗時只回報錯誤，選單維持原樣。 */
export function syncThemeMenu(): Promise<void> {
  const { themeId, reportError } = useCue.getState()
  return rebuildMenu(themeMenuSections(), themeId).catch(reportError)
}

/**
 * 點擊勾選項目時系統會自己切換勾選。選的是目前主題時主題不會變動，
 * 不會觸發重建，所以要主動重建一次，把勾選放回來。
 */
function selectTheme(id: string): void {
  const { themeId, reportError } = useCue.getState()
  if (id === themeId) {
    void syncThemeMenu()
    return
  }
  commitTheme(id).catch(reportError)
}

/** 處理轉給主視窗的選單點擊。 */
export function handleMenuAction(menu: MenuAction): void {
  switch (menu.action) {
    case "toggle-layout":
      toggleLayout().catch(useCue.getState().reportError)
      return
    case "command-palette":
      useCue.getState().openCommandPalette()
      return
    case "theme":
      selectTheme(menu.themeId)
      return
  }
}

/**
 * 已提交的主題換了（含其他視窗提交、跟隨系統切換），或我的主題有增刪、改名，就重建選單；預覽不算。
 */
function syncOnMenuChange(state: CueState, previous: CueState): void {
  const themeChanged = state.themeId !== previous.themeId
  const customChanged = state.customThemes !== previous.customThemes
  if (themeChanged || customChanged) void syncThemeMenu()
}

/** 在主視窗掛載一次：先依目前主題建好選單，再跟著主題、我的主題變動與選單點擊。 */
export function useNativeMenu(): void {
  useEffect(() => {
    void syncThemeMenu()
    const stopStore = useCue.subscribe(syncOnMenuChange)
    const stopMenu = onMenuAction(handleMenuAction)
    return () => {
      stopStore()
      stopMenu()
    }
  }, [])
}
