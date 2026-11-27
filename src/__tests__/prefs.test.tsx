import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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

import { BottomBar } from "../components/sidebar/BottomBar"
import { PREFS_TAB } from "../ipc/events"
import { PrefsApp } from "../prefs/PrefsApp"
import { useCue } from "../store/useCue"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.invoke.mockReset().mockResolvedValue(undefined)
  mocks.listeners.clear()
  useCue.setState({ lastError: null })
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
