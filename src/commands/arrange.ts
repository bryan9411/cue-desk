// 整理終端機視窗的動作，由底部控制列、右鍵選單、快捷鈕與指令面板共用。失敗時一律 reject，由呼叫端顯示。
import { ask } from "@tauri-apps/plugin-dialog"
import { recallWorkspace, returnToScreen1, sendToScreen2, tidyTabs, type GatherOutcome } from "../ipc/api"
import { selectCapabilities, useCue } from "../store/useCue"
import type { SessionNode } from "../types"

/** 工作階段所在的視窗是否還有其他分頁。同一分頁的分割窗格不算。 */
export function sharesWindowWithOtherTabs(session: SessionNode, nodes: readonly SessionNode[]): boolean {
  return nodes.some((n) => n.alive && n.windowId === session.windowId && n.tabIndex !== session.tabIndex)
}

/** 只能移動整個視窗、而視窗裡還有其他分頁時先詢問；回傳是否繼續。 */
async function confirmMovingOtherTabs(session: SessionNode): Promise<boolean> {
  const state = useCue.getState()
  const movesWholeWindow = !selectCapabilities(state)?.preciseTabs
  if (!movesWholeWindow || !sharesWindowWithOtherTabs(session, Object.values(state.sessions))) return true
  return ask("將連同同視窗的其他分頁一起移動，要繼續嗎？", {
    title: "移動視窗",
    kind: "info",
    okLabel: "移動",
    cancelLabel: "取消",
  })
}

async function moveWindow(session: SessionNode, move: (sessionId: string) => Promise<void>): Promise<void> {
  if (!(await confirmMovingOtherTabs(session))) return
  await move(session.id)
  // 移動後 Rust 會聚焦這個工作階段。
  useCue.getState().noteSessionFocused(session.id)
}

/** 把工作階段所在的視窗滿版送到螢幕 2 並聚焦。 */
export function moveToScreen2(session: SessionNode): Promise<void> {
  return moveWindow(session, sendToScreen2)
}

/** 把工作階段所在的視窗收回螢幕 1 並聚焦。 */
export function moveToScreen1(session: SessionNode): Promise<void> {
  return moveWindow(session, returnToScreen1)
}

/** 收攏後需要說明的情況；視窗都照預期移動時為 `null`。 */
function gatherNotice({ gatheredWindows, mixedWindows }: GatherOutcome): string | null {
  if (mixedWindows > 0) return `${mixedWindows} 個視窗混有其他資料夾的終端機，已留在原位。`
  if (gatheredWindows === 0) return "沒有可以收攏的終端機視窗。"
  return null
}

async function gatherAndNotify(gather: () => Promise<GatherOutcome>): Promise<void> {
  const { setArrangeNotice } = useCue.getState()
  setArrangeNotice(null)
  setArrangeNotice(gatherNotice(await gather()))
}

/** 把所有工作區的專屬視窗收攏到螢幕 1。 */
export function tidyAllWindows(): Promise<void> {
  return gatherAndNotify(tidyTabs)
}

/** 只把這個工作區的專屬視窗收攏到螢幕 1。 */
export function recallWorkspaceWindows(workspaceId: string): Promise<void> {
  return gatherAndNotify(() => recallWorkspace(workspaceId))
}
