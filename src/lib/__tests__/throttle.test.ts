import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { throttle } from "../throttle"

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("throttle", () => {
  it("第一次立刻執行，間隔內只在結束時補上最後一次", () => {
    const fn = vi.fn()
    const send = throttle(fn, 100)
    send(1)
    send(2)
    send(3)
    expect(fn.mock.calls).toEqual([[1]])

    vi.advanceTimersByTime(100)
    expect(fn.mock.calls).toEqual([[1], [3]])

    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it("停下超過一個間隔後，下一次呼叫又會立刻執行", () => {
    const fn = vi.fn()
    const send = throttle(fn, 100)
    send(1)
    vi.advanceTimersByTime(250)
    send(2)
    expect(fn.mock.calls).toEqual([[1], [2]])
  })

  it("flush 立刻送出等待中的呼叫，之後不再補送", () => {
    const fn = vi.fn()
    const send = throttle(fn, 100)
    send(1)
    send(2)
    send.flush()
    expect(fn.mock.calls).toEqual([[1], [2]])

    vi.advanceTimersByTime(300)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it("cancel 丟棄等待中的呼叫", () => {
    const fn = vi.fn()
    const send = throttle(fn, 100)
    send(1)
    send(2)
    send.cancel()
    vi.advanceTimersByTime(300)
    expect(fn.mock.calls).toEqual([[1]])
  })
})
