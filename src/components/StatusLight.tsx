// 工作階段狀態燈號。顏色之外再以形狀區分，色弱者也能分辨：
// - dot：running／waiting／done 實心圓、idle 空心圓、exited 虛線空心圓。
// - geometric：running 方形、waiting 菱形、done 實心圓，idle／exited 與 dot 相同。
import type { ReactElement } from "react"
import { useCssVar } from "../hooks/useCssVar"
import type { StatusShape } from "../themes/types"
import type { Status } from "../types"

const STATUS_TEXT: Record<Status, string> = {
  idle: "閒置",
  running: "執行中",
  waiting: "等你拍板",
  done: "完成",
  exited: "已關閉",
}

const STATUS_COLOR: Record<Status, string> = {
  idle: "text-status-idle",
  running: "text-status-running",
  waiting: "text-status-waiting",
  done: "text-status-done",
  exited: "text-status-exited",
}

// 以 10 × 10 的 viewBox 繪製；實心形狀的面積大致相同，切換主題時燈號的份量不會忽大忽小。
const SOLID_CIRCLE = <circle cx="5" cy="5" r="4.25" fill="currentColor" />
const HOLLOW_CIRCLE = <circle cx="5" cy="5" r="3.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
const DASHED_CIRCLE = (
  <circle cx="5" cy="5" r="3.75" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="1.6 1.4" />
)
const SQUARE = <rect x="1.25" y="1.25" width="7.5" height="7.5" fill="currentColor" />
const DIAMOND = <polygon points="5,0.25 9.75,5 5,9.75 0.25,5" fill="currentColor" />

const SHAPES: Record<StatusShape, Record<Status, ReactElement>> = {
  dot: {
    idle: HOLLOW_CIRCLE,
    running: SOLID_CIRCLE,
    waiting: SOLID_CIRCLE,
    done: SOLID_CIRCLE,
    exited: DASHED_CIRCLE,
  },
  geometric: {
    idle: HOLLOW_CIRCLE,
    running: SQUARE,
    waiting: DIAMOND,
    done: SOLID_CIRCLE,
    exited: DASHED_CIRCLE,
  },
}

/** 主題值不認得時（例如自訂主題寫錯）退回圓點。 */
function toStatusShape(value: string): StatusShape {
  return value === "geometric" ? "geometric" : "dot"
}

export function statusText(status: Status): string {
  return STATUS_TEXT[status]
}

interface StatusLightProps {
  status: Status
  size?: number
  /** 指定形狀，不跟隨目前的主題；用於以其他主題繪製的縮圖。 */
  shape?: StatusShape
}

export function StatusLight({ status, size = 10, shape: fixedShape }: StatusLightProps) {
  const themeShape = toStatusShape(useCssVar("--status-shape"))
  const shape = fixedShape ?? themeShape
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 10 10"
      role="img"
      aria-label={STATUS_TEXT[status]}
      data-shape={shape}
      className={`shrink-0 ${STATUS_COLOR[status]}`}
    >
      <title>{STATUS_TEXT[status]}</title>
      {SHAPES[shape][status]}
    </svg>
  )
}
