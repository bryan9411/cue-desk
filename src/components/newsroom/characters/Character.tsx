import type { CSSProperties, ReactElement } from "react"
import type { Status } from "../../../types"
import "../../../styles/newsroom.css"
import { DonePose } from "./poses/Done"
import { ExitedPose } from "./poses/Exited"
import { IdlePose } from "./poses/Idle"
import { RunningPose } from "./poses/Running"
import { WaitingPose } from "./poses/Waiting"

interface PoseDef {
  render: () => ReactElement
  label: string
}

const POSES: Record<Status, PoseDef> = {
  idle: { render: IdlePose, label: "編輯靠在椅背上喝咖啡" },
  running: { render: RunningPose, label: "編輯前傾在筆電前趕稿" },
  waiting: { render: WaitingPose, label: "編輯高舉手臂揮動，等你回應" },
  done: { render: DonePose, label: "編輯站起來高舉雙手歡呼" },
  exited: { render: ExitedPose, label: "座位空著，筆電已闔上" },
}

/**
 * 依工作階段 id 算出固定的負延遲，讓多張卡片的動畫從不同相位開始，不會整齊劃一地同步擺動。
 * 負值代表動畫一出現就已經跑到週期中段，不會先靜止一段時間。
 */
function animationPhase(seed: string): CSSProperties {
  let hash = 0
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return { "--char-delay": `-${(hash % 1000) / 1000}s` } as CSSProperties
}

/**
 * 工作桌上的編輯角色。線條與色塊只讀角色色板變數，跟著主題換色。
 * `seed` 通常是工作階段 id，用來錯開動畫相位。
 */
export function Character({ status, seed }: { status: Status; seed: string }) {
  const pose = POSES[status]
  const Pose = pose.render
  return (
    <svg
      viewBox="0 0 160 120"
      role="img"
      aria-label={pose.label}
      data-status={status}
      style={animationPhase(seed)}
      className="char"
    >
      <Pose />
    </svg>
  )
}
