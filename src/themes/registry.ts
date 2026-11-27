import { DEFAULT_THEME_ID, STYLE_THEMES } from "./builtin"
import { CLASSIC_THEMES } from "./classic"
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

/** 依選單順序分組的所有主題；`custom` 為使用者匯入的主題，沒有時該組為空。 */
export function allThemes(custom: readonly ThemeDef[] = []): ThemeSection[] {
  const groups: [ThemeGroup, readonly ThemeDef[]][] = [
    ["style", STYLE_THEMES],
    ["classic", CLASSIC_THEMES],
    ["custom", custom],
  ]
  return groups.map(([group, themes]) => ({ group, label: GROUP_LABELS[group], themes }))
}

/**
 * 依 id 找主題。找不到時（例如設定檔裡的主題已被刪除）回到預設主題，
 * 呼叫端可以比較回傳的 `id` 得知是否發生回退。
 */
export function findTheme(id: string, custom: readonly ThemeDef[] = []): ThemeDef {
  const all = [...STYLE_THEMES, ...CLASSIC_THEMES, ...custom]
  return all.find((theme) => theme.id === id) ?? defaultTheme()
}

function defaultTheme(): ThemeDef {
  const found = STYLE_THEMES.find((theme) => theme.id === DEFAULT_THEME_ID)
  if (!found) throw new Error(`內建主題缺少預設主題 ${DEFAULT_THEME_ID}`)
  return found
}
