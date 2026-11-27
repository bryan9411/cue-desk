import { PLAIN, WS_NAME_BODY } from "./builtin"
import { adjustForContrast, isDarkColor, mix, normalizeColor, pickBlackOrWhite } from "./color"
import { SYS_MONO, SYS_SANS } from "./fontStacks"
import type { ThemeDef, ThemeGroup } from "./types"

/** 終端機配色的原始資料：背景、前景與 16 色 ANSI（0–7 一般色、8–15 亮色）。 */
export interface TerminalPalette {
  id: string
  name: string
  background: string
  foreground: string
  ansi: readonly string[]
}

const ANSI_COLOR_COUNT = 16
const ANSI_GREEN = 2
const ANSI_YELLOW = 3
const ANSI_BLUE = 4
const ANSI_MAGENTA = 5

const MIN_TEXT_CONTRAST = 4.5

/** 推導主題一律使用的「簡約」版型。 */
const MINIMAL_LAYOUT = {
  ...PLAIN,
  ...WS_NAME_BODY,
  "--font-heading": SYS_SANS,
  "--font-body": SYS_SANS,
  "--font-mono": SYS_MONO,
  "--heading-weight": "600",
  "--title-size": "19px",
  "--radius-sm": "6px",
  "--radius-lg": "10px",
  "--border-width": "1px",
  "--border-style": "solid",
  "--header-rule": "none",
  "--header-rule-height": "0px",
} as const

/**
 * 只靠背景、前景與 ANSI 色產生完整主題，經典配色與匯入的 `.itermcolors` 都走這條路。
 * 文字色對比不足 4.5:1 時會自動調亮（深色背景）或調暗（淺色背景）。
 */
export function deriveTheme(palette: TerminalPalette, group: ThemeGroup = "classic"): ThemeDef {
  if (palette.ansi.length !== ANSI_COLOR_COUNT) {
    throw new Error(`${palette.id} 的 ANSI 色應有 ${ANSI_COLOR_COUNT} 個，實際為 ${palette.ansi.length} 個`)
  }
  const background = normalizeColor(palette.background)
  const foreground = normalizeColor(palette.foreground)
  const accent = normalizeColor(palette.ansi[ANSI_MAGENTA])
  const textMuted = adjustForContrast(mix(foreground, background, 0.35), background, MIN_TEXT_CONTRAST)

  return {
    id: palette.id,
    name: palette.name,
    group,
    appearance: isDarkColor(background) ? "dark" : "light",
    vibrancy: true,
    vars: {
      ...MINIMAL_LAYOUT,
      "--bg-base": background,
      "--bg-sidebar": background,
      "--bg-surface": mix(background, foreground, 0.06),
      "--bg-selected": mix(background, foreground, 0.12),
      "--border-subtle": mix(background, foreground, 0.2),
      "--border-strong": foreground,
      "--text-primary": adjustForContrast(foreground, background, MIN_TEXT_CONTRAST),
      "--text-muted": textMuted,
      "--accent": accent,
      "--on-accent": pickBlackOrWhite(accent),
      "--focus-ring": accent,
      "--status-running": normalizeColor(palette.ansi[ANSI_BLUE]),
      "--status-waiting": normalizeColor(palette.ansi[ANSI_YELLOW]),
      "--status-done": normalizeColor(palette.ansi[ANSI_GREEN]),
      "--status-idle": textMuted,
      "--status-exited": mix(foreground, background, 0.6),
    },
  }
}
