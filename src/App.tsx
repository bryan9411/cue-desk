import { useEffect } from "react"
import { CreateSessionModal } from "./components/CreateSessionModal"
import { Layout } from "./components/shell/Layout"
import { TitleBar } from "./components/shell/TitleBar"
import { onBranchChanged, subscribeSnapshots } from "./ipc/events"
import { useCue } from "./store/useCue"

function App() {
  useEffect(() => {
    const { applySnapshot, applyBranchUpdate, setLastError } = useCue.getState()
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
      <Layout />
      {createModal && <CreateSessionModal workspaceId={createModal.workspaceId} />}
    </main>
  )
}

export default App
