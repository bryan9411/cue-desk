import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }))

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }))
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }))
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: "main", setTheme: vi.fn(async () => {}) }),
}))
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), ask: vi.fn() }))

import { CreateSessionModal } from "../components/CreateSessionModal"
import { useCue } from "../store/useCue"
import type { SessionKind, SessionNode, Status, Workspace } from "../types"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

function workspace(id: string): Workspace {
  return { id, path: `/proj/${id}`, name: id, collapsed: false, branch: "main", detached: false }
}

function session(workspaceId: string, kind: SessionKind, status: Status = "idle"): SessionNode {
  return {
    id: `${workspaceId}-${kind.type}`,
    kind,
    status,
    workspaceId,
    cwd: `/proj/${workspaceId}`,
    tty: "ttys001",
    label: null,
    defaultName: kind.type,
    locationHint: "視窗 1 · 分頁 1",
    windowId: 1,
    tabIndex: 1,
    alive: status !== "exited",
  }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.invoke.mockReset().mockResolvedValue("new")
  // jsdom 沒有實作 <dialog> 的開關。
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function renderModal(...sessions: SessionNode[]) {
  useCue.setState({
    workspaces: [workspace("a"), workspace("b")],
    sessions: Object.fromEntries(sessions.map((s) => [s.id, s])),
  })
  await act(async () => root.render(<CreateSessionModal workspaceId="a" />))
}

function kindRadio(kind: string): HTMLInputElement {
  const radio = container.querySelector<HTMLInputElement>(`input[name="kind"][value="${kind}"]`)
  if (!radio) throw new Error(`找不到類型 ${kind}`)
  return radio
}

async function selectWorkspace(id: string) {
  const select = container.querySelector("select")
  if (!select) throw new Error("找不到工作區選單")
  await act(async () => {
    select.value = id
    select.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

it.each([
  ["claude", "gemini"],
  ["gemini", "claude"],
] as const)("工作區已有 %s 時停用它並說明原因，%s 仍可新增", async (running, other) => {
  await renderModal(session("a", { type: running }))
  expect(kindRadio(running).disabled).toBe(true)
  expect(kindRadio(other).disabled).toBe(false)
  expect(kindRadio("zsh").disabled).toBe(false)
  expect(container.textContent).toContain(`已有 ${running} 在執行`)
})

it("已有 claude 時預設改選 zsh，送出時不會再開一個 claude", async () => {
  await renderModal(session("a", { type: "claude" }))
  expect(kindRadio("zsh").checked).toBe(true)
  await act(async () => container.querySelector("form")?.requestSubmit())
  expect(mocks.invoke).toHaveBeenCalledWith("create_session", expect.objectContaining({ kind: "zsh" }))
})

it("已有 zsh 時不限制", async () => {
  await renderModal(session("a", { type: "zsh" }))
  expect(kindRadio("claude").disabled).toBe(false)
  expect(kindRadio("gemini").disabled).toBe(false)
  expect(kindRadio("zsh").disabled).toBe(false)
})

it("換到沒有 claude 的工作區後恢復原本的選擇", async () => {
  await renderModal(session("a", { type: "claude" }))
  await selectWorkspace("b")
  expect(kindRadio("claude").disabled).toBe(false)
  expect(kindRadio("claude").checked).toBe(true)
})

it("其他工作區的 claude 與已結束的 claude 不影響", async () => {
  await renderModal(session("b", { type: "claude" }), session("a", { type: "claude" }, "exited"))
  expect(kindRadio("claude").disabled).toBe(false)
  expect(kindRadio("claude").checked).toBe(true)
})
