import { describe, expect, it } from "vitest"
import { CLASSIC_PALETTES, CLASSIC_THEMES } from "../classic"
import {
  adjustForContrast,
  contrastRatio,
  isDarkColor,
  mix,
  normalizeColor,
  parseColor,
  pickBlackOrWhite,
  relativeLuminance,
} from "../color"
import { deriveTheme, type TerminalPalette } from "../derive"
import { SYS_SANS } from "../fontStacks"
import { REQUIRED_VAR_KEYS } from "../types"

// prettier-ignore
const ANSI = [
  "#000000", "#aa0000", "#00aa00", "#aaaa00", "#0000aa", "#aa00aa", "#00aaaa", "#aaaaaa",
  "#555555", "#ff5555", "#55ff55", "#ffff55", "#5555ff", "#ff55ff", "#55ffff", "#ffffff",
]

function palette(overrides: Partial<TerminalPalette> = {}): TerminalPalette {
  return { id: "sample", name: "範例", background: "#101010", foreground: "#e0e0e0", ansi: ANSI, ...overrides }
}

describe("色彩工具", () => {
  it("解析 hex 與 rgb()／rgba()", () => {
    expect(parseColor("#abc")).toEqual({ r: 0xaa, g: 0xbb, b: 0xcc, a: 1 })
    expect(parseColor("#11223380")).toEqual({ r: 0x11, g: 0x22, b: 0x33, a: 0x80 / 255 })
    expect(parseColor("rgba(234,242,255,.07)")).toEqual({ r: 234, g: 242, b: 255, a: 0.07 })
    expect(parseColor("rgb(1 2 3 / 50%)")).toEqual({ r: 1, g: 2, b: 3, a: 0.5 })
    expect(parseColor("var(--accent)")).toBeNull()
    expect(parseColor("#12345")).toBeNull()
  })

  it("正規化為大寫 hex，半透明保留 alpha", () => {
    expect(normalizeColor("#abc")).toBe("#AABBCC")
    expect(normalizeColor("rgba(255,0,0,.5)")).toBe("#FF000080")
  })

  it("mix 在 sRGB 線性內插", () => {
    expect(mix("#000000", "#FFFFFF", 0)).toBe("#000000")
    expect(mix("#000000", "#FFFFFF", 1)).toBe("#FFFFFF")
    expect(mix("#000000", "#FFFFFF", 0.5)).toBe("#808080")
    expect(mix("#102030", "#305070", 0.25)).toBe("#182C40")
  })

  it("相對亮度與對比度符合 WCAG", () => {
    expect(relativeLuminance("#000000")).toBe(0)
    expect(relativeLuminance("#FFFFFF")).toBe(1)
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21)
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2)
    expect(contrastRatio("#123456", "#123456")).toBe(1)
  })

  it("明暗判定以相對亮度 0.5 為界", () => {
    expect(isDarkColor("#1e1e2e")).toBe(true)
    expect(isDarkColor("#eff1f5")).toBe(false)
  })

  it("on-accent 取黑白中對比較高者", () => {
    expect(pickBlackOrWhite("#FFFF00")).toBe("#000000")
    expect(pickBlackOrWhite("#000080")).toBe("#FFFFFF")
  })

  it("對比不足時往亮或往暗調整到達標，已達標則不變", () => {
    expect(adjustForContrast("#e0e0e0", "#101010")).toBe("#E0E0E0")

    const onDark = adjustForContrast("#333333", "#101010")
    expect(contrastRatio(onDark, "#101010")).toBeGreaterThanOrEqual(4.5)
    expect(relativeLuminance(onDark)).toBeGreaterThan(relativeLuminance("#333333"))

    const onLight = adjustForContrast("#cccccc", "#f5f5f5")
    expect(contrastRatio(onLight, "#f5f5f5")).toBeGreaterThanOrEqual(4.5)
    expect(relativeLuminance(onLight)).toBeLessThan(relativeLuminance("#cccccc"))
  })
})

describe("deriveTheme", () => {
  it("依推導規則產生色彩與狀態色", () => {
    const { vars, appearance, group, vibrancy } = deriveTheme(palette())
    expect(appearance).toBe("dark")
    expect(group).toBe("classic")
    expect(vibrancy).toBe(true)
    expect(vars["--bg-base"]).toBe("#101010")
    expect(vars["--bg-sidebar"]).toBe("#101010")
    expect(vars["--text-primary"]).toBe("#E0E0E0")
    expect(vars["--text-muted"]).toBe(mix("#e0e0e0", "#101010", 0.35))
    expect(vars["--bg-surface"]).toBe(mix("#101010", "#e0e0e0", 0.06))
    expect(vars["--bg-selected"]).toBe(mix("#101010", "#e0e0e0", 0.12))
    expect(vars["--border-subtle"]).toBe(mix("#101010", "#e0e0e0", 0.2))
    expect(vars["--border-strong"]).toBe("#E0E0E0")
    expect(vars["--accent"]).toBe("#AA00AA")
    expect(vars["--focus-ring"]).toBe("#AA00AA")
    expect(vars["--on-accent"]).toBe("#FFFFFF")
    expect(vars["--status-running"]).toBe("#0000AA")
    expect(vars["--status-waiting"]).toBe("#AAAA00")
    expect(vars["--status-done"]).toBe("#00AA00")
    expect(vars["--status-idle"]).toBe(vars["--text-muted"])
    expect(vars["--status-exited"]).toBe(mix("#e0e0e0", "#101010", 0.6))
  })

  it("套用簡約版型", () => {
    const { vars } = deriveTheme(palette())
    expect(vars["--font-heading"]).toBe(SYS_SANS)
    expect(vars["--heading-weight"]).toBe("600")
    expect(vars["--title-size"]).toBe("19px")
    expect(vars["--radius-sm"]).toBe("6px")
    expect(vars["--radius-lg"]).toBe("10px")
    expect(vars["--border-width"]).toBe("1px")
    expect(vars["--border-style"]).toBe("solid")
    expect(vars["--header-rule"]).toBe("none")
    expect(vars["--texture"]).toBe("none")
    expect(vars["--shadow-control"]).toBe("none")
    expect(vars["--status-shape"]).toBe("dot")
  })

  it("淺色背景判定為 light，可指定分組", () => {
    const theme = deriveTheme(palette({ background: "#fafafa", foreground: "#202020" }), "custom")
    expect(theme.appearance).toBe("light")
    expect(theme.group).toBe("custom")
  })

  it("前景對比不足時自動調整文字色", () => {
    const { vars } = deriveTheme(palette({ background: "#101010", foreground: "#3a3a3a" }))
    expect(vars["--border-strong"]).toBe("#3A3A3A")
    expect(contrastRatio(vars["--text-primary"], "#101010")).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(vars["--text-muted"], "#101010")).toBeGreaterThanOrEqual(4.5)
  })

  it("ANSI 色不是 16 個時拋出錯誤", () => {
    expect(() => deriveTheme(palette({ ansi: ANSI.slice(0, 8) }))).toThrow("16")
  })
})

describe("經典配色", () => {
  it("共 8 套、id 不重複，名稱照原專案", () => {
    expect(CLASSIC_THEMES.map((t) => t.name)).toEqual([
      "Catppuccin Mocha",
      "Tokyo Night",
      "Dracula",
      "Nord",
      "Gruvbox Dark",
      "One Dark",
      "Rosé Pine",
      "Catppuccin Latte",
    ])
    const ids = CLASSIC_THEMES.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each(CLASSIC_THEMES.map((t) => [t.id, t] as const))("%s 含完整且非空的變數", (_id, t) => {
    for (const key of REQUIRED_VAR_KEYS) {
      expect(t.vars[key], key).toEqual(expect.any(String))
      expect(t.vars[key].length, key).toBeGreaterThan(0)
    }
    expect(t.group).toBe("classic")
  })

  it("只有 Catppuccin Latte 是淺色", () => {
    const light = CLASSIC_THEMES.filter((t) => t.appearance === "light").map((t) => t.id)
    expect(light).toEqual(["catppuccin-latte"])
  })

  it("accent 取自官方 ANSI 洋紅", () => {
    for (const [index, theme] of CLASSIC_THEMES.entries()) {
      expect(theme.vars["--accent"]).toBe(normalizeColor(CLASSIC_PALETTES[index].ansi[5]))
    }
  })
})
