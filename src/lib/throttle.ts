export interface Throttled<A extends unknown[]> {
  (...args: A): void
  /** 立刻送出還在等待的最後一次呼叫，例如元件卸載前不想漏掉最後的值。 */
  flush(): void
  /** 丟棄還在等待的呼叫。 */
  cancel(): void
}

/**
 * 節流：第一次呼叫立刻執行，之後每 `intervalMs` 最多執行一次，間隔內的呼叫只保留最後一次的參數，
 * 在間隔結束時補上，所以連續呼叫停下後最後的值一定會送出。
 */
export function throttle<A extends unknown[]>(fn: (...args: A) => void, intervalMs: number): Throttled<A> {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: A | null = null

  function clearTimer() {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  // 有等待中的參數就執行並開始新的間隔；沒有就結束節流，下一次呼叫又會立刻執行。
  function runPending() {
    timer = null
    if (pending === null) return
    const args = pending
    pending = null
    fn(...args)
    timer = setTimeout(runPending, intervalMs)
  }

  function throttled(...args: A) {
    pending = args
    if (timer === null) runPending()
  }

  throttled.flush = () => {
    clearTimer()
    runPending()
    clearTimer()
  }

  throttled.cancel = () => {
    clearTimer()
    pending = null
  }

  return throttled
}
