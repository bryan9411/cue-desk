import { listCustomThemes, type CustomTheme } from "../ipc/api"
import { onCustomThemesChanged } from "../ipc/events"
import { useCue } from "../store/useCue"
import { DEFAULT_THEME_ID, STYLE_THEMES } from "./builtin"
import { CLASSIC_THEMES } from "./classic"
import { deriveTheme } from "./derive"
import type { ThemeDef, ThemeGroup } from "./types"

/** 主題選單中的一個分組。 */
export interface ThemeSection {
  group: ThemeGroup
  label: string
  themes: readonly ThemeDef[]
}

const GROUP_LABELS: Record<ThemeGroup, string> = {
  style: "風格主題",
  classic: "經典配色",
  custom: "我的主題",
}

/** 上一次推導的來源清單與結果。清單只在 Rust 送來新清單時換掉，所以比對參照即可。 */
let derivedFrom: readonly CustomTheme[] | null = null
let derived: readonly ThemeDef[] = []

function deriveCustomTheme({ id, name, palette }: CustomTheme): ThemeDef[] {
  try {
    return [deriveTheme({ id, name, ...palette }, "custom")]
  } catch {
    // 配色不完整的主題無法顯示，略過它，不影響其他主題。
    return []
  }
}

/** 把「我的主題」推導成完整主題；預設取 store 裡的清單，同一份清單只推導一次。 */
export function customThemeDefs(themes: readonly CustomTheme[] = useCue.getState().customThemes): readonly ThemeDef[] {
  if (themes !== derivedFrom) {
    derived = themes.flatMap(deriveCustomTheme)
    derivedFrom = themes
  }
  return derived
}

/** 依選單順序分組的所有主題；`custom` 預設為 store 裡的「我的主題」，沒有時該組為空。 */
export function allThemes(custom: readonly ThemeDef[] = customThemeDefs()): ThemeSection[] {
  const groups: [ThemeGroup, readonly ThemeDef[]][] = [
    ["style", STYLE_THEMES],
    ["classic", CLASSIC_THEMES],
    ["custom", custom],
  ]
  return groups.map(([group, themes]) => ({ group, label: GROUP_LABELS[group], themes }))
}

/**
 * 依 id 找主題，預設也找「我的主題」。找不到時（例如設定檔裡的主題已被刪除）回到預設主題，
 * 呼叫端可以比較回傳的 `id` 得知是否發生回退。
 */
export function findTheme(id: string, custom: readonly ThemeDef[] = customThemeDefs()): ThemeDef {
  const all = [...STYLE_THEMES, ...CLASSIC_THEMES, ...custom]
  return all.find((theme) => theme.id === id) ?? defaultTheme()
}

function defaultTheme(): ThemeDef {
  const found = STYLE_THEMES.find((theme) => theme.id === DEFAULT_THEME_ID)
  if (!found) throw new Error(`內建主題缺少預設主題 ${DEFAULT_THEME_ID}`)
  return found
}

/**
 * 載入「我的主題」並跟著 `custom-themes-changed` 更新：先訂閱再取清單，兩者之間的變動不會遺漏。
 * 主題引擎要等它完成才啟動，否則設定檔裡的自訂主題 id 會因為找不到而被退回預設主題。
 * 取不到清單時維持空清單（只是少了我的主題，不另外顯示錯誤）。回傳的函式取消訂閱。
 */
export async function startCustomThemes(): Promise<() => void> {
  let received = false
  function handleChanged(themes: CustomTheme[]) {
    received = true
    useCue.getState().setCustomThemes(themes)
  }
  const stop = onCustomThemesChanged(handleChanged)
  const themes = await listCustomThemes().catch(() => null)
  // 等待期間已收到事件時，事件較新，捨棄取回的清單。
  if (!received && themes) useCue.getState().setCustomThemes(themes)
  return stop
}
