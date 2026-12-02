import type { Status } from "../../../types"
import "../../../styles/newsroom.css"
import { IdlePose } from "./poses/Idle"

const IDLE_LABEL = "編輯靠在椅背上喝咖啡"

/**
 * 工作桌上的編輯角色。線條與色塊只讀角色色板變數，跟著主題換色。
 * 每種狀態都畫成小憩姿勢；`data-status` 讓樣式表依狀態掛動畫。
 */
export function Character({ status }: { status: Status }) {
  return (
    <svg viewBox="0 0 160 120" role="img" aria-label={IDLE_LABEL} data-status={status} className="char">
      <IdlePose />
    </svg>
  )
}
