import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  setTheme: vi.fn(),
}))

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }))
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }))
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTheme: mocks.setTheme }) }))

import { handleMenuAction, syncThemeMenu, themeMenuSections } from "../hooks/useNativeMenu"
import { useCue } from "../store/useCue"
import { STYLE_THEMES } from "../themes/builtin"

const flush = () => new Promise((r) => setTimeout(r, 0))

function invokedCommands(): string[] {
  return mocks.invoke.mock.calls.map(([cmd]) => cmd as string)
}

beforeEach(() => {
  mocks.invoke.mockReset().mockResolvedValue(undefined)
  mocks.setTheme.mockReset().mockResolvedValue(undefined)
  useCue.setState({ themeId: "paper", lastError: null })
})

describe("themeMenuSections", () => {
  it("依風格主題、經典配色、我的主題分組，只帶 id 與名稱", () => {
    const sections = themeMenuSections()
    expect(sections.map((s) => s.label)).toEqual(["風格主題", "經典配色", "我的主題"])
    expect(sections[0].themes[0]).toEqual({ id: STYLE_THEMES[0].id, name: STYLE_THEMES[0].name })
    expect(sections[1].themes).toHaveLength(8)
    expect(sections[2].themes).toEqual([])
  })
})

describe("syncThemeMenu", () => {
  it("以目前已提交的主題重建選單", async () => {
    await syncThemeMenu()
    expect(mocks.invoke).toHaveBeenCalledWith("rebuild_menu", { sections: themeMenuSections(), current: "paper" })
  })

  it("重建失敗時回報錯誤", async () => {
    mocks.invoke.mockRejectedValue({ kind: "invalid_theme", message: "主題名稱無效" })
    await syncThemeMenu()
    expect(useCue.getState().lastError).toEqual({ kind: "invalid_theme", message: "主題名稱無效" })
  })
})

describe("handleMenuAction", () => {
  it("選擇其他主題時提交該主題", async () => {
    handleMenuAction({ action: "theme", themeId: "roast" })
    await flush()
    expect(useCue.getState().themeId).toBe("roast")
    expect(mocks.invoke).toHaveBeenCalledWith("set_theme_prefs", { patch: { theme: "roast" } })
  })

  it("再次選擇目前主題時不寫設定，只重建選單恢復勾選", async () => {
    handleMenuAction({ action: "theme", themeId: "paper" })
    await flush()
    expect(invokedCommands()).toEqual(["rebuild_menu"])
  })

  it("切換寬窄版時請後端調整視窗", async () => {
    handleMenuAction({ action: "toggle-layout" })
    await flush()
    expect(invokedCommands()).toEqual(["toggle_layout"])
  })

  it("開啟指令面板，已開啟時維持開啟", () => {
    useCue.setState({ commandPaletteOpen: false })
    handleMenuAction({ action: "command-palette" })
    expect(useCue.getState().commandPaletteOpen).toBe(true)
    handleMenuAction({ action: "command-palette" })
    expect(useCue.getState().commandPaletteOpen).toBe(true)
    expect(invokedCommands()).toEqual([])
  })
})
