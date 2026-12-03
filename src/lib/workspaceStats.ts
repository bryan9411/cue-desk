import type { SessionNode } from "../types"

/** 會修改檔案的 AI 類型；zsh 與其他程式不算。 */
function isAi(node: SessionNode): boolean {
  return node.kind.type === "claude" || node.kind.type === "gemini"
}

function isActiveIn(workspaceId: string, node: SessionNode): boolean {
  return node.workspaceId === workspaceId && node.status !== "exited"
}

/**
 * 工作區內仍在執行的 AI 工作階段數。
 * 同一資料夾只有一個分支，兩個以上的 AI 同時改檔可能互相覆蓋，用來顯示警示與防呆提醒。
 */
export function activeAiCount(workspaceId: string, sessions: Iterable<SessionNode>): number {
  let count = 0
  for (const node of sessions) {
    if (isActiveIn(workspaceId, node) && isAi(node)) count++
  }
  return count
}

/** 工作區內是否已有這種 AI 在執行。 */
export function hasActiveAi(workspaceId: string, kind: "claude" | "gemini", sessions: Iterable<SessionNode>): boolean {
  for (const node of sessions) {
    if (isActiveIn(workspaceId, node) && node.kind.type === kind) return true
  }
  return false
}
