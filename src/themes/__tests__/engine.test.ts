import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ThemePrefs } from "../../ipc/api"

const mocks = vi.hoisted(() => ({
  getThemePrefs: vi.fn(),
  setThemePrefs: vi.fn(),
  setTheme: vi.fn(),
  themeHandlers: [] as ((prefs: ThemePrefs) => void)[],
  stopThemeEvents: vi.fn(),
}))

vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTheme: mocks.setTheme }) }))
vi.mock("../../ipc/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../ipc/api")>()),
  getThemePrefs: mocks.getThemePrefs,
  setThemePrefs: mocks.setThemePrefs,
}))
vi.mock("../../ipc/events", () => ({
  onThemeChanged: (handler: (prefs: ThemePrefs) => void) => {
    mocks.themeHandlers.push(handler)
    return mocks.stopThemeEvents
  },
}))

import { useCue } from "../../store/useCue"
import { STYLE_THEMES } from "../builtin"
import { CLASSIC_THEMES } from "../classic"
import { applyVars, cancelPreview, commitTheme, previewTheme, startThemeEngine } from "../engine"
import { allThemes, findTheme } from "../registry"
import { CHARACTER_VAR_KEYS, REQUIRED_VAR_KEYS } from "../types"

function prefs(theme: string): ThemePrefs {
  return { theme, followSystem: false, lightTheme: "paper", darkTheme: "roast", firstRunCardShown: false }
}

function cssVar(key: string): string {
  return document.documentElement.style.getPropertyValue(key)
}

function emitThemeChanged(theme: string) {
  for (const handler of mocks.themeHandlers) handler(prefs(theme))
}

/** 以指定主題啟動引擎，回傳取消訂閱的函式。 */
async function startWith(theme: string) {
  mocks.getThemePrefs.mockResolvedValue(prefs(theme))
  return startThemeEngine()
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.themeHandlers.length = 0
  mocks.setTheme.mockResolvedValue(undefined)
  mocks.setThemePrefs.mockImplementation(async (patch: Partial<ThemePrefs>) => ({ ...prefs("paper"), ...patch }))
  useCue.setState({ themeId: null })
  document.documentElement.removeAttribute("style")
})

describe("主題清單", () => {
  it("依風格主題、經典配色、我的主題分組", () => {
    const sections = allThemes()
    expect(sections.map((s) => s.label)).toEqual(["風格主題", "經典配色", "我的主題"])
    expect(sections[0].themes).toBe(STYLE_THEMES)
    expect(sections[1].themes).toBe(CLASSIC_THEMES)
    expect(sections[2].themes).toEqual([])
  })

  it("找不到的 id 回到預設主題", () => {
    expect(findTheme("nord").id).toBe("nord")
    expect(findTheme("deleted-theme").id).toBe("paper")
  })
})

describe("applyVars", () => {
  it("寫入所有變數，沒有角色色板時補上預設對應", () => {
    const theme = findTheme("roast")
    expect(theme.vars["--char-ink"]).toBeUndefined()
    applyVars(theme)
    for (const key of REQUIRED_VAR_KEYS) expect(cssVar(key), key).not.toBe("")
    expect(cssVar("--bg-base")).toBe("#1D1B18")
    expect(cssVar("--char-ink")).toBe("var(--text-primary)")
    expect(cssVar("--char-paper")).toBe("var(--bg-surface)")
    for (const key of CHARACTER_VAR_KEYS) expect(cssVar(key), key).not.toBe("")
  })
})

describe("預覽與提交", () => {
  it("啟動時套用設定中的主題與視窗明暗", async () => {
    await startWith("blueprint")
    expect(useCue.getState().themeId).toBe("blueprint")
    expect(cssVar("--bg-base")).toBe("#123B66")
    expect(mocks.setTheme).toHaveBeenLastCalledWith("dark")
    expect(mocks.setThemePrefs).not.toHaveBeenCalled()
  })

  it("取不到偏好或主題不存在時用預設主題", async () => {
    mocks.getThemePrefs.mockRejectedValue({ kind: "io", message: "x" })
    await startThemeEngine()
    expect(useCue.getState().themeId).toBe("paper")
    expect(mocks.setTheme).toHaveBeenLastCalledWith("light")

    useCue.setState({ themeId: null })
    await startWith("deleted-theme")
    expect(useCue.getState().themeId).toBe("paper")
  })

  it("preview → cancel 還原為已提交的主題，不寫設定", async () => {
    await startWith("paper")
    previewTheme("dracula")
    expect(cssVar("--bg-base")).toBe(findTheme("dracula").vars["--bg-base"])
    expect(mocks.setTheme).toHaveBeenLastCalledWith("dark")
    expect(useCue.getState().themeId).toBe("paper")

    cancelPreview()
    expect(cssVar("--bg-base")).toBe("#F5F1E8")
    expect(mocks.setTheme).toHaveBeenLastCalledWith("light")
    expect(mocks.setThemePrefs).not.toHaveBeenCalled()
  })

  it("preview → commit 持久化，之後取消預覽停在新主題", async () => {
    await startWith("paper")
    previewTheme("celadon")
    await commitTheme("celadon")
    expect(mocks.setThemePrefs).toHaveBeenCalledExactlyOnceWith({ theme: "celadon" })
    expect(useCue.getState().themeId).toBe("celadon")

    previewTheme("roast")
    cancelPreview()
    expect(cssVar("--bg-base")).toBe("#E4EBE5")
  })

  it("持久化失敗時 reject", async () => {
    await startWith("paper")
    mocks.setThemePrefs.mockRejectedValue({ kind: "invalid_theme", message: "主題名稱無效" })
    await expect(commitTheme("roast")).rejects.toMatchObject({ kind: "invalid_theme" })
  })
})

describe("theme-changed", () => {
  it("套用其他視窗提交的主題", async () => {
    await startWith("paper")
    emitThemeChanged("bauhaus")
    expect(useCue.getState().themeId).toBe("bauhaus")
    expect(cssVar("--bg-base")).toBe("#EAE7E1")
  })

  it("自己提交的回音不會蓋掉之後的預覽", async () => {
    await startWith("paper")
    await commitTheme("roast")
    previewTheme("score")
    emitThemeChanged("roast")
    expect(cssVar("--bg-base")).toBe("#F6F6F2")
  })

  it("初始偏好回來前已收到事件時，以事件為準", async () => {
    let resolve: (value: ThemePrefs) => void = () => {}
    mocks.getThemePrefs.mockReturnValue(new Promise<ThemePrefs>((r) => (resolve = r)))
    const started = startThemeEngine()
    emitThemeChanged("brutal")
    resolve(prefs("concert"))
    await started
    expect(useCue.getState().themeId).toBe("brutal")
    expect(cssVar("--bg-base")).toBe("#EDE9FF")
  })

  it("回傳的函式取消訂閱", async () => {
    const stop = await startWith("paper")
    stop()
    expect(mocks.stopThemeEvents).toHaveBeenCalledOnce()
  })
})
