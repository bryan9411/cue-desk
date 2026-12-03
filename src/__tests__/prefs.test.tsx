import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
  openDialog: vi.fn(),
  askDialog: vi.fn(),
}))

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }))
vi.mock("@tauri-apps/api/event", () => ({
  emit: vi.fn(async () => {}),
  listen: vi.fn(async (name: string, handler: (event: { payload: unknown }) => void) => {
    mocks.listeners.set(name, handler)
    return () => mocks.listeners.delete(name)
  }),
}))
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: "prefs", setTheme: vi.fn(async () => {}) }),
}))
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: mocks.openDialog, ask: mocks.askDialog }))

import { BottomBar } from "../components/sidebar/BottomBar"
import {
  ITERM2_API_STATUS_CHANGED,
  type CustomTheme,
  type PrefsOverview,
  type ThemePrefs,
  type UiPrefs,
} from "../ipc/api"
import { PREFS_TAB } from "../ipc/events"
import { PrefsApp } from "../prefs/PrefsApp"
import { useCue } from "../store/useCue"
import type { BackendInfo } from "../types"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.invoke.mockReset().mockResolvedValue(undefined)
  mocks.listeners.clear()
  mocks.openDialog.mockReset().mockResolvedValue(null)
  mocks.askDialog.mockReset().mockResolvedValue(false)
  useCue.setState({ lastError: null, customThemes: [] })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.history.replaceState(null, "", "/")
})

function selectedTab(): string | null | undefined {
  return container.querySelector('[role="tab"][aria-selected="true"]')?.textContent
}

describe("PrefsApp", () => {
  it("依網址參數選擇初始分頁，不認得時為一般", () => {
    window.history.replaceState(null, "", "/prefs.html?tab=appearance")
    act(() => root.render(<PrefsApp />))
    expect(selectedTab()).toBe("外觀")

    act(() => root.unmount())
    root = createRoot(container)
    window.history.replaceState(null, "", "/prefs.html?tab=themes")
    act(() => root.render(<PrefsApp />))
    expect(selectedTab()).toBe("一般")
  })

  it("收到 prefs-tab 事件時切換分頁", async () => {
    await act(async () => root.render(<PrefsApp />))
    act(() => mocks.listeners.get(PREFS_TAB)?.({ payload: "notifications" }))
    expect(selectedTab()).toBe("通知")
  })
})

const UI_PREFS: UiPrefs = { alwaysOnTop: false, soundEnabled: true, notificationsEnabled: true }

function backendInfo(overrides: Partial<BackendInfo> = {}): BackendInfo {
  return {
    id: "iterm2",
    capabilities: {
      split: true,
      newTab: true,
      typeTextNoEnter: true,
      rename: true,
      closePane: true,
      preciseTabs: false,
    },
    installed: { iterm2: true, terminalApp: true },
    fallback: null,
    ...overrides,
  }
}

function overview(overrides: Partial<PrefsOverview> = {}): PrefsOverview {
  return { terminalBackend: "auto", defaultOpenMode: null, backend: backendInfo(), ...overrides }
}

/** 依指令名稱回應；沒列出的指令回傳 `undefined`。 */
function respond(responses: Record<string, unknown>) {
  mocks.invoke.mockImplementation(async (cmd: string) => {
    const value = responses[cmd]
    if (value instanceof Error) throw value
    return value
  })
}

async function renderPrefs(tab: string, responses: Record<string, unknown> = {}) {
  respond({ get_prefs_overview: overview(), get_ui_prefs: UI_PREFS, ...responses })
  window.history.replaceState(null, "", `/prefs.html?tab=${tab}`)
  await act(async () => root.render(<PrefsApp />))
}

function radio(label: string): HTMLInputElement {
  const option = [...container.querySelectorAll("label")].find((el) => el.textContent?.startsWith(label))
  const input = option?.querySelector<HTMLInputElement>('input[type="radio"]')
  if (!input) throw new Error(`找不到選項：${label}`)
  return input
}

function switchFor(title: string): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find((el) => {
    const id = el.getAttribute("aria-labelledby")
    return id !== null && document.getElementById(id)?.textContent?.startsWith(title)
  })
  if (!found) throw new Error(`找不到開關：${title}`)
  return found
}

const THEME_PREFS: ThemePrefs = {
  theme: "paper",
  followSystem: false,
  lightTheme: "paper",
  darkTheme: "roast",
  firstRunCardShown: true,
  opacity: 0.9,
}

function opacitySlider(): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>('input[type="range"]')
  if (!found) throw new Error("找不到不透明度滑桿")
  return found
}

/** React 監聽的是 input 事件，而且要經由原生 setter 改值才會被當成使用者輸入。 */
function dragTo(slider: HTMLInputElement, value: number) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(slider, String(value))
  slider.dispatchEvent(new Event("input", { bubbles: true }))
}

const ANSI = Array.from({ length: 16 }, (_, i) => `#${(i * 16).toString(16).padStart(2, "0")}4080`)

const OCEAN: CustomTheme = {
  id: "custom-1700000000000",
  name: "Ocean <b>深海</b>",
  palette: { background: "#101820", foreground: "#e0e0e0", ansi: ANSI },
}

function buttonLabelled(label: string): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  if (!found) throw new Error(`找不到按鈕：${label}`)
  return found
}

function buttonWithText(text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((b) => b.textContent === text)
  if (!found) throw new Error(`找不到按鈕：${text}`)
  return found
}

function nameInput(): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>('input[type="text"]')
  if (!found) throw new Error("找不到名稱輸入框")
  return found
}

function typeInto(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

function press(target: HTMLElement, key: string) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
}

async function renderAppearance() {
  await renderPrefs("appearance", { get_theme_prefs: THEME_PREFS, get_system_appearance: "light" })
}

function hover(target: HTMLElement) {
  target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body }))
}

function styleCard(name: string): HTMLButtonElement {
  const group = container.querySelector('[role="group"][aria-label="風格主題"]')
  const card = [...(group?.querySelectorAll("button") ?? [])].find((b) => b.textContent?.includes(name))
  if (!card) throw new Error(`找不到主題卡片：${name}`)
  return card
}

function shownBackground(): string {
  return document.documentElement.style.getPropertyValue("--bg-base")
}

describe("外觀：主題預覽", () => {
  it("用滑鼠預覽時，焦點在分頁列上按 Esc 也會還原，不寫設定", async () => {
    useCue.setState({ themeId: "paper" })
    await renderAppearance()
    const tab = container.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    if (!tab) throw new Error("找不到目前的分頁")
    tab.focus()

    act(() => hover(styleCard("深焙暗色")))
    expect(styleCard("深焙暗色").textContent).toContain("預覽中")
    expect(shownBackground()).toBe("#1D1B18")

    act(() => press(tab, "Escape"))
    expect(styleCard("深焙暗色").textContent).not.toContain("預覽中")
    expect(shownBackground()).toBe("#F5F1E8")
    expect(mocks.invoke).not.toHaveBeenCalledWith("set_theme_prefs", expect.anything())
  })

  it("在重新命名輸入框按 Esc 只取消編輯，預覽繼續", async () => {
    useCue.setState({ themeId: "paper", customThemes: [OCEAN] })
    await renderAppearance()

    act(() => hover(styleCard("深焙暗色")))
    act(() => buttonLabelled(`重新命名「${OCEAN.name}」`).click())
    act(() => press(nameInput(), "Escape"))
    expect(container.querySelector('input[type="text"]')).toBeNull()
    expect(styleCard("深焙暗色").textContent).toContain("預覽中")
  })
})

describe("外觀：我的主題", () => {
  it("沒有主題時顯示說明；選擇 .itermcolors 後匯入，取消選擇則不匯入", async () => {
    useCue.setState({ themeId: "paper" })
    await renderAppearance()
    expect(container.textContent).toContain("還沒有匯入的主題。")

    await act(async () => buttonWithText("選擇檔案…").click())
    expect(mocks.openDialog).toHaveBeenCalledWith(
      expect.objectContaining({ multiple: false, filters: [{ name: "iTerm2 配色", extensions: ["itermcolors"] }] }),
    )
    expect(mocks.invoke).not.toHaveBeenCalledWith("import_itermcolors", expect.anything())

    mocks.openDialog.mockResolvedValue("/Users/me/Ocean.itermcolors")
    await act(async () => buttonWithText("選擇檔案…").click())
    expect(mocks.invoke).toHaveBeenCalledWith("import_itermcolors", { path: "/Users/me/Ocean.itermcolors" })
  })

  it("卡片名稱以純文字顯示，點擊套用", async () => {
    useCue.setState({ themeId: "paper", customThemes: [OCEAN] })
    await renderAppearance()
    expect(container.textContent).not.toContain("還沒有匯入的主題。")
    const group = container.querySelector('[role="group"][aria-label="我的主題"]')
    expect(group?.textContent).toContain("Ocean <b>深海</b>")
    expect(group?.querySelector("b")).toBeNull()

    const card = [...(group?.querySelectorAll("button") ?? [])].find((b) => b.textContent?.includes("Ocean"))
    await act(async () => card?.click())
    expect(mocks.invoke).toHaveBeenCalledWith("set_theme_prefs", { patch: { theme: OCEAN.id } })
  })

  it("重新命名：Enter 保存、Esc 取消，名稱沒變不送出", async () => {
    useCue.setState({ themeId: "paper", customThemes: [OCEAN] })
    await renderAppearance()

    act(() => buttonLabelled(`重新命名「${OCEAN.name}」`).click())
    act(() => press(nameInput(), "Escape"))
    expect(container.querySelector('input[type="text"]')).toBeNull()
    expect(document.activeElement).toBe(buttonLabelled(`重新命名「${OCEAN.name}」`))

    act(() => buttonLabelled(`重新命名「${OCEAN.name}」`).click())
    await act(async () => press(nameInput(), "Enter"))
    expect(mocks.invoke).not.toHaveBeenCalledWith("rename_custom_theme", expect.anything())

    act(() => buttonLabelled(`重新命名「${OCEAN.name}」`).click())
    const input = nameInput()
    act(() => typeInto(input, "深海"))
    await act(async () => press(input, "Enter"))
    expect(mocks.invoke).toHaveBeenCalledWith("rename_custom_theme", { id: OCEAN.id, name: "深海" })
    expect(mocks.invoke.mock.calls.filter(([cmd]) => cmd === "rename_custom_theme")).toHaveLength(1)
  })

  it("刪除前確認；正在使用時說明會改回預設主題，取消則不刪除", async () => {
    useCue.setState({ themeId: OCEAN.id, customThemes: [OCEAN] })
    await renderAppearance()

    await act(async () => buttonLabelled(`刪除「${OCEAN.name}」`).click())
    expect(mocks.askDialog).toHaveBeenCalledWith(
      expect.stringContaining("刪除後會改回預設主題"),
      expect.objectContaining({ title: "刪除主題", okLabel: "刪除" }),
    )
    expect(mocks.invoke).not.toHaveBeenCalledWith("delete_custom_theme", expect.anything())

    mocks.askDialog.mockResolvedValue(true)
    await act(async () => buttonLabelled(`刪除「${OCEAN.name}」`).click())
    expect(mocks.invoke).toHaveBeenCalledWith("delete_custom_theme", { id: OCEAN.id })
  })
})

describe("偏好設定分頁", () => {
  it("一般：預設開啟方式與視窗置頂", async () => {
    await renderPrefs("general", {
      get_prefs_overview: overview({ defaultOpenMode: "newTab" }),
      set_default_open_mode: null,
      set_always_on_top: { ...UI_PREFS, alwaysOnTop: true },
    })
    expect(radio("新分頁").checked).toBe(true)

    await act(async () => radio("記住上次選擇").click())
    expect(mocks.invoke).toHaveBeenCalledWith("set_default_open_mode", { mode: null })
    expect(radio("記住上次選擇").checked).toBe(true)

    expect(switchFor("視窗置頂").getAttribute("aria-checked")).toBe("false")
    await act(async () => switchFor("視窗置頂").click())
    expect(mocks.invoke).toHaveBeenCalledWith("set_always_on_top", { enabled: true })
    expect(switchFor("視窗置頂").getAttribute("aria-checked")).toBe("true")
  })

  it("一般：終端機不支援分頁或分割時說明會改開新視窗", async () => {
    const caps = { ...backendInfo().capabilities, split: false, newTab: false }
    await renderPrefs("general", { get_prefs_overview: overview({ backend: backendInfo({ capabilities: caps }) }) })
    expect(container.textContent).toContain("改以新視窗開啟")
  })

  it("終端機：切換後端並更新退回說明；沒有 iTerm2 時停用該選項", async () => {
    const missing = backendInfo({ id: "terminal", installed: { iterm2: false, terminalApp: true } })
    await renderPrefs("terminal", {
      get_prefs_overview: overview({
        terminalBackend: "iterm2",
        backend: { ...missing, fallback: "iterm2NotInstalled" },
      }),
      set_terminal_backend: missing,
    })
    expect(radio("iTerm2").disabled).toBe(true)
    expect(container.textContent).toContain("找不到 iTerm2，目前改用終端機。")

    await act(async () => radio("終端機").click())
    expect(mocks.invoke).toHaveBeenCalledWith("set_terminal_backend", { backend: "terminal" })
    expect(radio("終端機").checked).toBe(true)
    expect(container.textContent).not.toContain("找不到 iTerm2")
  })

  it("終端機：顯示 iTerm2 連線狀態與開啟引導，並即時更新", async () => {
    await renderPrefs("terminal", { get_iterm2_api_status: "notEnabledInIterm" })
    const status = container.querySelector('[role="status"]')
    expect(status?.textContent).toBe("尚未開啟 Python API")
    expect(container.textContent).toContain("Settings › General › Magic › Enable Python API")

    act(() => mocks.listeners.get(ITERM2_API_STATUS_CHANGED)?.({ payload: "connected" }))
    expect(status?.textContent).toBe("已連線")
    expect(container.textContent).not.toContain("Enable Python API")
  })

  it("通知：切換開關，並跟著其他視窗送來的變動更新", async () => {
    await renderPrefs("notifications", { set_notifications_enabled: { ...UI_PREFS, notificationsEnabled: false } })
    await act(async () => switchFor("macOS 通知").click())
    expect(mocks.invoke).toHaveBeenCalledWith("set_notifications_enabled", { enabled: false })
    expect(switchFor("macOS 通知").getAttribute("aria-checked")).toBe("false")

    act(() => mocks.listeners.get("ui-prefs-changed")?.({ payload: { ...UI_PREFS, soundEnabled: false } }))
    expect(switchFor("播放音效").getAttribute("aria-checked")).toBe("false")
  })

  it("進階：顯示 Hook 腳本路徑並在 Finder 開啟設定資料夾", async () => {
    await renderPrefs("advanced", { get_hook_script_path: "/Users/me/.cue/bin/cue-notify" })
    expect(container.textContent).toContain("/Users/me/.cue/bin/cue-notify")

    const reveal = [...container.querySelectorAll("button")].find((b) => b.textContent === "在 Finder 中顯示")
    await act(async () => reveal?.click())
    expect(mocks.invoke).toHaveBeenCalledWith("reveal_cue_dir", undefined)
  })

  it("外觀：拖曳不透明度滑桿寫入設定，保存的值回來後才跟著其他變動更新", async () => {
    useCue.setState({ themeId: "paper" })
    await renderPrefs("appearance", { get_theme_prefs: THEME_PREFS, get_system_appearance: "light" })
    const slider = opacitySlider()
    expect(slider.disabled).toBe(false)
    expect(slider.value).toBe("90")

    await act(async () => dragTo(slider, 75))
    expect(mocks.invoke).toHaveBeenCalledWith("set_opacity", { value: 0.75 })
    expect(slider.getAttribute("aria-valuetext")).toBe("75%")

    // 自己送出的值回來之前，其他值不會把拖曳中的滑桿拉走。
    act(() => mocks.listeners.get("theme-changed")?.({ payload: { ...THEME_PREFS, opacity: 0.8 } }))
    expect(slider.value).toBe("75")
    act(() => mocks.listeners.get("theme-changed")?.({ payload: { ...THEME_PREFS, opacity: 0.75 } }))
    act(() => mocks.listeners.get("theme-changed")?.({ payload: { ...THEME_PREFS, opacity: 0.8 } }))
    expect(slider.value).toBe("80")
  })

  it("外觀：實色主題停用不透明度滑桿並說明", async () => {
    useCue.setState({ themeId: "brutal" })
    await renderPrefs("appearance", { get_theme_prefs: THEME_PREFS, get_system_appearance: "light" })
    expect(opacitySlider().disabled).toBe(true)
    expect(opacitySlider().value).toBe("90")
    expect(container.textContent).toContain("此主題為實色風格，已停用毛玻璃與透明度")
  })

  it("變更失敗時顯示錯誤，下一次變更前清除", async () => {
    await renderPrefs("notifications")
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "set_sound_enabled") throw { kind: "io", message: "寫入失敗" }
      return UI_PREFS
    })
    await act(async () => switchFor("播放音效").click())
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("寫入失敗")

    await act(async () => switchFor("macOS 通知").click())
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })
})

describe("BottomBar", () => {
  it("設定按鈕開啟偏好設定視窗，不指定分頁", () => {
    act(() => root.render(<BottomBar />))
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="偏好設定"]')?.click())
    expect(mocks.invoke).toHaveBeenCalledWith("open_prefs", { tab: null })
  })

  it("開啟失敗時回報錯誤", async () => {
    mocks.invoke.mockRejectedValue({ kind: "io", message: "無法開啟偏好設定視窗" })
    act(() => root.render(<BottomBar />))
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="偏好設定"]')?.click())
    expect(useCue.getState().lastError).toEqual({ kind: "io", message: "無法開啟偏好設定視窗" })
  })
})
