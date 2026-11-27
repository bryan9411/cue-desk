import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { CustomTheme } from "../../ipc/api"

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
}))

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }))
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, handler: (event: { payload: unknown }) => void) => {
    mocks.listeners.set(name, handler)
    return () => mocks.listeners.delete(name)
  }),
}))
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTheme: vi.fn() }) }))

import { themeMenuSections, useNativeMenu } from "../../hooks/useNativeMenu"
import { CUSTOM_THEMES_CHANGED } from "../../ipc/api"
import { useCue } from "../../store/useCue"
import { DEFAULT_THEME_ID } from "../builtin"
import { allThemes, customThemeDefs, findTheme, startCustomThemes } from "../registry"

const ANSI = Array.from({ length: 16 }, (_, i) => `#${(i * 16).toString(16).padStart(2, "0")}4080`)

function customTheme(id: string, name: string, overrides: Partial<CustomTheme["palette"]> = {}): CustomTheme {
  return { id, name, palette: { background: "#101820", foreground: "#e0e0e0", ansi: ANSI, ...overrides } }
}

const OCEAN = customTheme("custom-1700000000000", "Ocean")
const DAYLIGHT = customTheme("custom-1700000000001", "Daylight", { background: "#fafafa", foreground: "#202020" })

function MenuHost() {
  useNativeMenu()
  return null
}

function emitCustomThemesChanged(themes: CustomTheme[]) {
  mocks.listeners.get(CUSTOM_THEMES_CHANGED)?.({ payload: themes })
}

beforeEach(() => {
  mocks.invoke.mockReset().mockResolvedValue(undefined)
  mocks.listeners.clear()
  useCue.setState({ customThemes: [], themeId: "paper" })
})

describe("我的主題的查詢", () => {
  it("清單載入後 findTheme 找得到自訂主題，且推導為 custom 分組", () => {
    useCue.getState().setCustomThemes([OCEAN, DAYLIGHT])
    const theme = findTheme(OCEAN.id)
    expect(theme.id).toBe(OCEAN.id)
    expect(theme.name).toBe("Ocean")
    expect(theme.group).toBe("custom")
    expect(theme.appearance).toBe("dark")
    expect(findTheme(DAYLIGHT.id).appearance).toBe("light")
  })

  it("清單裡沒有的自訂主題 id 回到預設主題", () => {
    expect(findTheme(OCEAN.id).id).toBe(DEFAULT_THEME_ID)
  })

  it("allThemes 的「我的主題」分組依清單順序列出", () => {
    useCue.getState().setCustomThemes([OCEAN, DAYLIGHT])
    const custom = allThemes().find((section) => section.group === "custom")
    expect(custom?.label).toBe("我的主題")
    expect(custom?.themes.map((theme) => theme.id)).toEqual([OCEAN.id, DAYLIGHT.id])
  })

  it("配色不完整的主題被略過，不影響其他主題", () => {
    const broken = customTheme("custom-1700000000002", "Broken", { ansi: ANSI.slice(0, 8) })
    useCue.getState().setCustomThemes([broken, OCEAN])
    expect(customThemeDefs().map((theme) => theme.id)).toEqual([OCEAN.id])
  })

  it("同一份清單只推導一次", () => {
    const themes = [OCEAN]
    expect(customThemeDefs(themes)).toBe(customThemeDefs(themes))
  })
})

describe("原生選單", () => {
  it("「我的主題」分組含匯入的主題，只帶 id 與名稱", () => {
    useCue.getState().setCustomThemes([OCEAN])
    const custom = themeMenuSections().find((section) => section.label === "我的主題")
    expect(custom?.themes).toEqual([{ id: OCEAN.id, name: "Ocean" }])
  })

  it("我的主題變動後會重建選單", () => {
    const root = createRoot(document.createElement("div"))
    act(() => root.render(createElement(MenuHost)))
    mocks.invoke.mockClear()
    useCue.getState().setCustomThemes([OCEAN])
    expect(mocks.invoke).toHaveBeenCalledWith("rebuild_menu", {
      sections: expect.arrayContaining([{ label: "我的主題", themes: [{ id: OCEAN.id, name: "Ocean" }] }]),
      current: "paper",
    })
    act(() => root.unmount())
  })
})

describe("startCustomThemes", () => {
  it("取回清單後寫入 store，之後跟著事件更新", async () => {
    mocks.invoke.mockImplementation(async (cmd: string) => (cmd === "list_custom_themes" ? [OCEAN] : undefined))
    await startCustomThemes()
    expect(useCue.getState().customThemes).toEqual([OCEAN])
    emitCustomThemesChanged([OCEAN, DAYLIGHT])
    expect(useCue.getState().customThemes).toEqual([OCEAN, DAYLIGHT])
  })

  it("等待清單期間收到的事件較新，不被取回的清單蓋掉", async () => {
    let resolveList: (themes: CustomTheme[]) => void = () => {}
    mocks.invoke.mockImplementation(
      (cmd: string) =>
        new Promise((resolve) => (cmd === "list_custom_themes" ? (resolveList = resolve) : resolve(undefined))),
    )
    const started = startCustomThemes()
    await new Promise((r) => setTimeout(r, 0))
    emitCustomThemesChanged([DAYLIGHT])
    resolveList([OCEAN])
    await started
    expect(useCue.getState().customThemes).toEqual([DAYLIGHT])
  })

  it("取不到清單時維持空清單", async () => {
    mocks.invoke.mockRejectedValue({ kind: "theme_storage", message: "無法讀取" })
    await startCustomThemes()
    expect(useCue.getState().customThemes).toEqual([])
  })
})
