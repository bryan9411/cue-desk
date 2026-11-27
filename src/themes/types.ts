/**
 * 每個主題都必須定義的 CSS Variables。元件只讀這些變數，不寫任何硬編碼的顏色、字型或圓角。
 *
 * 值的格式：
 * - `--texture`、`--header-rule` 是 `background-image` 值（漸層或 `none`），標題列分隔的高度另由 `--header-rule-height` 決定。
 * - `--selected-outline` 是 `box-shadow` 值（例如 `inset 0 0 0 2px …`），沒有內框時為 `none`。
 * - `--ws-name-font` 等值可以是 `var(--font-heading)` 這類參照，套用時由瀏覽器解析。
 */
export const REQUIRED_VAR_KEYS = [
  // 色彩
  "--bg-base",
  "--bg-sidebar",
  "--bg-surface",
  "--bg-selected",
  "--border-subtle",
  "--border-strong",
  "--text-primary",
  "--text-muted",
  "--accent",
  "--on-accent",
  "--focus-ring",
  // 狀態
  "--status-running",
  "--status-waiting",
  "--status-done",
  "--status-idle",
  "--status-exited",
  // 字型
  "--font-heading",
  "--font-body",
  "--font-mono",
  "--heading-weight",
  "--title-size",
  "--heading-tracking",
  // 造型
  "--radius-sm",
  "--radius-lg",
  "--border-width",
  "--border-style",
  "--shadow-control",
  "--shadow-panel",
  "--texture",
  "--header-rule",
  "--header-rule-height",
  // 狀態燈形狀
  "--status-shape",
  // 工作區名稱、分支徽章、選中列
  "--ws-name-font",
  "--ws-name-size",
  "--ws-name-weight",
  "--branch-badge-bg",
  "--branch-badge-fg",
  "--selected-outline",
] as const

/** 編輯室角色色板。主題可省略，省略時依序取 `--text-primary`、`--accent`、`--bg-selected`、`--bg-surface`。 */
export const CHARACTER_VAR_KEYS = ["--char-ink", "--char-fill", "--char-fill-2", "--char-paper"] as const

export type RequiredVarKey = (typeof REQUIRED_VAR_KEYS)[number]
export type CharacterVarKey = (typeof CHARACTER_VAR_KEYS)[number]

/** `geometric` 時 running／waiting／done 為方形／菱形／圓形，idle 空心圓、exited 虛線空心圓。 */
export type StatusShape = "dot" | "geometric"

export type ThemeVars = Record<Exclude<RequiredVarKey, "--status-shape">, string> & {
  "--status-shape": StatusShape
} & Partial<Record<CharacterVarKey, string>>

export type ThemeGroup = "style" | "classic" | "custom"
export type ThemeAppearance = "light" | "dark"

export interface ThemeDef {
  id: string
  name: string
  group: ThemeGroup
  appearance: ThemeAppearance
  /** 實色風格為 `false`：視窗不套毛玻璃效果。 */
  vibrancy: boolean
  vars: ThemeVars
}
