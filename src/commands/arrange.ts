// 整理終端機視窗的動作，由底部控制列、右鍵選單、快捷鈕與指令面板共用。失敗時一律 reject，由呼叫端顯示。
import { ask } from "@tauri-apps/plugin-dialog"
import {
  mergeAllTabs,
  mergeWorkspaceTabs,
  recallWorkspace,
  returnToScreen1,
  sendToScreen2,
  tidyTabs,
  type GatherOutcome,
  type MergeTabsOutcome,
} from "../ipc/api"
import { selectCapabilities, useCue, type CueState } from "../store/useCue"
import type { SessionNode } from "../types"

const ENABLE_MERGING_HINT = "在 iTerm2 的 Settings › General › Magic 勾選 Enable Python API，就能合併成分頁。"

/** 能不能單獨搬動一個分頁；不能時只能移動整個視窗。 */
export function selectCanMoveTabs(state: CueState): boolean {
  return selectCapabilities(state)?.preciseTabs ?? false
}

/** 「分頁整理」目前會做的事。 */
export function selectTidyDescription(state: CueState): string {
  return selectCanMoveTabs(state) ? "把所有終端機合併成一個視窗的分頁" : "依工作區把終端機視窗收攏到螢幕 1"
}

/** 工作階段所在的視窗是否還有其他分頁。同一分頁的分割窗格不算。 */
export function sharesWindowWithOtherTabs(session: SessionNode, nodes: readonly SessionNode[]): boolean {
  return nodes.some((n) => n.alive && n.windowId === session.windowId && n.tabIndex !== session.tabIndex)
}

/** 只能移動整個視窗、而視窗裡還有其他分頁時先詢問；回傳是否繼續。 */
async function confirmMovingOtherTabs(session: SessionNode): Promise<boolean> {
  const state = useCue.getState()
  if (selectCanMoveTabs(state) || !sharesWindowWithOtherTabs(session, Object.values(state.sessions))) return true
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

/** 把工作階段送到螢幕 2 並聚焦，視窗維持原本大小。 */
export function moveToScreen2(session: SessionNode): Promise<void> {
  return moveWindow(session, sendToScreen2)
}

/** 把工作階段收回螢幕 1 並聚焦，視窗維持原本大小。 */
export function moveToScreen1(session: SessionNode): Promise<void> {
  return moveWindow(session, returnToScreen1)
}

/** 收攏後需要說明的情況；視窗都照預期移動時為 `null`。 */
function gatherNotice({ gatheredWindows, mixedWindows }: GatherOutcome): string | null {
  if (mixedWindows > 0) return `${mixedWindows} 個視窗混有其他資料夾的終端機，已留在原位。`
  if (gatheredWindows === 0) return "沒有可以收攏的終端機視窗。"
  return null
}

/** 執行整理並顯示它回傳的說明；`null` 表示沒有需要說明的事。 */
async function arrangeAndNotify(arrange: () => Promise<string | null>): Promise<void> {
  const { setArrangeNotice } = useCue.getState()
  setArrangeNotice(null)
  setArrangeNotice(await arrange())
}

async function mergeIntoOneWindow(): Promise<string | null> {
  const movedTabs = await mergeAllTabs()
  return movedTabs === 0 ? "沒有需要合併的終端機視窗。" : null
}

async function gatherAllWindows(): Promise<string | null> {
  const notice = gatherNotice(await tidyTabs())
  const canEnableMerging = useCue.getState().backend?.id === "iterm2"
  return notice ?? (canEnableMerging ? ENABLE_MERGING_HINT : null)
}

/** 分頁整理：把所有終端機合併成一個視窗的分頁；終端機不支援時改為把視窗收攏到螢幕 1。 */
export function tidyAllWindows(): Promise<void> {
  return arrangeAndNotify(selectCanMoveTabs(useCue.getState()) ? mergeIntoOneWindow : gatherAllWindows)
}

/** 只把這個工作區的專屬視窗收攏到螢幕 1。 */
export function recallWorkspaceWindows(workspaceId: string): Promise<void> {
  return arrangeAndNotify(async () => gatherNotice(await recallWorkspace(workspaceId)))
}

/** 合併後需要說明的情況；分頁都照預期合併時為 `null`。 */
function mergeNotice({ movedTabs, mixedTabs }: MergeTabsOutcome): string | null {
  if (mixedTabs > 0) return `${mixedTabs} 個分頁混有其他資料夾的窗格，已留在原位。`
  if (movedTabs === 0) return "沒有需要合併的分頁。"
  return null
}

/** 只把這個工作區的分頁合併到同一個視窗，並放回螢幕 1。 */
export function mergeWorkspaceIntoOneWindow(workspaceId: string): Promise<void> {
  return arrangeAndNotify(async () => mergeNotice(await mergeWorkspaceTabs(workspaceId)))
}
