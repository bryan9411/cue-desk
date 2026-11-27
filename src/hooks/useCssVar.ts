// 讀取 `<html>` 上的 CSS Variable，主題套用或預覽時跟著更新。
import { useSyncExternalStore } from "react"

const listeners = new Set<() => void>()
let observer: MutationObserver | null = null

function notifyAll() {
  for (const listener of listeners) listener()
}

/**
 * 主題引擎把變數寫在 `<html>` 的 inline style，所以觀察它的屬性變動即可。
 * 所有使用者共用一個 observer，畫面上有很多狀態燈也只觀察一次。
 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!observer) {
    observer = new MutationObserver(notifyAll)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] })
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      observer?.disconnect()
      observer = null
    }
  }
}

export function readCssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/** 目前主題的變數值（去掉前後空白）；未定義時為空字串。 */
export function useCssVar(name: string): string {
  return useSyncExternalStore(subscribe, () => readCssVar(name))
}
