import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }))

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }))
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }))
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: "main", setTheme: vi.fn(async () => {}) }),
}))
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), ask: vi.fn() }))

import { DeskCard } from "../components/newsroom/DeskCard"
import { SessionNode } from "../components/sidebar/SessionNode"
import { useCue } from "../store/useCue"
import type { SessionNode as Node } from "../types"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

function node(id: string): Node {
  return {
    id,
    kind: { type: "zsh" },
    status: "idle",
    workspaceId: null,
    cwd: null,
    tty: id,
    label: id,
    defaultName: "zsh",
    locationHint: "視窗 1 · 分頁 1",
    windowId: 1,
    tabIndex: 1,
    alive: true,
  }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.invoke.mockReset().mockResolvedValue(undefined)
  useCue.setState({ selectedSessionId: null, recentSessionIds: [], screenCount: 1 })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function fire(button: HTMLButtonElement, type: "click" | "dblclick", detail: number) {
  await act(async () => {
    button.dispatchEvent(new MouseEvent(type, { bubbles: true, detail }))
  })
}

describe.each([
  ["側邊欄節點", SessionNode],
  ["編輯室卡片", DeskCard],
])("%s", (_, Component) => {
  async function renderTwo(): Promise<HTMLButtonElement[]> {
    const nodes = [node("a"), node("b")]
    await act(async () => root.render(nodes.map((n) => <Component key={n.id} node={n} />)))
    return [...container.querySelectorAll("button")]
  }

  it("單擊只選取，連續點不同的工作階段也不會跳到終端機", async () => {
    const [a, b] = await renderTwo()
    await fire(a, "click", 1)
    await fire(b, "click", 1)
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect([a, b].map((button) => button.getAttribute("aria-current"))).toEqual([null, "true"])
  })

  it("雙擊跳到終端機", async () => {
    const [a] = await renderTwo()
    await fire(a, "click", 1)
    await fire(a, "click", 2)
    await fire(a, "dblclick", 2)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith("focus_session", { id: "a" })
  })

  it("以鍵盤觸發時直接跳到終端機", async () => {
    const [, b] = await renderTwo()
    await fire(b, "click", 0)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith("focus_session", { id: "b" })
  })
})
