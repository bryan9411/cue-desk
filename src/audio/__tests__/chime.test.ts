import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** 只記錄建立了幾個振盪器的假 AudioContext。 */
class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  state: AudioContextState = "running"
  currentTime = 0
  destination = {}
  oscillators = 0
  resumeResult: Promise<void> = Promise.resolve()

  constructor() {
    FakeAudioContext.instances.push(this)
  }

  resume() {
    return this.resumeResult
  }

  createGain() {
    const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }
    return { gain: param, connect() {} }
  }

  createOscillator() {
    this.oscillators++
    return { type: "", frequency: { value: 0 }, connect() {}, start() {}, stop() {} }
  }
}

let now = 1000

async function loadChime() {
  vi.resetModules()
  return import("../chime")
}

function audio(): FakeAudioContext {
  return FakeAudioContext.instances[0]
}

beforeEach(() => {
  FakeAudioContext.instances = []
  now = 1000
  vi.stubGlobal("AudioContext", FakeAudioContext)
  vi.spyOn(performance, "now").mockImplementation(() => now)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("playDoneChime", () => {
  it("以兩個頻率疊成和音", async () => {
    const { playDoneChime } = await loadChime()
    playDoneChime()
    expect(audio().oscillators).toBe(2)
  })

  it("300ms 內重複呼叫只響一次", async () => {
    const { playDoneChime } = await loadChime()
    playDoneChime()
    now += 299
    playDoneChime()
    expect(audio().oscillators).toBe(2)
    now += 1
    playDoneChime()
    expect(audio().oscillators).toBe(4)
  })

  it("音訊尚未喚醒時，等恢復後才響", async () => {
    const { playDoneChime } = await loadChime()
    vi.stubGlobal(
      "AudioContext",
      class extends FakeAudioContext {
        state: AudioContextState = "suspended"
      },
    )
    playDoneChime()
    await Promise.resolve()
    await Promise.resolve()
    expect(audio().oscillators).toBe(2)
  })

  it("恢復得太晚時不補響過時的提示", async () => {
    const { playDoneChime } = await loadChime()
    let resolveResume = () => {}
    vi.stubGlobal(
      "AudioContext",
      class extends FakeAudioContext {
        state: AudioContextState = "suspended"
        resumeResult = new Promise<void>((resolve) => {
          resolveResume = resolve
        })
      },
    )
    playDoneChime()
    now += 501
    resolveResume()
    await Promise.resolve()
    await Promise.resolve()
    expect(audio().oscillators).toBe(0)
  })

  it("不支援 Web Audio 時不出錯", async () => {
    vi.stubGlobal("AudioContext", undefined)
    const { playDoneChime } = await loadChime()
    expect(() => playDoneChime()).not.toThrow()
  })
})

describe("unlockAudioOnFirstInteraction", () => {
  it("第一次互動時喚醒音訊，之後不再監聽", async () => {
    const { unlockAudioOnFirstInteraction } = await loadChime()
    const resume = vi.spyOn(FakeAudioContext.prototype, "resume")
    unlockAudioOnFirstInteraction()
    window.dispatchEvent(new Event("pointerdown"))
    window.dispatchEvent(new Event("keydown"))
    expect(resume).toHaveBeenCalledTimes(1)
  })

  it("提前取消時不喚醒", async () => {
    const { unlockAudioOnFirstInteraction } = await loadChime()
    const resume = vi.spyOn(FakeAudioContext.prototype, "resume")
    const stop = unlockAudioOnFirstInteraction()
    stop()
    window.dispatchEvent(new Event("keydown"))
    expect(resume).not.toHaveBeenCalled()
  })
})
