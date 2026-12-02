import { useEffect, useSyncExternalStore } from "react"

/** 根元素上的 class，樣式表據此暫停所有角色動畫。 */
const PAUSED_CLASS = "is-paused"

function subscribe(onChange: () => void): () => void {
  document.addEventListener("visibilitychange", onChange)
  return () => document.removeEventListener("visibilitychange", onChange)
}

function isVisible(): boolean {
  return !document.hidden
}

/** 文件目前是否可見；視窗隱藏或最小化時為 `false`。 */
export function useDocumentVisibility(): boolean {
  return useSyncExternalStore(subscribe, isVisible, () => true)
}

/**
 * 文件不可見時在根元素加上 `is-paused`，可見時移除；元件卸載時一併移除。
 * 看不到的動畫照樣耗電，暫停後回來會從原本的相位接著播，不會跳格。
 */
export function usePauseAnimationsWhileHidden(): void {
  const visible = useDocumentVisibility()
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle(PAUSED_CLASS, !visible)
    return () => root.classList.remove(PAUSED_CLASS)
  }, [visible])
}
