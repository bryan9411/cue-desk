// 指令面板可執行的所有指令：由目前的 store 狀態產生，搜尋時再依查詢排序、分組。
import { revealItemInDir } from "@tauri-apps/plugin-opener"
import { modeBlocker, OPEN_MODES } from "../components/CreateSessionModal"
import { pickAndAddWorkspace } from "../hooks/useAddWorkspace"
import { arrangeBesideTerminal, openPrefs, setSoundEnabled, toggleLayout, type OpenMode } from "../ipc/api"
import { queryTerms, rankByQuery, type Ranked } from "../lib/fuzzy"
import {
  focusAndRemember,
  groupByWorkspace,
  isLive,
  pickUnclassified,
  selectCapabilities,
  selectHasSecondScreen,
  useCue,
  type CueState,
} from "../store/useCue"
import { commitTheme, previewTheme } from "../themes/engine"
import { allThemes, customThemeDefs } from "../themes/registry"
import type { SessionNode, Workspace } from "../types"
import {
  mergeWorkspaceIntoOneWindow,
  moveToScreen1,
  moveToScreen2,
  selectCanMoveTabs,
  selectTidyDescription,
  tidyAllWindows,
} from "./arrange"

export const SESSION_GROUP = "工作階段"
export const WORKSPACE_GROUP = "工作區"
export const ACTION_GROUP = "動作"

const NO_WORKSPACE = "請先新增工作區"
const NO_BACKEND = "尚未取得終端機狀態"
const NOT_CONNECTED = "尚未與 iTerm2 連線，請到偏好設定的「終端機」查看"
const NO_LIVE_SESSION = "這個工作區沒有開著的工作階段"
const ONE_SCREEN = "只有一個螢幕"
const NO_RECENT_SESSION = "請先從 Cue 聚焦一個工作階段"
const PREFS_LOADING = "尚未取得設定"

const UNCLASSIFIED_NAME = "未歸類"

export interface Command {
  /** 在所有指令中唯一，例如 `session:<id>`、`theme:<id>`。 */
  id: string
  /** 分組標題，同組的指令在結果中排在一起。 */
  group: string
  title: string
  /** 標題下方的補充說明，例如工作階段所在的工作區與位置。 */
  detail?: string
  /** 搜尋時也比對、但不顯示的文字。 */
  keywords: string[]
  /** 只在有輸入查詢時列出，避免空白查詢時清單被大量項目淹沒（例如所有主題）。 */
  searchOnly?: boolean
  /** 不能執行的原因；可以執行時省略。 */
  disabledReason?: string
  /** 失敗時 reject，由呼叫端統一回報。 */
  run: () => Promise<void>
  /** 選取時的即時預覽（例如主題）；關閉面板時由呼叫端還原。 */
  preview?: () => void
}

/** 搜尋結果中的一組指令。 */
export interface CommandSection {
  group: string
  items: Ranked<Command>[]
}

function sessionName(node: SessionNode): string {
  return node.label ?? node.defaultName
}

/** 最近聚焦過、且仍符合條件的第一個工作階段。 */
function mostRecent(state: CueState, accept: (node: SessionNode) => boolean): SessionNode | null {
  for (const id of state.recentSessionIds) {
    const node = state.sessions[id]
    if (node && accept(node)) return node
  }
  return null
}

/**
 * 「目前工作區」：最近透過 Cue 聚焦的工作階段所在的工作區；還沒聚焦過任何工作階段時取清單第一個。
 */
export function currentWorkspace(state: CueState): Workspace | null {
  const recent = mostRecent(state, (node) => state.workspaces.some((w) => w.id === node.workspaceId))
  const found = recent && state.workspaces.find((w) => w.id === recent.workspaceId)
  return found ?? state.workspaces[0] ?? null
}

/** 前往工作區時要聚焦的工作階段：最近聚焦過的，其次是排在最前面的；都已結束時為 `null`。 */
export function workspaceFocusTarget(state: CueState, workspaceId: string): SessionNode | null {
  const recent = mostRecent(state, (node) => node.workspaceId === workspaceId && isLive(node))
  if (recent) return recent
  const group = groupByWorkspace(state.workspaces, state.sessions).find((g) => g.workspace.id === workspaceId)
  return group?.sessions.find(isLive) ?? null
}

/** 什麼都不做的執行函式，給一定有 `disabledReason` 的指令使用。 */
async function noop(): Promise<void> {}

function sessionCommand(node: SessionNode, workspace: Workspace | null): Command {
  const place = workspace?.name ?? UNCLASSIFIED_NAME
  const keywords = [place, node.defaultName, node.locationHint]
  if (node.cwd) keywords.push(node.cwd)
  return {
    id: `session:${node.id}`,
    group: SESSION_GROUP,
    title: sessionName(node),
    detail: `${place} · ${node.locationHint}`,
    keywords,
    run: () => focusAndRemember(node.id),
  }
}

function sessionCommands(state: CueState): Command[] {
  const commands: Command[] = []
  for (const { workspace, sessions } of groupByWorkspace(state.workspaces, state.sessions)) {
    for (const node of sessions.filter(isLive)) commands.push(sessionCommand(node, workspace))
  }
  for (const node of pickUnclassified(state.unclassified, state.sessions).filter(isLive)) {
    commands.push(sessionCommand(node, null))
  }
  return commands
}

function workspaceCommand(state: CueState, workspace: Workspace): Command {
  const target = workspaceFocusTarget(state, workspace.id)
  return {
    id: `workspace:${workspace.id}`,
    group: WORKSPACE_GROUP,
    title: workspace.name,
    detail: workspace.path,
    keywords: [workspace.path, WORKSPACE_GROUP],
    disabledReason: target ? undefined : NO_LIVE_SESSION,
    run: target ? () => focusAndRemember(target.id) : noop,
  }
}

function createBlocker(state: CueState, mode: OpenMode, workspace: Workspace | null): string | undefined {
  if (!workspace) return NO_WORKSPACE
  const caps = selectCapabilities(state)
  if (!caps) return NO_BACKEND
  // 建立工作階段 Modal 預設選 claude，所以以 claude 判斷版面能不能用。
  return modeBlocker(mode, "claude", caps) ?? undefined
}

function createSessionCommands(state: CueState, workspace: Workspace | null): Command[] {
  return OPEN_MODES.map(({ mode, label }) => ({
    id: `create-session:${mode}`,
    group: ACTION_GROUP,
    title: `新增工作階段：${label}`,
    detail: workspace?.name,
    keywords: ["建立", "開啟", "claude", "gemini", "zsh"],
    disabledReason: createBlocker(state, mode, workspace),
    run: async () => {
      if (workspace) useCue.getState().openCreateModal(workspace.id, mode)
    },
  }))
}

function screenMoveBlocker(state: CueState, session: SessionNode | null): string | undefined {
  if (!selectHasSecondScreen(state)) return ONE_SCREEN
  return session ? undefined : NO_RECENT_SESSION
}

function mergeTabsBlocker(state: CueState, workspace: Workspace | null): string | undefined {
  if (!workspace) return NO_WORKSPACE
  return selectCanMoveTabs(state) ? undefined : NOT_CONNECTED
}

/** 整理終端機視窗的動作；換螢幕的對象是最近透過 Cue 聚焦、還開著的工作階段。 */
function arrangeCommands(state: CueState, workspace: Workspace | null): Command[] {
  const session = mostRecent(state, isLive)
  const screenMove = {
    group: ACTION_GROUP,
    detail: session ? sessionName(session) : undefined,
    disabledReason: screenMoveBlocker(state, session),
  }
  return [
    {
      id: "tile",
      group: ACTION_GROUP,
      title: "並排終端",
      keywords: ["排列", "視窗"],
      run: arrangeBesideTerminal,
    },
    {
      id: "tidy-tabs",
      group: ACTION_GROUP,
      title: "分頁整理",
      detail: selectTidyDescription(state),
      keywords: ["整理", "分頁"],
      run: tidyAllWindows,
    },
    {
      id: "merge-workspace-tabs",
      group: ACTION_GROUP,
      title: "合併目前工作區的分頁",
      detail: workspace?.name,
      keywords: ["整理", "視窗", "抽回"],
      disabledReason: mergeTabsBlocker(state, workspace),
      run: workspace ? () => mergeWorkspaceIntoOneWindow(workspace.id) : noop,
    },
    {
      ...screenMove,
      id: "send-to-screen-2",
      title: "送往螢幕 2",
      keywords: ["螢幕", "雙螢幕", "對照"],
      run: session ? () => moveToScreen2(session) : noop,
    },
    {
      ...screenMove,
      id: "recall-to-screen-1",
      title: "收回螢幕 1",
      keywords: ["螢幕", "雙螢幕", "收回"],
      run: session ? () => moveToScreen1(session) : noop,
    },
  ]
}

async function toggleLayoutOnly(): Promise<void> {
  await toggleLayout()
}

async function toggleSound(): Promise<void> {
  const { uiPrefs, setUiPrefs } = useCue.getState()
  if (!uiPrefs) return
  setUiPrefs(await setSoundEnabled(!uiPrefs.soundEnabled))
}

function soundTitle(state: CueState): string {
  return state.uiPrefs?.soundEnabled === false ? "開啟通知音效" : "關閉通知音效（靜音）"
}

function actionCommands(state: CueState): Command[] {
  const workspace = currentWorkspace(state)
  return [
    {
      id: "add-workspace",
      group: ACTION_GROUP,
      title: "新增工作區…",
      keywords: ["加入", "資料夾", WORKSPACE_GROUP],
      run: pickAndAddWorkspace,
    },
    ...createSessionCommands(state, workspace),
    ...arrangeCommands(state, workspace),
    {
      id: "toggle-layout",
      group: ACTION_GROUP,
      title: state.layout === "wide" ? "切換為窄版" : "切換為寬版",
      keywords: ["寬版", "窄版", "編輯室", "側邊欄", "型態"],
      run: toggleLayoutOnly,
    },
    {
      id: "open-prefs",
      group: ACTION_GROUP,
      title: "開啟偏好設定",
      keywords: ["設定", "preferences", "settings"],
      run: () => openPrefs(),
    },
    {
      id: "reveal-workspace",
      group: ACTION_GROUP,
      title: "在 Finder 開啟目前工作區",
      detail: workspace?.name,
      keywords: ["Finder", "資料夾", WORKSPACE_GROUP],
      disabledReason: workspace ? undefined : NO_WORKSPACE,
      run: workspace ? () => revealItemInDir(workspace.path) : noop,
    },
    {
      id: "toggle-sound",
      group: ACTION_GROUP,
      title: soundTitle(state),
      keywords: ["靜音", "音效", "聲音", "通知"],
      disabledReason: state.uiPrefs ? undefined : PREFS_LOADING,
      run: toggleSound,
    },
  ]
}

/** 每套主題一個指令，依風格主題／經典配色／我的主題分組；只在有輸入查詢時列出。 */
function themeCommands(state: CueState): Command[] {
  return allThemes(customThemeDefs(state.customThemes)).flatMap(({ label, themes }) =>
    themes.map((theme) => ({
      id: `theme:${theme.id}`,
      group: label,
      title: theme.name,
      detail: theme.id === state.themeId ? "目前使用中" : undefined,
      keywords: ["主題", "外觀", "配色", label, theme.id],
      searchOnly: true,
      run: () => commitTheme(theme.id),
      preview: () => previewTheme(theme.id),
    })),
  )
}

/** 依目前狀態產生所有指令，順序為工作階段、工作區、動作、主題。 */
export function buildCommands(state: CueState): Command[] {
  return [
    ...sessionCommands(state),
    ...state.workspaces.map((workspace) => workspaceCommand(state, workspace)),
    ...actionCommands(state),
    ...themeCommands(state),
  ]
}

/**
 * 依查詢篩選並排序，再依分組整理：組內依分數排序，各組依組內最高分排序，同分維持原本順序。
 * 空白查詢時略過 `searchOnly` 的指令，其餘照原本順序。
 */
export function searchCommands(commands: readonly Command[], query: string): CommandSection[] {
  const searching = queryTerms(query).length > 0
  const candidates = searching ? commands : commands.filter((command) => !command.searchOnly)
  const sections: CommandSection[] = []
  for (const ranked of rankByQuery(candidates, query, ({ title, keywords }) => ({ title, keywords }))) {
    const section = sections.find(({ group }) => group === ranked.item.group)
    if (section) section.items.push(ranked)
    else sections.push({ group: ranked.item.group, items: [ranked] })
  }
  return sections
}
