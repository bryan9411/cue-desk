import type { MouseEvent } from "react"
import { useCue } from "../store/useCue"

/**
 * 單擊選取工作階段、雙擊跳到終端機。把 `activationProps` 展開到代表該工作階段的按鈕上。
 * 按 Enter 或空白鍵直接跳到終端機。
 */
export function useSessionActivation(sessionId: string, openTerminal: () => void) {
  const selected = useCue((s) => s.selectedSessionId === sessionId)
  const selectSession = useCue((s) => s.selectSession)

  function handleClick(event: MouseEvent) {
    selectSession(sessionId)
    // 鍵盤觸發的 click 點擊次數為 0，不會有後續的雙擊事件。
    if (event.detail === 0) openTerminal()
  }

  const activationProps = {
    onClick: handleClick,
    onDoubleClick: openTerminal,
    "aria-current": selected || undefined,
  }
  return { selected, activationProps }
}
