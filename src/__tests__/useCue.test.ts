import { beforeEach, describe, expect, it } from "vitest"
import type { BackendInfo, SessionNode, Snapshot, Status, StatusUpdate, Workspace } from "../types"
import { selectUnclassified, selectWorkspaceGroups, useCue } from "../store/useCue"

const backend: BackendInfo = {
  id: "iterm2",
  capabilities: {
    split: true,
    newTab: true,
    typeTextNoEnter: true,
    rename: true,
    closePane: true,
    preciseTabs: false,
  },
  installed: { iterm2: true, terminalApp: true },
  fallback: null,
}

function ws(id: string): Workspace {
  return { id, path: `/proj/${id}`, name: id, collapsed: false, branch: "main", detached: false }
}

function node(id: string, workspaceId: string | null, windowId: number, tabIndex: number, alive = true): SessionNode {
  return {
    id,
    kind: { type: "zsh" },
    status: alive ? "idle" : "exited",
    workspaceId,
    cwd: workspaceId ? `/proj/${workspaceId}` : "/Users/me",
    tty: `tty-${id}`,
    label: null,
    defaultName: "zsh",
    locationHint: `視窗 ${windowId} · 分頁 ${tabIndex}`,
    windowId,
    tabIndex,
    alive,
  }
}

function snapshot(partial: Partial<Snapshot> = {}): Snapshot {
  return {
    workspaces: [],
    sessions: [],
    unclassified: [],
    backend,
    preferredOpenMode: null,
    statusRevision: 0,
    ...partial,
  }
}

describe("applySnapshot", () => {
  beforeEach(() => {
    useCue.setState({
      workspaces: [],
      sessions: {},
      unclassified: [],
      statusSync: { snapshotRevision: 0, nodeRevisions: {}, pending: [] },
      backend: null,
      preferredOpenMode: null,
      lastError: null,
    })
  })

  it("以 id 為 key 存放節點並寫入後端資訊", () => {
    useCue.getState().applySnapshot(snapshot({ sessions: [node("a", null, 1, 1), node("b", null, 1, 2)] }))
    const s = useCue.getState()
    expect(Object.keys(s.sessions).sort()).toEqual(["a", "b"])
    expect(s.sessions.b.tabIndex).toBe(2)
    expect(s.backend).toEqual(backend)
  })

  it("寫入預設開啟方式，之後的快照沒有設定時清回 null", () => {
    const { applySnapshot } = useCue.getState()
    applySnapshot(snapshot({ preferredOpenMode: "aiLeftZshRight" }))
    expect(useCue.getState().preferredOpenMode).toBe("aiLeftZshRight")
    applySnapshot(snapshot())
    expect(useCue.getState().preferredOpenMode).toBeNull()
  })

  it("依工作區分組，工作區維持設定檔順序，空工作區也列出", () => {
    useCue.getState().applySnapshot(
      snapshot({
        workspaces: [ws("b"), ws("a"), ws("empty")],
        sessions: [node("1", "a", 1, 1), node("2", "b", 2, 1), node("3", "a", 3, 1)],
      }),
    )
    const groups = selectWorkspaceGroups(useCue.getState())
    expect(groups.map((g) => g.workspace.id)).toEqual(["b", "a", "empty"])
    expect(groups.map((g) => g.sessions.map((n) => n.id))).toEqual([["2"], ["1", "3"], []])
  })

  it("工作區內依視窗、再依分頁排序，已結束的節點保留", () => {
    useCue.getState().applySnapshot(
      snapshot({
        workspaces: [ws("a")],
        sessions: [
          node("w9t1", "a", 9, 1),
          node("w2t3", "a", 2, 3, false),
          node("w2t1", "a", 2, 1),
          node("w5t2", "a", 5, 2),
          node("w2t2", "a", 2, 2),
        ],
      }),
    )
    const [group] = selectWorkspaceGroups(useCue.getState())
    expect(group.sessions.map((n) => n.id)).toEqual(["w2t1", "w2t2", "w2t3", "w5t2", "w9t1"])
    expect(group.sessions[2].alive).toBe(false)
  })

  it("未歸類只取快照列出的 id，不混入工作區分組", () => {
    useCue.getState().applySnapshot(
      snapshot({
        workspaces: [ws("a")],
        sessions: [
          node("in-a", "a", 1, 1),
          node("u2", null, 4, 1),
          node("u1", null, 3, 1),
          node("ignored", null, 5, 1),
          node("gone", null, 6, 1, false),
        ],
        unclassified: ["u2", "u1", "missing"],
      }),
    )
    const state = useCue.getState()
    expect(selectUnclassified(state).map((n) => n.id)).toEqual(["u1", "u2"])
    expect(selectWorkspaceGroups(state)[0].sessions.map((n) => n.id)).toEqual(["in-a"])
  })

  it("新快照完整取代舊狀態", () => {
    const { applySnapshot } = useCue.getState()
    applySnapshot(snapshot({ workspaces: [ws("a")], sessions: [node("old", "a", 1, 1)], unclassified: [] }))
    applySnapshot(snapshot({ workspaces: [ws("a")], sessions: [node("new", null, 1, 1)], unclassified: ["new"] }))
    const state = useCue.getState()
    expect(Object.keys(state.sessions)).toEqual(["new"])
    expect(selectWorkspaceGroups(state)[0].sessions).toEqual([])
    expect(selectUnclassified(state).map((n) => n.id)).toEqual(["new"])
  })

  it("輸入未變時 selector 回傳同一個物件", () => {
    useCue.getState().applySnapshot(snapshot({ workspaces: [ws("a")], sessions: [node("1", "a", 1, 1)] }))
    const state = useCue.getState()
    expect(selectWorkspaceGroups(state)).toBe(selectWorkspaceGroups(state))
    expect(selectUnclassified(state)).toBe(selectUnclassified(state))
  })
})

describe("applyBranchUpdate", () => {
  beforeEach(() => {
    useCue.setState({ workspaces: [ws("a"), ws("b")] })
  })

  it("只更新對應工作區的分支", () => {
    const before = useCue.getState().workspaces
    useCue.getState().applyBranchUpdate({ workspaceId: "b", branch: "HEAD abc1234", detached: true })
    const after = useCue.getState().workspaces
    expect(after[1]).toEqual({ ...ws("b"), branch: "HEAD abc1234", detached: true })
    expect(after[0]).toBe(before[0])
  })

  it("非 Git 時分支為 null", () => {
    useCue.getState().applyBranchUpdate({ workspaceId: "a", branch: null, detached: false })
    expect(useCue.getState().workspaces[0].branch).toBeNull()
  })

  it("未知工作區或值相同時不換參照", () => {
    const before = useCue.getState().workspaces
    useCue.getState().applyBranchUpdate({ workspaceId: "missing", branch: "x", detached: false })
    useCue.getState().applyBranchUpdate({ workspaceId: "a", branch: "main", detached: false })
    expect(useCue.getState().workspaces).toBe(before)
  })
})

function update(sessionId: string, status: Status, revision: number): StatusUpdate {
  return { sessionId, status, revision }
}

function apply(sessionId: string, status: Status, revision: number) {
  useCue.getState().applyStatusUpdate(update(sessionId, status, revision))
}

function applySnap(statusRevision: number, ...nodes: SessionNode[]) {
  useCue.getState().applySnapshot(snapshot({ sessions: nodes, statusRevision }))
}

function withStatus(n: SessionNode, status: Status): SessionNode {
  return { ...n, status }
}

const statusOf = (id: string) => useCue.getState().sessions[id]?.status

function resetStatuses() {
  useCue.setState({
    sessions: {},
    previousStatus: {},
    statusSync: { snapshotRevision: 0, nodeRevisions: {}, pending: [] },
  })
}

describe("applyStatusUpdate", () => {
  beforeEach(() => {
    resetStatuses()
    applySnap(0, node("a", "w", 1, 1), node("b", "w", 1, 2))
  })

  it("回傳這次的狀態轉變；沒有改變時回傳 null", () => {
    const { applyStatusUpdate } = useCue.getState()
    expect(applyStatusUpdate(update("a", "done", 1))).toEqual({ sessionId: "a", from: "idle", to: "done" })
    expect(applyStatusUpdate(update("a", "done", 2))).toBeNull()
    expect(applyStatusUpdate(update("a", "running", 1))).toBeNull()
    expect(applyStatusUpdate(update("missing", "done", 3))).toBeNull()
  })

  it("更新節點狀態並記錄前一個狀態", () => {
    apply("a", "running", 1)
    apply("a", "waiting", 2)
    const s = useCue.getState()
    expect(s.sessions.a.status).toBe("waiting")
    expect(s.previousStatus).toEqual({ a: "running" })
    expect(s.sessions.b.status).toBe("idle")
  })

  it("後端把 done 改回 idle 時同樣記錄前一個狀態", () => {
    apply("a", "done", 1)
    apply("a", "idle", 2)
    expect(statusOf("a")).toBe("idle")
    expect(useCue.getState().previousStatus.a).toBe("done")
  })

  it("狀態相同時不改變節點，前一個狀態維持上一次的變動", () => {
    apply("a", "running", 1)
    const before = useCue.getState().sessions
    apply("a", "running", 2)
    expect(useCue.getState().sessions).toBe(before)
    expect(useCue.getState().previousStatus).toEqual({ a: "idle" })
  })

  it("比同一節點已套用的事件舊時忽略", () => {
    apply("a", "waiting", 3)
    apply("a", "running", 2)
    expect(statusOf("a")).toBe("waiting")
  })

  it("已反映在快照裡的事件忽略", () => {
    applySnap(5, withStatus(node("a", "w", 1, 1), "waiting"))
    apply("a", "running", 5)
    expect(statusOf("a")).toBe("waiting")
    apply("a", "done", 6)
    expect(statusOf("a")).toBe("done")
  })
})

describe("快照與狀態事件的先後", () => {
  beforeEach(resetStatuses)

  it("較舊的快照不蓋掉較新事件帶來的狀態", () => {
    applySnap(1, withStatus(node("a", "w", 1, 1), "running"))
    apply("a", "waiting", 2)
    // 這份快照在事件之前組好，卻比事件晚到。
    applySnap(1, withStatus(node("a", "w", 1, 1), "running"), node("b", "w", 1, 2))
    expect(statusOf("a")).toBe("waiting")
    expect(statusOf("b")).toBe("idle")
  })

  it("較新的快照照常取代事件帶來的狀態", () => {
    applySnap(1, withStatus(node("a", "w", 1, 1), "running"))
    apply("a", "waiting", 2)
    applySnap(3, withStatus(node("a", "w", 1, 1), "idle"))
    expect(statusOf("a")).toBe("idle")
    expect(useCue.getState().statusSync.nodeRevisions).toEqual({})
  })

  it("初始快照之前收到的事件在快照套用後補上", () => {
    apply("a", "waiting", 4)
    expect(useCue.getState().statusSync.pending).toHaveLength(1)
    applySnap(3, withStatus(node("a", "w", 1, 1), "running"))
    const s = useCue.getState()
    expect(s.sessions.a.status).toBe("waiting")
    expect(s.previousStatus.a).toBe("running")
    expect(s.statusSync.pending).toEqual([])
  })

  it("暫存的事件比快照舊、或節點不在快照裡時丟棄", () => {
    apply("a", "waiting", 2)
    apply("missing", "running", 5)
    applySnap(3, withStatus(node("a", "w", 1, 1), "done"))
    const s = useCue.getState()
    expect(s.sessions.a.status).toBe("done")
    expect(s.sessions.missing).toBeUndefined()
    expect(s.statusSync.pending).toEqual([])
  })

  it("快照版本號不會倒退", () => {
    applySnap(5, node("a", "w", 1, 1))
    applySnap(2, node("a", "w", 1, 1))
    expect(useCue.getState().statusSync.snapshotRevision).toBe(5)
    apply("a", "running", 4)
    expect(statusOf("a")).toBe("idle")
  })
})
