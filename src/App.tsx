import { useEffect } from "react"
import { CreateSessionModal } from "./components/CreateSessionModal"
import { Layout } from "./components/shell/Layout"
import { PermissionBanner } from "./components/shell/PermissionBanner"
import { TitleBar } from "./components/shell/TitleBar"
import { useNativeMenu } from "./hooks/useNativeMenu"
import { getUiPrefs } from "./ipc/api"
import { onBranchChanged, subscribeSnapshots } from "./ipc/events"
import { useCue } from "./store/useCue"

function App() {
  useNativeMenu()
  useEffect(() => {
    const { applySnapshot, applyBranchUpdate, setLastError, setUiPrefs, reportError } = useCue.getState()
    getUiPrefs().then(setUiPrefs).catch(reportError)
    const stopSnapshots = subscribeSnapshots(applySnapshot, setLastError)
    const stopBranches = onBranchChanged(applyBranchUpdate)
    return () => {
      stopSnapshots()
      stopBranches()
    }
  }, [])
  const createModal = useCue((s) => s.createModal)

  return (
    <main className="flex h-full flex-col">
      <TitleBar />
      <PermissionBanner />
      <Layout />
      {createModal && <CreateSessionModal workspaceId={createModal.workspaceId} />}
    </main>
  )
}

export default App
