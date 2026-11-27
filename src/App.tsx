import { useEffect } from "react"
import { CommandPalette } from "./components/CommandPalette"
import { CreateSessionModal } from "./components/CreateSessionModal"
import { Layout } from "./components/shell/Layout"
import { PermissionBanner } from "./components/shell/PermissionBanner"
import { TitleBar } from "./components/shell/TitleBar"
import { useNativeMenu } from "./hooks/useNativeMenu"
import { onBranchChanged, subscribeSnapshots, subscribeUiPrefs } from "./ipc/events"
import { useCue } from "./store/useCue"

function App() {
  useNativeMenu()
  useEffect(() => {
    const { applySnapshot, applyBranchUpdate, setLastError, setUiPrefs, reportError } = useCue.getState()
    // 偏好設定視窗修改開關時，主視窗經由事件即時更新。
    const stopUiPrefs = subscribeUiPrefs(setUiPrefs, reportError)
    const stopSnapshots = subscribeSnapshots(applySnapshot, setLastError)
    const stopBranches = onBranchChanged(applyBranchUpdate)
    return () => {
      stopUiPrefs()
      stopSnapshots()
      stopBranches()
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
    </main>
  )
}

export default App
