import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Character } from "../components/newsroom/characters/Character"
import type { Status } from "../types"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

function render(status: Status) {
  act(() => root.render(<Character status={status} seed="session-1" />))
}

function layers(): string[] {
  return Array.from(container.querySelectorAll("svg > g")).map((g) => g.getAttribute("class") ?? "")
}

describe("Character 狀態過場", () => {
  it("剛掛載時直接畫目前狀態，不播過場", () => {
    render("running")
    expect(layers()).toEqual(["char-pose"])
    expect(container.querySelector("svg")?.dataset.status).toBe("running")
  })

  it("狀態改變時新舊兩層交叉淡化，結束後只剩新的一層", () => {
    render("running")
    render("waiting")
    expect(layers()).toEqual(["char-pose char-pose-leave", "char-pose char-pose-enter"])
    expect(container.querySelector("svg")?.dataset.status).toBe("waiting")

    act(() => vi.advanceTimersByTime(250))
    expect(layers()).toEqual(["char-pose"])
  })

  it("過場中又變化時只保留最後兩個狀態，計時重新開始", () => {
    render("running")
    render("waiting")
    act(() => vi.advanceTimersByTime(200))
    render("done")
    expect(layers()).toHaveLength(2)
    expect(container.querySelector("svg")?.getAttribute("aria-label")).toBe("編輯站起來高舉雙手歡呼")

    act(() => vi.advanceTimersByTime(200))
    expect(layers()).toHaveLength(2)
    act(() => vi.advanceTimersByTime(50))
    expect(layers()).toEqual(["char-pose"])
  })

  it("重新掛載時以目前狀態渲染，不播過場", () => {
    render("running")
    render("waiting")
    act(() => root.unmount())
    root = createRoot(container)
    render("waiting")
    expect(layers()).toEqual(["char-pose"])
  })
})
