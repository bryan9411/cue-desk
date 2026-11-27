import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { StatusLight } from "../components/StatusLight"
import type { Status } from "../types"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.documentElement.style.removeProperty("--status-shape")
})

function render(status: Status) {
  act(() => root.render(<StatusLight status={status} />))
}

function shapeElement(): string {
  return container.querySelector("svg > :not(title)")?.tagName ?? ""
}

describe("StatusLight", () => {
  it("dot 主題全部畫成圓形，idle 空心、exited 虛線", () => {
    document.documentElement.style.setProperty("--status-shape", "dot")
    for (const status of ["running", "waiting", "done", "idle", "exited"] as const) {
      render(status)
      expect(shapeElement()).toBe("circle")
    }
    render("idle")
    expect(container.querySelector("circle")?.getAttribute("fill")).toBe("none")
    render("exited")
    expect(container.querySelector("circle")?.getAttribute("stroke-dasharray")).toBeTruthy()
  })

  it("geometric 主題以方形、菱形、圓形區分 running／waiting／done", () => {
    document.documentElement.style.setProperty("--status-shape", "geometric")
    render("running")
    expect(shapeElement()).toBe("rect")
    render("waiting")
    expect(shapeElement()).toBe("polygon")
    render("done")
    expect(shapeElement()).toBe("circle")
    render("idle")
    expect(container.querySelector("circle")?.getAttribute("fill")).toBe("none")
  })

  it("主題變更時跟著換形狀", async () => {
    document.documentElement.style.setProperty("--status-shape", "dot")
    render("running")
    expect(shapeElement()).toBe("circle")
    await act(async () => {
      document.documentElement.style.setProperty("--status-shape", "geometric")
    })
    expect(shapeElement()).toBe("rect")
  })

  it("不認得的值退回圓點", () => {
    document.documentElement.style.setProperty("--status-shape", "hexagon")
    render("running")
    expect(shapeElement()).toBe("circle")
  })

  it("以文字標示狀態", () => {
    render("waiting")
    expect(container.querySelector("svg")?.getAttribute("aria-label")).toBe("等你拍板")
  })
})
