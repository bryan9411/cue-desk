// 工作階段完成時的提示音：兩個正弦波疊成五度和音，短 attack／release 避免爆音。

const FREQUENCIES_HZ = [880, 1320]
const DURATION_S = 0.12
const ATTACK_S = 0.008
const PEAK_GAIN = 0.12
/** 指數衰減不能到 0，衰減到這個值已聽不見。 */
const SILENT_GAIN = 0.0001
/** 多個工作階段幾乎同時完成時只響一次。 */
const THROTTLE_MS = 300
/**
 * 音訊還沒喚醒時要等使用者互動才會恢復；超過這段時間才恢復就不補響，
 * 避免使用者之後第一次點擊時突然響起一聲過時的提示。
 */
const STALE_AFTER_MS = 500

let context: AudioContext | null = null
let lastRequestedAt = Number.NEGATIVE_INFINITY

/** 共用的 `AudioContext`；環境不支援 Web Audio 時為 `null`。 */
function audioContext(): AudioContext | null {
  if (context) return context
  if (typeof AudioContext === "undefined") return null
  context = new AudioContext()
  return context
}

/**
 * WebView 要求使用者互動後音訊才能出聲：第一次 `pointerdown`／`keydown` 時喚醒，之後移除監聽。
 * 回傳的函式可提前移除監聽。
 */
export function unlockAudioOnFirstInteraction(): () => void {
  function unlock() {
    stop()
    void audioContext()?.resume()
  }
  function stop() {
    window.removeEventListener("pointerdown", unlock, true)
    window.removeEventListener("keydown", unlock, true)
  }
  window.addEventListener("pointerdown", unlock, true)
  window.addEventListener("keydown", unlock, true)
  return stop
}

/** 播放完成提示音。`THROTTLE_MS` 內重複呼叫只響一次。 */
export function playDoneChime() {
  const requestedAt = performance.now()
  if (requestedAt - lastRequestedAt < THROTTLE_MS) return
  const ctx = audioContext()
  if (!ctx) return
  lastRequestedAt = requestedAt
  if (ctx.state === "running") {
    schedule(ctx)
    return
  }
  ctx
    .resume()
    .then(() => {
      if (performance.now() - requestedAt <= STALE_AFTER_MS) schedule(ctx)
    })
    .catch(ignoreResumeError)
}

/** 無法喚醒音訊時只是不出聲，燈號仍會更新。 */
function ignoreResumeError() {}

function schedule(ctx: AudioContext) {
  const start = ctx.currentTime
  const end = start + DURATION_S
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0, start)
  gain.gain.linearRampToValueAtTime(PEAK_GAIN, start + ATTACK_S)
  gain.gain.exponentialRampToValueAtTime(SILENT_GAIN, end)
  gain.connect(ctx.destination)
  for (const frequency of FREQUENCIES_HZ) {
    const oscillator = ctx.createOscillator()
    oscillator.type = "sine"
    oscillator.frequency.value = frequency
    oscillator.connect(gain)
    oscillator.start(start)
    oscillator.stop(end)
  }
}
