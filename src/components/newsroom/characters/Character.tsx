import { useEffect, useState, type CSSProperties, type ReactElement } from "react"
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

/** 換姿勢時新舊兩張圖交叉淡化的時間；樣式表的過場動畫長度與此相同。 */
const TRANSITION_MS = 250

/**
 * 記住目前畫出的狀態與正在淡出的上一個狀態。只在元件存活期間的狀態改變才產生過場，
 * 所以剛掛載（例如窄版切回寬版）時直接以目前狀態渲染。
 * 過場中又變化時，淡出層改成剛才的狀態，更早的直接丟掉，畫面上最多兩層。
 */
function useStatusTransition(status: Status): { current: Status; leaving: Status | null } {
  const [current, setCurrent] = useState(status)
  const [leaving, setLeaving] = useState<Status | null>(null)

  if (status !== current) {
    setLeaving(current)
    setCurrent(status)
  }

  // 以計時器收掉淡出層，不等 animationend：減少動態時沒有動畫，事件不會觸發。
  useEffect(() => {
    if (leaving === null) return
    const timer = window.setTimeout(() => setLeaving(null), TRANSITION_MS)
    return () => window.clearTimeout(timer)
  }, [leaving, current])

  return { current, leaving }
}

function enteringClass(transitioning: boolean): string {
  return transitioning ? "char-pose char-pose-enter" : "char-pose"
}

/**
 * 工作桌上的編輯角色。線條與色塊只讀角色色板變數，跟著主題換色。
 * `seed` 通常是工作階段 id，用來錯開動畫相位。
 */
export function Character({ status, seed }: { status: Status; seed: string }) {
  const { current, leaving } = useStatusTransition(status)
  const pose = POSES[current]
  const Pose = pose.render
  const LeavingPose = leaving && POSES[leaving].render
  return (
    <svg
      viewBox="0 0 160 120"
      role="img"
      aria-label={pose.label}
      data-status={current}
      style={animationPhase(seed)}
      className="char"
    >
      {LeavingPose && (
        <g key={`leaving-${leaving}`} aria-hidden className="char-pose char-pose-leave">
          <LeavingPose />
        </g>
      )}
      <g key={current} className={enteringClass(leaving !== null)}>
        <Pose />
      </g>
    </svg>
  )
}
