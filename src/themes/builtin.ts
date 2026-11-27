import { SYS_MONO, SYS_SANS, SYS_SERIF } from "./fontStacks"
import type { ThemeDef, ThemeVars } from "./types"

/*
 * 8 套風格主題。色值、字型、圓角與分隔樣式照設計規格原樣寫入，不要為了一致性自行調整。
 * 標題列分隔與紋理都是 background-image 值，所以只用漸層表達，不依賴 background-size。
 */

// 3px 雙線：1px 線、1px 空、1px 線。
const DOUBLE_RULE = "linear-gradient(var(--border-strong) 0 1px, transparent 1px 2px, var(--border-strong) 2px 3px)"

// 五線譜：5 條 1px 線、線距 4px，總高 21px；線色為 --border-strong 的 55%。
const STAFF_RULE =
  "repeating-linear-gradient(color-mix(in srgb, var(--border-strong) 55%, transparent) 0 1px, transparent 1px 5px)"

const BRASS_RULE = "linear-gradient(var(--accent), var(--accent))"

// 水平虛線：4px 線、4px 空。
const DASHED_RULE = "repeating-linear-gradient(90deg, var(--border-subtle) 0 4px, transparent 4px 8px)"

// 包浩斯：上 2px 黑線、6px 紅／黃／藍三等分色條、下 2px 黑線；前一層蓋在後一層上方。
const BAUHAUS_RULE =
  "linear-gradient(var(--border-strong) 0 2px, transparent 2px 8px, var(--border-strong) 8px 10px), " +
  "linear-gradient(90deg, #D6402B 0 33.333%, #F2C230 33.333% 66.667%, #2450A4 66.667% 100%)"

// 16px 製圖格線：橫線與直線各一層。
const BLUEPRINT_GRID =
  "repeating-linear-gradient(0deg, rgba(234,242,255,.08) 0 1px, transparent 1px 16px), " +
  "repeating-linear-gradient(90deg, rgba(234,242,255,.08) 0 1px, transparent 1px 16px)"

/** 規格表沒有特別指定時的造型：無紋理、無陰影、圓點狀態燈、分支徽章不反白、選中列無內框。 */
export const PLAIN = {
  "--heading-tracking": "normal",
  "--shadow-control": "none",
  "--shadow-panel": "none",
  "--texture": "none",
  "--status-shape": "dot",
  "--branch-badge-bg": "transparent",
  "--branch-badge-fg": "var(--text-muted)",
  "--selected-outline": "none",
} as const

/** 工作區名稱用標題字型（沿用標題字重）或內文字型。 */
const WS_NAME_HEADING = {
  "--ws-name-font": "var(--font-heading)",
  "--ws-name-size": "15px",
  "--ws-name-weight": "var(--heading-weight)",
} as const

export const WS_NAME_BODY = {
  "--ws-name-font": "var(--font-body)",
  "--ws-name-size": "15px",
  "--ws-name-weight": "600",
} as const

type StyleVars = Omit<ThemeVars, "--bg-sidebar" | "--focus-ring">

interface StyleThemeInput {
  id: string
  name: string
  appearance: ThemeDef["appearance"]
  vibrancy?: boolean
  vars: StyleVars
}

/** 風格主題的側邊欄底色一律等於 --bg-base，聚焦框一律等於 --accent。 */
function styleTheme({ id, name, appearance, vibrancy = true, vars }: StyleThemeInput): ThemeDef {
  return {
    id,
    name,
    group: "style",
    appearance,
    vibrancy,
    vars: { ...vars, "--bg-sidebar": vars["--bg-base"], "--focus-ring": vars["--accent"] },
  }
}

const paper = styleTheme({
  id: "paper",
  name: "暖紙雜誌",
  appearance: "light",
  vars: {
    ...PLAIN,
    ...WS_NAME_HEADING,
    "--bg-base": "#F5F1E8",
    "--bg-surface": "#EBE4D4",
    "--bg-selected": "#E2D6BE",
    "--border-subtle": "#D3C7B0",
    "--border-strong": "#2B2620",
    "--text-primary": "#2B2620",
    "--text-muted": "#685D4E",
    "--accent": "#D97757",
    "--on-accent": "#2B2620",
    "--status-running": "#3A6BA5",
    "--status-waiting": "#B4741A",
    "--status-done": "#3D7A44",
    "--status-idle": "#8A7F70",
    "--status-exited": "#B3A893",
    "--font-heading": SYS_SERIF,
    "--font-body": SYS_SANS,
    "--font-mono": SYS_MONO,
    "--heading-weight": "600",
    "--title-size": "20px",
    "--radius-sm": "6px",
    "--radius-lg": "12px",
    "--border-width": "1px",
    "--border-style": "solid",
    "--header-rule": DOUBLE_RULE,
    "--header-rule-height": "3px",
  },
})

const roast = styleTheme({
  id: "roast",
  name: "深焙暗色",
  appearance: "dark",
  vars: {
    ...PLAIN,
    ...WS_NAME_HEADING,
    "--bg-base": "#1D1B18",
    "--bg-surface": "#282521",
    "--bg-selected": "#36312A",
    "--border-subtle": "#3D3731",
    "--border-strong": "#8C8273",
    "--text-primary": "#EDE5D8",
    "--text-muted": "#A99F90",
    "--accent": "#E48462",
    "--on-accent": "#1D1B18",
    "--status-running": "#7FA7D9",
    "--status-waiting": "#E8B84A",
    "--status-done": "#8DBF7A",
    "--status-idle": "#8C8273",
    "--status-exited": "#5A534A",
    "--font-heading": SYS_SERIF,
    "--font-body": SYS_SANS,
    "--font-mono": SYS_MONO,
    "--heading-weight": "600",
    "--title-size": "20px",
    "--radius-sm": "6px",
    "--radius-lg": "12px",
    "--border-width": "1px",
    "--border-style": "solid",
    "--header-rule": DOUBLE_RULE,
    "--header-rule-height": "3px",
  },
})

const score = styleTheme({
  id: "score",
  name: "樂譜手稿",
  appearance: "light",
  vars: {
    ...PLAIN,
    ...WS_NAME_HEADING,
    "--bg-base": "#F6F6F2",
    "--bg-surface": "#EBEBE5",
    "--bg-selected": "#E1E1DA",
    "--border-subtle": "#CBCBC3",
    "--border-strong": "#1C1C24",
    "--text-primary": "#1C1C24",
    "--text-muted": "#56565F",
    "--accent": "#7A1F2B",
    "--on-accent": "#F6F6F2",
    "--status-running": "#2F5D8C",
    "--status-waiting": "#A8730C",
    "--status-done": "#2E6B3F",
    "--status-idle": "#8E8E96",
    "--status-exited": "#C2C2BA",
    "--font-heading": '"Bodoni Moda", "Songti TC", serif',
    "--font-body": SYS_SANS,
    "--font-mono": SYS_MONO,
    "--heading-weight": "700",
    "--title-size": "22px",
    "--radius-sm": "2px",
    "--radius-lg": "4px",
    "--border-width": "1px",
    "--border-style": "solid",
    "--header-rule": STAFF_RULE,
    "--header-rule-height": "21px",
  },
})

const concert = styleTheme({
  id: "concert",
  name: "音樂廳夜場",
  appearance: "dark",
  vars: {
    ...PLAIN,
    "--ws-name-font": "var(--font-heading)",
    "--ws-name-size": "16px",
    "--ws-name-weight": "700",
    "--bg-base": "#2B0F16",
    "--bg-surface": "#3A1720",
    "--bg-selected": "#4C1D2A",
    "--border-subtle": "#5E2A36",
    "--border-strong": "#C9A24B",
    "--text-primary": "#F3E6D3",
    "--text-muted": "#CDB3A0",
    "--accent": "#C9A24B",
    "--on-accent": "#2B0F16",
    "--status-running": "#8FB8E8",
    "--status-waiting": "#E8C15A",
    "--status-done": "#9CCB8A",
    "--status-idle": "#A88F86",
    "--status-exited": "#6E4A52",
    "--font-heading": '"Cormorant Garamond", "Songti TC", serif',
    "--font-body": SYS_SANS,
    "--font-mono": SYS_MONO,
    "--heading-weight": "700",
    "--title-size": "24px",
    "--radius-sm": "4px",
    "--radius-lg": "8px",
    "--border-width": "1px",
    "--border-style": "solid",
    "--header-rule": BRASS_RULE,
    "--header-rule-height": "1px",
  },
})

const blueprint = styleTheme({
  id: "blueprint",
  name: "藍圖工程",
  appearance: "dark",
  vars: {
    ...PLAIN,
    ...WS_NAME_BODY,
    "--heading-tracking": ".04em",
    "--texture": BLUEPRINT_GRID,
    "--bg-base": "#123B66",
    "--bg-surface": "rgba(234,242,255,.07)",
    "--bg-selected": "rgba(234,242,255,.15)",
    "--border-subtle": "rgba(220,235,255,.38)",
    "--border-strong": "#EAF2FF",
    "--text-primary": "#EAF2FF",
    "--text-muted": "#AFC6E3",
    "--accent": "#FFC857",
    "--on-accent": "#123B66",
    "--status-running": "#8FD3FF",
    "--status-waiting": "#FFC857",
    "--status-done": "#9BE29B",
    "--status-idle": "#AFC6E3",
    "--status-exited": "#6F8FB6",
    "--font-heading": '"Barlow Condensed", "PingFang TC", sans-serif',
    "--font-body": '"Barlow", "PingFang TC", sans-serif',
    "--font-mono": '"Barlow Condensed", "PingFang TC", sans-serif',
    "--heading-weight": "700",
    "--title-size": "22px",
    "--radius-sm": "2px",
    "--radius-lg": "4px",
    "--border-width": "1px",
    "--border-style": "dashed",
    "--header-rule": DASHED_RULE,
    "--header-rule-height": "1px",
  },
})

const BAUHAUS_FONT = '"Jost", Futura, "PingFang TC", sans-serif'

const bauhaus = styleTheme({
  id: "bauhaus",
  name: "包浩斯色塊",
  appearance: "light",
  vibrancy: false,
  vars: {
    ...PLAIN,
    ...WS_NAME_BODY,
    "--status-shape": "geometric",
    // 分支徽章反白：黑底、淺字。
    "--branch-badge-bg": "#1A1A1A",
    "--branch-badge-fg": "#EAE7E1",
    "--bg-base": "#EAE7E1",
    "--bg-surface": "#DDD9D1",
    "--bg-selected": "#F2C230",
    "--border-subtle": "#1A1A1A",
    "--border-strong": "#1A1A1A",
    "--text-primary": "#1A1A1A",
    "--text-muted": "#45433F",
    "--accent": "#D6402B",
    "--on-accent": "#FFFFFF",
    "--status-running": "#2450A4",
    "--status-waiting": "#D6402B",
    "--status-done": "#1A1A1A",
    "--status-idle": "#5C5A55",
    "--status-exited": "#8F8B83",
    "--font-heading": BAUHAUS_FONT,
    "--font-body": BAUHAUS_FONT,
    "--font-mono": BAUHAUS_FONT,
    "--heading-weight": "700",
    "--title-size": "21px",
    "--radius-sm": "0px",
    "--radius-lg": "0px",
    "--border-width": "2px",
    "--border-style": "solid",
    "--header-rule": BAUHAUS_RULE,
    "--header-rule-height": "10px",
  },
})

const celadon = styleTheme({
  id: "celadon",
  name: "青瓷",
  appearance: "light",
  vars: {
    ...PLAIN,
    ...WS_NAME_BODY,
    "--bg-base": "#E4EBE5",
    "--bg-surface": "#D6E0D8",
    "--bg-selected": "#C6D5CA",
    "--border-subtle": "#B6C6BB",
    "--border-strong": "#1E2D29",
    "--text-primary": "#1E2D29",
    "--text-muted": "#4A5D56",
    "--accent": "#2F6B5E",
    "--on-accent": "#F4F8F5",
    "--status-running": "#2E5E9E",
    "--status-waiting": "#A0650F",
    "--status-done": "#2F6B5E",
    "--status-idle": "#7F918A",
    "--status-exited": "#A9B8AF",
    "--font-heading": '"Manrope", "PingFang TC", sans-serif',
    "--font-body": '"Manrope", "PingFang TC", sans-serif',
    "--font-mono": SYS_MONO,
    "--heading-weight": "700",
    "--title-size": "19px",
    "--radius-sm": "10px",
    "--radius-lg": "18px",
    "--border-width": "1px",
    "--border-style": "solid",
    "--header-rule": "none",
    "--header-rule-height": "0px",
  },
})

const BRUTAL_FONT = '"Bricolage Grotesque", "PingFang TC", sans-serif'

const brutal = styleTheme({
  id: "brutal",
  name: "新粗野",
  appearance: "light",
  vibrancy: false,
  vars: {
    ...PLAIN,
    ...WS_NAME_BODY,
    "--shadow-control": "3px 3px 0 #000",
    "--shadow-panel": "6px 6px 0 #000",
    // 選中列：黃底加 2px 黑色內框。
    "--selected-outline": "inset 0 0 0 2px #000000",
    "--bg-base": "#EDE9FF",
    "--bg-surface": "#FFFFFF",
    "--bg-selected": "#FFE14D",
    "--border-subtle": "#000000",
    "--border-strong": "#000000",
    "--text-primary": "#000000",
    "--text-muted": "#3D3A4A",
    "--accent": "#FF5C39",
    "--on-accent": "#000000",
    "--status-running": "#2F5BFF",
    "--status-waiting": "#FF5C39",
    "--status-done": "#0E9A63",
    "--status-idle": "#6E6A80",
    "--status-exited": "#A9A4BD",
    "--font-heading": BRUTAL_FONT,
    "--font-body": BRUTAL_FONT,
    "--font-mono": BRUTAL_FONT,
    "--heading-weight": "800",
    "--title-size": "22px",
    "--radius-sm": "8px",
    "--radius-lg": "14px",
    "--border-width": "2px",
    "--border-style": "solid",
    "--header-rule": "none",
    "--header-rule-height": "0px",
  },
})

export const DEFAULT_THEME_ID = "paper"

/** 顯示順序即主題選單中的順序。 */
export const STYLE_THEMES: readonly ThemeDef[] = [paper, roast, score, concert, blueprint, bauhaus, celadon, brutal]
