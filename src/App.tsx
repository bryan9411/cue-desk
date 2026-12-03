import { useEffect, useState } from "react"
import { playDoneChime, unlockAudioOnFirstInteraction } from "./audio/chime"
import { CommandPalette } from "./components/CommandPalette"
import { CreateSessionModal } from "./components/CreateSessionModal"
import { FirstRunCard } from "./components/FirstRunCard"
import { Layout } from "./components/shell/Layout"
import { PermissionBanner } from "./components/shell/PermissionBanner"
import { TitleBar } from "./components/shell/TitleBar"
import { useNativeMenu } from "./hooks/useNativeMenu"
import { getThemePrefs } from "./ipc/api"
import {
  onBranchChanged,
  onStatusUpdate,
  subscribeScreenCount,
  subscribeSnapshots,
  subscribeUiPrefs,
} from "./ipc/events"
import { selectSoundEnabled, useCue } from "./store/useCue"
import type { StatusUpdate } from "./types"

/** 套用狀態事件；轉為 `done` 且音效開啟時播放提示音。`waiting` 只亮燈，不出聲打擾當下的操作。 */
function applyStatusAndChime(update: StatusUpdate) {
  const transition = useCue.getState().applyStatusUpdate(update)
  if (transition?.to === "done" && selectSoundEnabled(useCue.getState())) playDoneChime()
}

function App() {
  useNativeMenu()
  useEffect(() => {
    const { applySnapshot, applyBranchUpdate, setLastError, setUiPrefs, setScreenCount, reportError } =
      useCue.getState()
    // 偏好設定視窗修改開關時，主視窗經由事件即時更新。
    const stopUiPrefs = subscribeUiPrefs(setUiPrefs, reportError)
    const stopScreenCount = subscribeScreenCount(setScreenCount, reportError)
    const stopSnapshots = subscribeSnapshots(applySnapshot, setLastError)
    const stopStatuses = onStatusUpdate(applyStatusAndChime)
    const stopBranches = onBranchChanged(applyBranchUpdate)
    return () => {
      stopUiPrefs()
      stopScreenCount()
      stopSnapshots()
      stopStatuses()
      stopBranches()
    }
  }, [])
  useEffect(unlockAudioOnFirstInteraction, [])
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
