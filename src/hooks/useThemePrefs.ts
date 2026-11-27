import { useEffect, useState } from "react"
import { getThemePrefs, type ThemePrefs } from "../ipc/api"
import { onThemeChanged } from "../ipc/events"

/**
 * 目前的主題偏好，跟著 `theme-changed` 更新（任何視窗或選單改動都會同步）。
 * 取回初始值之前為 `null`；取不到時維持 `null`。
 */
export function useThemePrefs(): ThemePrefs | null {
  const [prefs, setPrefs] = useState<ThemePrefs | null>(null)

  useEffect(() => {
    let cancelled = false
    let received = false
    function handleChanged(next: ThemePrefs) {
      received = true
      setPrefs(next)
    }
    // 先訂閱再取初始值；等待期間已收到事件時，事件較新，捨棄取回的值。
    const stop = onThemeChanged(handleChanged)
    getThemePrefs()
      .then((initial) => {
        if (!cancelled && !received) setPrefs(initial)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      stop()
    }
  }, [])

  return prefs
}
