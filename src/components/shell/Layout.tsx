import { useEffect } from "react"
import type { Layout as LayoutKind } from "../../ipc/api"
import { currentLayout, useCue, WIDE_LAYOUT_QUERY } from "../../store/useCue"
import { Stage } from "../newsroom/Stage"
import { Sidebar } from "../sidebar/Sidebar"

/** 讓 store 的型態跟著視窗寬度變：拖拉寬度與一鍵切換都只是改變視窗大小。 */
function useFollowWindowWidth() {
  useEffect(() => {
    const { setLayout } = useCue.getState()
    const query = window.matchMedia(WIDE_LAYOUT_QUERY)
    function sync() {
      setLayout(currentLayout())
    }
    sync()
    query.addEventListener("change", sync)
    return () => query.removeEventListener("change", sync)
  }, [])
}

/** 寬版的側邊欄是固定寬度的目錄欄，以框線與舞台分開；窄版占滿整個視窗。 */
function sidebarColumnClass(layout: LayoutKind): string {
  const base = "flex min-h-0 flex-col"
  if (layout === "wide") return `${base} w-72 shrink-0 border-r border-border-subtle`
  return `${base} min-w-0 flex-1`
}

/**
 * 標題列以下的主畫面。窄版只有側邊欄；寬版為左側工作區目錄欄加右側編輯室舞台。
 * 兩種型態的側邊欄位在同一個位置，切換時不會重新掛載，展開狀態與節點訊息都保留。
 */
export function Layout() {
  useFollowWindowWidth()
  const layout = useCue((s) => s.layout)

  return (
    <div className="flex min-h-0 flex-1">
      <div className={sidebarColumnClass(layout)}>
        <Sidebar />
      </div>
      {layout === "wide" && <Stage />}
    </div>
  )
}
