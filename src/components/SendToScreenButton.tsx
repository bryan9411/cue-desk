import type { HTMLAttributes } from "react"
import { isLive, selectHasSecondScreen, useCue } from "../store/useCue"
import type { SessionNode } from "../types"
import { Monitor } from "./icons/Icons"

interface Props extends Omit<HTMLAttributes<HTMLButtonElement>, "onClick" | "children"> {
  node: SessionNode
  disabled: boolean
  onSend: () => void
}

/**
 * 「送到螢幕 2」快捷鈕：滑鼠移到工作階段上或以鍵盤聚焦時才浮出，只有一個螢幕或工作階段已結束時不渲染。
 * 以絕對定位疊在右上角，外層容器要有 `group/session relative`；`className` 決定離邊緣的距離。
 */
export function SendToScreenButton({ node, disabled, onSend, className = "", ...rest }: Props) {
  const hasSecondScreen = useCue(selectHasSecondScreen)
  if (!hasSecondScreen || !isLive(node)) return null

  return (
    <button
      type="button"
      {...rest}
      onClick={onSend}
      disabled={disabled}
      aria-label={`把 ${node.label ?? node.defaultName} 送到螢幕 2 對照`}
      title="送到螢幕 2 對照"
      className={`absolute rounded-sm bg-surface p-1 text-muted opacity-0 group-hover/session:opacity-100 hover:bg-selected hover:text-primary focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus-ring ${className}`}
    >
      <Monitor size={14} />
    </button>
  )
}
