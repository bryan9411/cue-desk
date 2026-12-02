import { useEffect, useState } from "react"
import { CommandPalette } from "./components/CommandPalette"
import { CreateSessionModal } from "./components/CreateSessionModal"
import { FirstRunCard } from "./components/FirstRunCard"
import { Layout } from "./components/shell/Layout"
import { PermissionBanner } from "./components/shell/PermissionBanner"
import { TitleBar } from "./components/shell/TitleBar"
import { useNativeMenu } from "./hooks/useNativeMenu"
import { getThemePrefs } from "./ipc/api"
import { onBranchChanged, onStatusUpdate, subscribeSnapshots, subscribeUiPrefs } from "./ipc/events"
import { useCue } from "./store/useCue"

function App() {
  useNativeMenu()
  useEffect(() => {
    const { applySnapshot, applyStatusUpdate, applyBranchUpdate, setLastError, setUiPrefs, reportError } =
      useCue.getState()
    // 偏好設定視窗修改開關時，主視窗經由事件即時更新。
    const stopUiPrefs = subscribeUiPrefs(setUiPrefs, reportError)
    const stopSnapshots = subscribeSnapshots(applySnapshot, setLastError)
    const stopStatuses = onStatusUpdate(({ sessionId, status }) => applyStatusUpdate(sessionId, status))
    const stopBranches = onBranchChanged(applyBranchUpdate)
    return () => {
      stopUiPrefs()
      stopSnapshots()
      stopStatuses()
      stopBranches()
    }
  }, [])
  const [showFirstRunCard, setShowFirstRunCard] = useState(false)
  useEffect(() => {
    let cancelled = false
    // 取不到偏好時不顯示：寧可少出現一次，也不要每次啟動都跳出來。
    getThemePrefs()
      .then((prefs) => {
        if (!cancelled) setShowFirstRunCard(!prefs.firstRunCardShown)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  const createModal = useCue((s) => s.createModal)
  const commandPaletteOpen = useCue((s) => s.commandPaletteOpen)

  return (
    <main className="flex h-full flex-col">
      <TitleBar />
      <PermissionBanner />
      <Layout />
      {createModal && <CreateSessionModal workspaceId={createModal.workspaceId} />}
      {commandPaletteOpen && <CommandPalette />}
      {showFirstRunCard && <FirstRunCard onDone={() => setShowFirstRunCard(false)} />}
    </main>
  )
}

export default App
