import { describe, expect, it } from "vitest"
import { DEFAULT_THEME_ID, STYLE_THEMES } from "../builtin"
import { SYS_SERIF } from "../fontStacks"
import { REQUIRED_VAR_KEYS } from "../types"

function theme(id: string) {
  const found = STYLE_THEMES.find((t) => t.id === id)
  if (!found) throw new Error(`找不到主題 ${id}`)
  return found
}

describe("風格主題", () => {
  it("共 8 套、id 不重複，預設為 paper", () => {
    const ids = STYLE_THEMES.map((t) => t.id)
    expect(ids).toEqual(["paper", "roast", "score", "concert", "blueprint", "bauhaus", "celadon", "brutal"])
    expect(new Set(ids).size).toBe(ids.length)
    expect(DEFAULT_THEME_ID).toBe("paper")
  })

  it.each(STYLE_THEMES.map((t) => [t.id, t] as const))("%s 含完整且非空的變數", (_id, t) => {
    for (const key of REQUIRED_VAR_KEYS) {
      expect(t.vars[key], key).toEqual(expect.any(String))
      expect(t.vars[key].length, key).toBeGreaterThan(0)
    }
    expect(t.group).toBe("style")
    expect(t.vars["--bg-sidebar"]).toBe(t.vars["--bg-base"])
    expect(t.vars["--focus-ring"]).toBe(t.vars["--accent"])
  })

  // 抽查規格表：bg-base、accent、圓角 sm／lg、狀態燈形狀、明暗。
  it.each([
    ["paper", "#F5F1E8", "#D97757", "6px", "12px", "dot", "light"],
    ["roast", "#1D1B18", "#E48462", "6px", "12px", "dot", "dark"],
    ["score", "#F6F6F2", "#7A1F2B", "2px", "4px", "dot", "light"],
    ["concert", "#2B0F16", "#C9A24B", "4px", "8px", "dot", "dark"],
    ["blueprint", "#123B66", "#FFC857", "2px", "4px", "dot", "dark"],
    ["bauhaus", "#EAE7E1", "#D6402B", "0px", "0px", "geometric", "light"],
    ["celadon", "#E4EBE5", "#2F6B5E", "10px", "18px", "dot", "light"],
    ["brutal", "#EDE9FF", "#FF5C39", "8px", "14px", "dot", "light"],
  ])("%s 的數值與規格表一致", (id, bgBase, accent, radiusSm, radiusLg, shape, appearance) => {
    const t = theme(id)
    expect(t.vars["--bg-base"]).toBe(bgBase)
    expect(t.vars["--accent"]).toBe(accent)
    expect(t.vars["--radius-sm"]).toBe(radiusSm)
    expect(t.vars["--radius-lg"]).toBe(radiusLg)
    expect(t.vars["--status-shape"]).toBe(shape)
    expect(t.appearance).toBe(appearance)
  })

  it("只有實色風格關閉毛玻璃", () => {
    const solid = STYLE_THEMES.filter((t) => !t.vibrancy).map((t) => t.id)
    expect(solid).toEqual(["bauhaus", "brutal"])
  })

  it("特色欄位：邊框、陰影、紋理、分隔線與工作區名稱", () => {
    expect(theme("paper").vars["--font-heading"]).toBe(SYS_SERIF)
    expect(theme("paper").vars["--header-rule-height"]).toBe("3px")
    expect(theme("score").vars["--header-rule-height"]).toBe("21px")
    expect(theme("blueprint").vars["--border-style"]).toBe("dashed")
    expect(theme("blueprint").vars["--heading-tracking"]).toBe(".04em")
    expect(theme("blueprint").vars["--texture"]).toContain("rgba(234,242,255,.08)")
    expect(theme("bauhaus").vars["--border-width"]).toBe("2px")
    expect(theme("bauhaus").vars["--header-rule-height"]).toBe("10px")
    expect(theme("bauhaus").vars["--branch-badge-bg"]).toBe("#1A1A1A")
    expect(theme("celadon").vars["--header-rule"]).toBe("none")
    expect(theme("brutal").vars["--shadow-control"]).toBe("3px 3px 0 #000")
    expect(theme("brutal").vars["--shadow-panel"]).toBe("6px 6px 0 #000")
    expect(theme("brutal").vars["--selected-outline"]).toContain("2px #000000")
    expect(theme("concert").vars["--ws-name-size"]).toBe("16px")
    expect(theme("concert").vars["--ws-name-weight"]).toBe("700")
    expect(theme("paper").vars["--ws-name-font"]).toBe("var(--font-heading)")
  })
})
