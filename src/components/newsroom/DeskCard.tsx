import { useEffect, useState } from "react"
import { moveToScreen2 } from "../../commands/arrange"
import { predictDispatch, sessionTarget } from "../../hooks/useDragDrop"
import { usePendingTask } from "../../hooks/usePendingTask"
import { useSessionActivation } from "../../hooks/useSessionActivation"
import { focusAndRemember, selectCapabilities, useCue } from "../../store/useCue"
import type { CueError, SessionNode } from "../../types"
import { SendToScreenButton } from "../SendToScreenButton"
import { kindLabel, WaitingEdge } from "../sidebar/SessionNode"
import { DropHint } from "../sidebar/DropHint"
import { StatusLight, statusText } from "../StatusLight"
import { Character } from "./characters/Character"

type Message = { tone: "error" | "info"; text: string }

const MESSAGE_COLOR: Record<Message["tone"], string> = {
  error: "text-status-waiting",
  info: "text-muted",
}

const DROP_ACCEPT_TEXT = "放開後填入路徑，不會送出 Enter"

// 框線粗細與樣式也由主題決定（例如 blueprint 的虛線、bauhaus 的粗線）。
const CARD_CLASS =
  "relative flex w-full flex-col gap-1.5 rounded-lg border-border-subtle p-3 text-left shadow-panel [border-style:var(--border-style)] [border-width:var(--border-width)] hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring active:bg-selected"

/** 選取時改用選中底色；拖曳懸停時加上虛線外框，不能放下時改用警示色。 */
function cardClass(selected: boolean, dragOver: boolean, rejected: boolean): string {
  const base = `${CARD_CLASS} ${selected ? "bg-selected" : "bg-surface"}`
  if (!dragOver) return base
  const color = rejected ? "outline-status-waiting" : "outline-accent"
  return `${base} outline-1 outline-offset-2 outline-dashed ${color}`
}

/**
 * 編輯室舞台上的一張工作桌：上半部是角色插畫，下方為狀態、類型、名稱與位置提示。
 * 單擊選取、雙擊跳到終端機；也是拖檔派工的落點，規則與側邊欄節點相同。
 */
export function DeskCard({ node }: { node: SessionNode }) {
  const caps = useCue(selectCapabilities)
  const [message, setMessage] = useState<Message | null>(null)
  const { pending, run } = usePendingTask()
  const dropTarget = sessionTarget(node.id)
  const dragOver = useCue((s) => s.dropTarget === dropTarget)
  const dropFeedback = useCue((s) => (s.dropFeedback?.target === dropTarget ? s.dropFeedback : null))

  // 側邊欄的同一個節點也會收到這筆結果；兩邊同時顯示，使用者在哪裡放下就在哪裡看到。
  useEffect(() => {
    if (!dropFeedback) return
    setMessage({ tone: dropFeedback.tone, text: dropFeedback.text })
    useCue.getState().setDropFeedback(null)
  }, [dropFeedback])

  const name = node.label ?? node.defaultName
  const dropRejection = dragOver ? predictDispatch(caps, node) : null

  function showError(error: CueError) {
    setMessage({ tone: "error", text: error.message })
  }

  function runAction(action: () => Promise<void>) {
    run(async () => {
      setMessage(null)
      await action()
    }, showError)
  }

  function focus() {
    runAction(() => focusAndRemember(node.id))
  }

  const { selected, activationProps } = useSessionActivation(node.id, focus)

  function sendToScreen2() {
    runAction(() => moveToScreen2(node))
  }

  function renderFeedback() {
    if (dragOver) {
      return <DropHint tone={dropRejection ? "reject" : "accept"} text={dropRejection ?? DROP_ACCEPT_TEXT} />
    }
    if (!message) return null
    const role = message.tone === "error" ? "alert" : "status"
    return (
      <p role={role} className={`text-[12px] leading-4 ${MESSAGE_COLOR[message.tone]}`}>
        {message.text}
      </p>
    )
  }

  return (
    <li data-drop-target={dropTarget} className="group/session relative flex min-w-0 flex-col gap-1.5">
      <button
        type="button"
        {...activationProps}
        aria-busy={pending || undefined}
        className={cardClass(selected, dragOver, dropRejection !== null)}
      >
        {node.status === "waiting" && <WaitingEdge className="inset-y-3" />}
        <Character status={node.status} seed={node.id} />
        <span className="flex items-center gap-2">
          <StatusLight status={node.status} size={12} />
          <span aria-hidden className="text-[12px] leading-4 text-muted">
            {statusText(node.status)}
          </span>
          <span className="ml-auto shrink-0 rounded-sm border border-border-subtle px-1 font-mono text-[11px] leading-4 text-muted">
            {kindLabel(node.kind)}
          </span>
        </span>
        <span className="truncate text-[15px] leading-5 font-medium text-primary">{name}</span>
        <span className="truncate font-mono text-[11px] leading-4 text-muted" title={node.locationHint}>
          {node.locationHint}
        </span>
      </button>
      <SendToScreenButton node={node} disabled={pending} onSend={sendToScreen2} className="top-2 right-2" />
      {renderFeedback()}
    </li>
  )
}
