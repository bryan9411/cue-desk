import { create } from "zustand"
import { focusSession, toCueError, type CustomTheme, type Layout, type OpenMode, type UiPrefs } from "../ipc/api"
import type {
  BackendInfo,
  BranchChange,
  Capabilities,
  CueError,
  SessionNode,
  Snapshot,
  Status,
  StatusUpdate,
  Workspace,
} from "../types"

/**
 * 視窗內容寬度達到這個值就是寬版。必須與後端判斷型態的寬度相同，
 * 否則保存位置大小時歸到的型態會和畫面上的不一致。
 */
export const WIDE_LAYOUT_QUERY = "(min-width: 640px)"

/** 依目前視窗寬度判斷型態；沒有 `matchMedia` 的環境（測試）視為窄版。 */
export function currentLayout(): Layout {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "narrow"
  return window.matchMedia(WIDE_LAYOUT_QUERY).matches ? "wide" : "narrow"
}

/** 最近聚焦紀錄最多保留的筆數；已不存在的節點不會主動清除，靠這個上限淘汰。 */
const RECENT_FOCUS_LIMIT = 100

/** 放下檔案後的結果，顯示在對應的落點。 */
export interface DropFeedback {
  /** 落點（`workspace-list` 或 `session:<id>`）。 */
  target: string
  tone: "error" | "info"
  text: string
}

/**
 * 判斷快照與狀態事件新舊所需的紀錄。兩者走不同管道送來，抵達順序不一定等於發生順序，
 * 只靠版本號決定誰蓋過誰。
 */
export interface StatusSync {
  /** 已套用快照中最大的狀態版本號；版本號不大於它的事件都已反映在快照裡。 */
  snapshotRevision: number
  /** 各節點最後套用的事件版本號（只留比快照新的）。 */
  nodeRevisions: Record<string, number>
  /** 節點還不在 store 時收到的事件（例如比初始快照先到），下一份快照套用後再補上。 */
  pending: StatusUpdate[]
}

const EMPTY_STATUS_SYNC: StatusSync = { snapshotRevision: 0, nodeRevisions: {}, pending: [] }

/** 一次由狀態事件造成的狀態轉變。 */
export interface StatusTransition {
  sessionId: string
  from: Status
  to: Status
}

// 所有 session 狀態更新只經由 applySnapshot() 與 applyStatusUpdate()，不要在別處直接改 sessions。
export interface CueState {
  /** 依設定檔順序的工作區。 */
  workspaces: Workspace[]
  /** 所有節點，以 id 為 key。 */
  sessions: Record<string, SessionNode>
  /** 「未歸類」區要顯示的節點 id。 */
  unclassified: string[]
  /**
   * 各節點最近一次經 `applyStatusUpdate` 改變狀態前的狀態，用來判斷這次是從哪個狀態轉過來的
   * （例如 running → waiting 才提示）。快照帶來的狀態不記錄。
   */
  previousStatus: Record<string, Status>
  statusSync: StatusSync
  /** 尚未取得快照前為 `null`。 */
  backend: BackendInfo | null
  /** 建立工作階段 Modal 的預設開啟方式；沒有設定也沒用過時為 `null`。 */
  preferredOpenMode: OpenMode | null
  /** 最近一次全域錯誤（例如無法取得快照）；個別節點的操作錯誤由元件自行顯示。 */
  lastError: CueError | null
  /** 建立工作階段 Modal 要預選的工作區與開啟方式（省略時用預設開啟方式）；`null` 為未開啟。 */
  createModal: { workspaceId: string; mode?: OpenMode } | null
  /** 指令面板是否開啟。 */
  commandPaletteOpen: boolean
  /** 拖曳中游標所在的落點；沒有拖曳或不在落點上時為 `null`。 */
  dropTarget: string | null
  /** 最近一次放下的結果；工作階段節點顯示後即清除。 */
  dropFeedback: DropFeedback | null
  /** 已提交的主題 id（預覽中的主題不算）；主題引擎套用第一個主題前為 `null`。 */
  themeId: string | null
  /** 使用者匯入的「我的主題」，依建立順序；尚未取得或取不到時為空陣列。 */
  customThemes: CustomTheme[]
  /** 目前的視窗型態，跟隨視窗寬度；切換只改變畫面配置，其他狀態完全保留。 */
  layout: Layout
  /** 置頂與音效開關；尚未從後端取得前為 `null`。 */
  uiPrefs: UiPrefs | null
  /** 在 Cue 裡選取的工作階段 id；只影響標示，不代表終端機目前的焦點。 */
  selectedSessionId: string | null
  /** 透過 Cue 聚焦過的工作階段 id，最近的在前。在終端機裡直接切換的不會記錄。 */
  recentSessionIds: string[]
  /** 螢幕數量；尚未取得前視為一個，雙螢幕操作先不顯示。 */
  screenCount: number
  /** 最近一次收攏視窗後要告訴使用者的事，顯示在底部控制列；沒有時為 `null`。 */
  arrangeNotice: string | null

  /** 以 Rust 送來的完整快照取代目前狀態。 */
  applySnapshot: (snapshot: Snapshot) => void
  /**
   * 套用單一工作階段的狀態變動並記錄前一個狀態。比已套用的快照或事件舊時忽略；
   * 節點還不存在時暫存到下一份快照。回傳這次造成的狀態轉變；狀態沒變、被忽略或暫存時為 `null`。
   */
  applyStatusUpdate: (update: StatusUpdate) => StatusTransition | null
  /** 套用單一工作區的分支變動；工作區不存在或值相同時不改變狀態。 */
  applyBranchUpdate: (change: BranchChange) => void
  setLastError: (error: CueError | null) => void
  /** 把任何 rejection 轉成 `CueError` 後設為全域錯誤；當作 `.catch()` 的處理函式使用。 */
  reportError: (error: unknown) => void
  openCreateModal: (workspaceId: string, mode?: OpenMode) => void
  closeCreateModal: () => void
  /** 已開啟時不變。 */
  openCommandPalette: () => void
  closeCommandPalette: () => void
  setDropTarget: (target: string | null) => void
  setDropFeedback: (feedback: DropFeedback | null) => void
  /** 只記錄 id；套用到畫面由主題引擎負責。 */
  setThemeId: (themeId: string) => void
  /** 以 Rust 送來的完整清單取代「我的主題」。 */
  setCustomThemes: (customThemes: CustomTheme[]) => void
  setLayout: (layout: Layout) => void
  /** 以後端回傳的開關取代目前值。 */
  setUiPrefs: (uiPrefs: UiPrefs) => void
  selectSession: (id: string) => void
  /** 把工作階段移到最近聚焦紀錄的最前面。 */
  noteSessionFocused: (id: string) => void
  setScreenCount: (screenCount: number) => void
  setArrangeNotice: (arrangeNotice: string | null) => void
}

export const useCue = create<CueState>()((set, get) => ({
  workspaces: [],
  sessions: {},
  unclassified: [],
  previousStatus: {},
  statusSync: EMPTY_STATUS_SYNC,
  backend: null,
  preferredOpenMode: null,
  lastError: null,
  createModal: null,
  commandPaletteOpen: false,
  dropTarget: null,
  dropFeedback: null,
  themeId: null,
  customThemes: [],
  layout: currentLayout(),
  uiPrefs: null,
  selectedSessionId: null,
  recentSessionIds: [],
  screenCount: 1,
  arrangeNotice: null,

  applySnapshot: (snapshot) =>
    set((state) => ({
      ...statusesFromSnapshot(state, snapshot),
      workspaces: snapshot.workspaces,
      unclassified: snapshot.unclassified,
      backend: snapshot.backend,
      preferredOpenMode: snapshot.preferredOpenMode,
    })),
  applyStatusUpdate: (update) => {
    const before = get().sessions[update.sessionId]?.status
    set((state) => withStatusUpdate(state, update))
    const after = get().sessions[update.sessionId]?.status
    if (before === undefined || after === undefined || before === after) return null
    return { sessionId: update.sessionId, from: before, to: after }
  },
  applyBranchUpdate: ({ workspaceId, branch, detached }) =>
    set((state) => {
      const index = state.workspaces.findIndex((w) => w.id === workspaceId)
      const current = state.workspaces[index]
      const unchanged = current && current.branch === branch && current.detached === detached
      if (!current || unchanged) return state
      const workspaces = state.workspaces.slice()
      workspaces[index] = { ...current, branch, detached }
      return { workspaces }
    }),
  setLastError: (lastError) => set({ lastError }),
  reportError: (error) => set({ lastError: toCueError(error) }),
  openCreateModal: (workspaceId, mode) => set({ createModal: { workspaceId, mode } }),
  closeCreateModal: () => set({ createModal: null }),
  openCommandPalette: () => set({ commandPaletteOpen: true }),
  closeCommandPalette: () => set({ commandPaletteOpen: false }),
  // 拖曳中每次游標移動都會呼叫，落點沒變時不更新狀態。
  setDropTarget: (dropTarget) => set((state) => (state.dropTarget === dropTarget ? state : { dropTarget })),
  setDropFeedback: (dropFeedback) => set({ dropFeedback }),
  setThemeId: (themeId) => set((state) => (state.themeId === themeId ? state : { themeId })),
  setCustomThemes: (customThemes) => set({ customThemes }),
  setLayout: (layout) => set((state) => (state.layout === layout ? state : { layout })),
  setUiPrefs: (uiPrefs) => set({ uiPrefs }),
  selectSession: (selectedSessionId) => set({ selectedSessionId }),
  noteSessionFocused: (id) =>
    set((state) => {
      if (state.recentSessionIds[0] === id) return state
      const rest = state.recentSessionIds.filter((recent) => recent !== id)
      return { recentSessionIds: [id, ...rest].slice(0, RECENT_FOCUS_LIMIT) }
    }),
  setScreenCount: (screenCount) => set({ screenCount }),
  setArrangeNotice: (arrangeNotice) => set({ arrangeNotice }),
}))

// ---- 快照與狀態事件的合併 ----

type StatusSlice = Pick<CueState, "sessions" | "previousStatus" | "statusSync">

/** 套用一則狀態事件；沒有任何變動時回傳原本的 `slice`。 */
function withStatusUpdate(slice: StatusSlice, update: StatusUpdate): StatusSlice {
  const { sessions, previousStatus, statusSync } = slice
  if (update.revision <= statusSync.snapshotRevision) return slice
  const node = sessions[update.sessionId]
  if (!node) {
    return { sessions, previousStatus, statusSync: { ...statusSync, pending: [...statusSync.pending, update] } }
  }
  const appliedRevision = statusSync.nodeRevisions[update.sessionId] ?? 0
  if (update.revision <= appliedRevision) return slice
  const nextSync = {
    ...statusSync,
    nodeRevisions: { ...statusSync.nodeRevisions, [update.sessionId]: update.revision },
  }
  if (node.status === update.status) return { sessions, previousStatus, statusSync: nextSync }
  return {
    sessions: { ...sessions, [update.sessionId]: { ...node, status: update.status } },
    previousStatus: { ...previousStatus, [update.sessionId]: node.status },
    statusSync: nextSync,
  }
}

/**
 * 以快照取代所有節點。已套用過比快照新的事件的節點保留事件帶來的狀態；
 * 暫存的事件只補上比快照新、且節點已出現的，其餘丟棄。
 */
function statusesFromSnapshot(state: StatusSlice, snapshot: Snapshot): StatusSlice {
  const { nodeRevisions, pending } = state.statusSync
  const sessions: Record<string, SessionNode> = {}
  const newerRevisions: Record<string, number> = {}
  for (const node of snapshot.sessions) {
    const applied = nodeRevisions[node.id]
    const current = state.sessions[node.id]
    if (current && applied !== undefined && applied > snapshot.statusRevision) {
      sessions[node.id] = { ...node, status: current.status }
      newerRevisions[node.id] = applied
    } else {
      sessions[node.id] = node
    }
  }
  const statusSync: StatusSync = {
    snapshotRevision: Math.max(state.statusSync.snapshotRevision, snapshot.statusRevision),
    nodeRevisions: newerRevisions,
    pending: [],
  }
  let slice: StatusSlice = { sessions, previousStatus: state.previousStatus, statusSync }
  for (const update of pending) {
    if (sessions[update.sessionId]) slice = withStatusUpdate(slice, update)
  }
  return slice
}

/** 聚焦工作階段，成功後記入最近聚焦紀錄；失敗時照原樣 reject。 */
export async function focusAndRemember(id: string): Promise<void> {
  await focusSession(id)
  useCue.getState().noteSessionFocused(id)
}

// ---- 衍生資料 ----

export interface WorkspaceGroup {
  workspace: Workspace
  sessions: SessionNode[]
}

/** 依字元碼排序，不受語系影響，確保每台機器順序一致。 */
function compareCodeUnits(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}

/**
 * 工作區內的排序：依視窗、再依分頁。
 * 視窗以穩定的 `windowId` 比較（視窗序號會隨前後順序改變，用它排序會讓節點在聚焦時跳動）。
 */
export function compareSessions(a: SessionNode, b: SessionNode): number {
  return a.windowId - b.windowId || a.tabIndex - b.tabIndex || compareCodeUnits(a.id, b.id)
}

/** 依工作區分組（工作區維持設定檔順序，含已結束的節點）。 */
export function groupByWorkspace(workspaces: Workspace[], sessions: Record<string, SessionNode>): WorkspaceGroup[] {
  const byWorkspace = new Map<string, SessionNode[]>(workspaces.map((w) => [w.id, []]))
  for (const node of Object.values(sessions)) {
    if (node.workspaceId !== null) byWorkspace.get(node.workspaceId)?.push(node)
  }
  return workspaces.map((workspace) => ({
    workspace,
    sessions: (byWorkspace.get(workspace.id) ?? []).sort(compareSessions),
  }))
}

/** 「未歸類」區的節點（只取快照列出的 id）。 */
export function pickUnclassified(ids: string[], sessions: Record<string, SessionNode>): SessionNode[] {
  return ids
    .map((id) => sessions[id])
    .filter((node): node is SessionNode => node !== undefined)
    .sort(compareSessions)
}

function sameArgs(a: unknown[], b: unknown[]): boolean {
  return a.length === b.length && a.every((arg, i) => arg === b[i])
}

/** 依參考相等快取上一次的結果，讓 selector 在輸入未變時回傳同一個物件，避免重複渲染。 */
function memoizeLast<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let lastArgs: A | undefined
  let lastResult: R
  return (...args: A) => {
    if (lastArgs && sameArgs(args, lastArgs)) return lastResult
    lastArgs = args
    lastResult = fn(...args)
    return lastResult
  }
}

const groupMemo = memoizeLast(groupByWorkspace)
const unclassifiedMemo = memoizeLast(pickUnclassified)

/** 依工作區分組並排序的節點。 */
export const selectWorkspaceGroups = (s: CueState): WorkspaceGroup[] => groupMemo(s.workspaces, s.sessions)

/** 工作階段是否還開著。 */
export function isLive(node: SessionNode): boolean {
  return node.status !== "exited"
}

/** 是否有第二個螢幕可以送過去。 */
export const selectHasSecondScreen = (s: CueState): boolean => s.screenCount > 1

/** 目前後端支援的操作；尚未取得快照前為 `null`。 */
export const selectCapabilities = (s: CueState): Capabilities | null => s.backend?.capabilities ?? null

/** 音效總開關；尚未從後端取得前視為開啟（與後端預設相同）。 */
export const selectSoundEnabled = (s: CueState): boolean => s.uiPrefs?.soundEnabled ?? true

/** 「未歸類」區的節點。 */
export const selectUnclassified = (s: CueState): SessionNode[] => unclassifiedMemo(s.unclassified, s.sessions)
