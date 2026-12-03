import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  reveal: vi.fn(),
  ask: vi.fn(),
}))

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }))
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }))
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: "main", setTheme: vi.fn(async () => {}) }),
}))
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: mocks.reveal }))
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(async () => null), ask: mocks.ask }))

import { useCue } from "../../store/useCue"
import { STYLE_THEMES } from "../../themes/builtin"
import { CLASSIC_THEMES } from "../../themes/classic"
import type { BackendInfo, Capabilities, SessionNode, Workspace } from "../../types"
import { buildCommands, searchCommands, workspaceFocusTarget, type Command } from "../registry"

const ITERM2_CAPS: Capabilities = {
  split: true,
  newTab: true,
  typeTextNoEnter: true,
  rename: true,
  closePane: true,
  preciseTabs: false,
}

const TERMINAL_CAPS: Capabilities = { ...ITERM2_CAPS, split: false, newTab: false, rename: false, closePane: false }

function backend(capabilities: Capabilities): BackendInfo {
  return { id: "iterm2", capabilities, installed: { iterm2: true, terminalApp: true }, fallback: null }
}

function ws(id: string): Workspace {
  return { id, path: `/proj/${id}`, name: `專案${id}`, collapsed: false, branch: "main", detached: false }
}

function node(id: string, workspaceId: string | null, tabIndex: number, exited = false): SessionNode {
  return {
    id,
    kind: { type: "claude" },
    status: exited ? "exited" : "idle",
    workspaceId,
    cwd: workspaceId ? `/proj/${workspaceId}` : "/Users/me",
    tty: `tty-${id}`,
    label: null,
    defaultName: "claude",
    locationHint: `視窗 1 · 分頁 ${tabIndex}`,
    windowId: 1,
    tabIndex,
    alive: !exited,
  }
}

function setSessions(nodes: SessionNode[], unclassified: string[] = []) {
  useCue.setState({ sessions: Object.fromEntries(nodes.map((n) => [n.id, n])), unclassified })
}

function commands(): Command[] {
  return buildCommands(useCue.getState())
}

function command(id: string): Command {
  const found = commands().find((c) => c.id === id)
  if (!found) throw new Error(`找不到指令 ${id}`)
  return found
}

function groups(query: string): string[] {
  return searchCommands(commands(), query).map((s) => s.group)
}

/** 套用主題時會設定毛玻璃，其餘指令回傳 `undefined`。 */
function invokeResult(cmd: string): unknown {
  return cmd === "set_vibrancy" ? { active: true } : undefined
}

beforeEach(() => {
  mocks.invoke.mockReset().mockImplementation(async (cmd: string) => invokeResult(cmd))
  mocks.reveal.mockReset().mockResolvedValue(undefined)
  mocks.ask.mockReset().mockResolvedValue(false)
  useCue.setState({
    workspaces: [ws("a"), ws("b")],
    sessions: {},
    unclassified: [],
    backend: backend(ITERM2_CAPS),
    themeId: "paper",
    customThemes: [],
    layout: "narrow",
    uiPrefs: { alwaysOnTop: false, soundEnabled: true, notificationsEnabled: true },
    recentSessionIds: [],
    screenCount: 1,
    arrangeNotice: null,
    createModal: null,
    lastError: null,
  })
})

describe("工作階段與工作區", () => {
  it("列出所有未結束的工作階段，含未歸類，並附上所在工作區與位置", () => {
    setSessions([node("s1", "a", 1), node("s2", "a", 2, true), node("s3", null, 1)], ["s3"])
    const sessions = commands().filter((c) => c.group === "工作階段")
    expect(sessions.map((c) => c.id)).toEqual(["session:s1", "session:s3"])
    expect(sessions[0].detail).toBe("專案a · 視窗 1 · 分頁 1")
    expect(sessions[1].detail).toBe("未歸類 · 視窗 1 · 分頁 1")
  })

  it("執行工作階段指令會聚焦並記入最近聚焦紀錄", async () => {
    setSessions([node("s1", "a", 1)])
    await command("session:s1").run()
    expect(mocks.invoke).toHaveBeenCalledWith("focus_session", { id: "s1" })
    expect(useCue.getState().recentSessionIds).toEqual(["s1"])
  })

  it("聚焦失敗時不記錄", async () => {
    setSessions([node("s1", "a", 1)])
    mocks.invoke.mockRejectedValue({ kind: "object_not_found", message: "找不到" })
    await expect(command("session:s1").run()).rejects.toEqual({ kind: "object_not_found", message: "找不到" })
    expect(useCue.getState().recentSessionIds).toEqual([])
  })

  it("前往工作區時聚焦最近使用的工作階段，沒有紀錄時取排在最前面的", () => {
    setSessions([node("s1", "a", 1), node("s2", "a", 2), node("s3", "b", 1)])
    expect(workspaceFocusTarget(useCue.getState(), "a")?.id).toBe("s1")

    useCue.getState().noteSessionFocused("s2")
    useCue.getState().noteSessionFocused("s3")
    expect(workspaceFocusTarget(useCue.getState(), "a")?.id).toBe("s2")
  })

  it("略過已結束的最近紀錄", () => {
    setSessions([node("s1", "a", 1), node("s2", "a", 2, true)])
    useCue.setState({ recentSessionIds: ["s2", "s1"] })
    expect(workspaceFocusTarget(useCue.getState(), "a")?.id).toBe("s1")
  })

  it("沒有開著的工作階段時，工作區指令停用並說明原因", () => {
    setSessions([node("s1", "a", 1, true)])
    expect(command("workspace:a").disabledReason).toBe("這個工作區沒有開著的工作階段")
    expect(command("workspace:b").disabledReason).toBe("這個工作區沒有開著的工作階段")
  })
})

describe("動作", () => {
  it("建立工作階段的版面依後端能力停用", () => {
    expect(command("create-session:aiLeftZshRight").disabledReason).toBeUndefined()

    useCue.setState({ backend: backend(TERMINAL_CAPS) })
    expect(command("create-session:newWindow").disabledReason).toBeUndefined()
    expect(command("create-session:newTab").disabledReason).toMatch("Terminal.app")
    expect(command("create-session:aiTopZshBottom").disabledReason).toMatch("Terminal.app")
  })

  it("沒有工作區或尚未取得後端時不能建立工作階段", () => {
    useCue.setState({ backend: null })
    expect(command("create-session:newTab").disabledReason).toBe("尚未取得終端機狀態")
    useCue.setState({ workspaces: [] })
    expect(command("create-session:newWindow").disabledReason).toBe("請先新增工作區")
    expect(command("reveal-workspace").disabledReason).toBe("請先新增工作區")
  })

  it("建立工作階段開啟 Modal，預選目前工作區與版面", async () => {
    setSessions([node("s3", "b", 1)])
    useCue.getState().noteSessionFocused("s3")
    await command("create-session:aiTopZshBottom").run()
    expect(useCue.getState().createModal).toEqual({ workspaceId: "b", mode: "aiTopZshBottom" })
  })

  it("在 Finder 開啟目前工作區：最近聚焦的工作區，沒有紀錄時取第一個", async () => {
    await command("reveal-workspace").run()
    expect(mocks.reveal).toHaveBeenLastCalledWith("/proj/a")

    setSessions([node("s3", "b", 1)])
    useCue.getState().noteSessionFocused("s3")
    await command("reveal-workspace").run()
    expect(mocks.reveal).toHaveBeenLastCalledWith("/proj/b")
  })

  it("切換靜音與切換型態的標題跟著目前狀態", async () => {
    expect(command("toggle-sound").title).toMatch("關閉")
    expect(command("toggle-layout").title).toBe("切換為寬版")
    useCue.setState({ layout: "wide" })
    expect(command("toggle-layout").title).toBe("切換為窄版")

    const off = { alwaysOnTop: false, soundEnabled: false, notificationsEnabled: true }
    mocks.invoke.mockResolvedValue(off)
    await command("toggle-sound").run()
    expect(mocks.invoke).toHaveBeenCalledWith("set_sound_enabled", { enabled: false })
    expect(useCue.getState().uiPrefs).toEqual(off)
    expect(command("toggle-sound").title).toBe("開啟通知音效")
  })

  it("尚未取得設定時不能切換靜音", () => {
    useCue.setState({ uiPrefs: null })
    expect(command("toggle-sound").disabledReason).toBe("尚未取得設定")
  })
})

describe("整理終端機視窗", () => {
  it("並排終端與分頁整理不需要第二個螢幕", async () => {
    await command("tile").run()
    expect(mocks.invoke).toHaveBeenLastCalledWith("arrange_beside_terminal", undefined)

    expect(command("tidy-tabs").disabledReason).toBeUndefined()
  })

  it("能搬動單一分頁時，分頁整理合併成一個視窗，換螢幕也不必詢問", async () => {
    useCue.setState({ backend: backend({ ...ITERM2_CAPS, preciseTabs: true }) })
    mocks.invoke.mockResolvedValue(2)
    await command("tidy-tabs").run()
    expect(mocks.invoke).toHaveBeenLastCalledWith("merge_all_tabs", undefined)
    expect(useCue.getState().arrangeNotice).toBeNull()

    mocks.invoke.mockResolvedValue(0)
    await command("tidy-tabs").run()
    expect(useCue.getState().arrangeNotice).toMatch("沒有需要合併")

    setSessions([node("s1", "a", 1), node("s2", "b", 2)])
    useCue.setState({ screenCount: 2, recentSessionIds: ["s1"] })
    await command("send-to-screen-2").run()
    expect(mocks.ask).not.toHaveBeenCalled()
    expect(mocks.invoke).toHaveBeenCalledWith("send_to_screen2", { sessionId: "s1" })
  })

  it("連線後才能合併目前工作區的分頁，並說明留在原位的分頁", async () => {
    expect(command("merge-workspace-tabs").disabledReason).toMatch("尚未與 iTerm2 連線")
    const gatherDetail = command("tidy-tabs").detail

    useCue.setState({ backend: backend({ ...ITERM2_CAPS, preciseTabs: true }) })
    expect(command("merge-workspace-tabs").disabledReason).toBeUndefined()
    expect(command("tidy-tabs").detail).not.toBe(gatherDetail)

    mocks.invoke.mockResolvedValue({ movedTabs: 2, mixedTabs: 0 })
    await command("merge-workspace-tabs").run()
    expect(mocks.invoke).toHaveBeenLastCalledWith("merge_workspace_tabs", { workspaceId: "a" })
    expect(useCue.getState().arrangeNotice).toBeNull()

    mocks.invoke.mockResolvedValue({ movedTabs: 2, mixedTabs: 1 })
    await command("merge-workspace-tabs").run()
    expect(useCue.getState().arrangeNotice).toMatch("1 個分頁")

    mocks.invoke.mockResolvedValue({ movedTabs: 0, mixedTabs: 0 })
    await command("merge-workspace-tabs").run()
    expect(useCue.getState().arrangeNotice).toMatch("沒有需要合併")
  })

  it("無法合併時說明留在原位的視窗，全部收攏時提示如何開啟合併", async () => {
    mocks.invoke.mockResolvedValue({ gatheredWindows: 1, mixedWindows: 2 })
    await command("tidy-tabs").run()
    expect(useCue.getState().arrangeNotice).toMatch("2 個視窗")

    mocks.invoke.mockResolvedValue({ gatheredWindows: 1, mixedWindows: 0 })
    await command("tidy-tabs").run()
    expect(useCue.getState().arrangeNotice).toMatch("Enable Python API")

    mocks.invoke.mockResolvedValue({ gatheredWindows: 0, mixedWindows: 0 })
    await command("tidy-tabs").run()
    expect(useCue.getState().arrangeNotice).toMatch("沒有可以收攏")
  })

  it("換螢幕需要第二個螢幕與最近聚焦、還開著的工作階段", () => {
    setSessions([node("s1", "a", 1), node("s2", "a", 2, true)])
    for (const id of ["send-to-screen-2", "recall-to-screen-1"]) {
      useCue.setState({ screenCount: 1, recentSessionIds: ["s1"] })
      expect(command(id).disabledReason).toBe("只有一個螢幕")
      useCue.setState({ screenCount: 2, recentSessionIds: ["s2"] })
      expect(command(id).disabledReason).toBe("請先從 Cue 聚焦一個工作階段")
      useCue.setState({ recentSessionIds: ["s2", "s1"] })
      expect(command(id).disabledReason).toBeUndefined()
    }
  })

  it("同視窗沒有其他分頁時直接移動", async () => {
    setSessions([node("s1", "a", 1), node("closed", "a", 2, true)])
    useCue.setState({ screenCount: 2, recentSessionIds: ["s1"] })
    await command("send-to-screen-2").run()
    expect(mocks.ask).not.toHaveBeenCalled()
    expect(mocks.invoke).toHaveBeenCalledWith("send_to_screen2", { sessionId: "s1" })
  })

  it("同視窗還有其他分頁時先詢問，取消就不移動", async () => {
    setSessions([node("s1", "a", 1), node("s2", "b", 2)])
    useCue.setState({ screenCount: 2, recentSessionIds: ["s1"] })
    await command("recall-to-screen-1").run()
    expect(mocks.ask).toHaveBeenCalledOnce()
    expect(mocks.invoke).not.toHaveBeenCalled()

    mocks.ask.mockResolvedValue(true)
    await command("recall-to-screen-1").run()
    expect(mocks.invoke).toHaveBeenCalledWith("return_to_screen1", { sessionId: "s1" })
  })
})

describe("主題", () => {
  it("空白查詢時不列出主題", () => {
    expect(groups("")).toEqual(["工作區", "動作"])
  })

  it("輸入「主題」列出所有主題，依風格主題、經典配色分組", () => {
    const sections = searchCommands(commands(), "主題")
    const themeSections = sections.filter((s) => s.group !== "動作")
    expect(themeSections.map((s) => s.group)).toEqual(["風格主題", "經典配色"])
    expect(themeSections[0].items).toHaveLength(STYLE_THEMES.length)
    expect(themeSections[1].items).toHaveLength(CLASSIC_THEMES.length)
  })

  it("有我的主題時另成一組", () => {
    useCue.setState({
      customThemes: [
        {
          id: "mine",
          name: "我的深夜",
          palette: {
            background: "#101010",
            foreground: "#e0e0e0",
            ansi: Array.from({ length: 16 }, (_, i) => `#${(i * 15).toString(16).padStart(2, "0").repeat(3)}`),
          },
        },
      ],
    })
    expect(groups("主題")).toContain("我的主題")
    expect(searchCommands(commands(), "深夜")[0].items[0].item.id).toBe("theme:mine")
  })

  it("輸入主題名稱即可找到，並標示目前使用中的主題", () => {
    const [first] = searchCommands(commands(), STYLE_THEMES[0].name)
    expect(first.group).toBe("風格主題")
    expect(first.items[0].item.id).toBe(`theme:${STYLE_THEMES[0].id}`)
    expect(first.items[0].item.detail).toBe("目前使用中")
  })

  it("主題指令可以預覽，執行時提交", async () => {
    const roast = command(`theme:${STYLE_THEMES[1].id}`)
    roast.preview?.()
    expect(useCue.getState().themeId).toBe("paper")
    await roast.run()
    expect(useCue.getState().themeId).toBe(STYLE_THEMES[1].id)
    expect(mocks.invoke).toHaveBeenCalledWith("set_theme_prefs", { patch: { theme: STYLE_THEMES[1].id } })
  })
})

describe("searchCommands", () => {
  it("組內依分數排序，各組依組內最高分排序", () => {
    // 工作階段原本排在工作區之前，但「專案」命中工作區標題、只命中工作階段的關鍵字。
    setSessions([node("s1", "a", 1)])
    const sections = searchCommands(commands(), "專案")
    expect(sections.map((s) => s.group)).toEqual(["工作區", "工作階段"])
    expect(sections[0].items.map((r) => r.item.id)).toEqual(["workspace:a", "workspace:b"])
  })

  it("停用的指令也列出，由呼叫端顯示原因", () => {
    const [section] = searchCommands(commands(), "送往螢幕")
    expect(section.items[0].item.disabledReason).toBe("只有一個螢幕")
  })
})
