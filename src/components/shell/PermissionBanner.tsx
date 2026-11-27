import { useEffect, useState } from "react"
import { openAutomationSettings } from "../../ipc/api"
import { subscribeAutomation } from "../../ipc/events"
import { useCue } from "../../store/useCue"
import { Warning } from "../icons/Icons"

const OPEN_FAILED_TEXT = "無法開啟系統設定，請自行前往「隱私權與安全性 › 自動化」。"

function useAutomationDenied(): boolean {
  const [denied, setDenied] = useState(false)
  useEffect(() => subscribeAutomation(setDenied), [])
  return denied
}

/** 點名目前控制的終端機；尚未取得快照時兩者都提。 */
function deniedText(backendId: string | undefined): string {
  if (backendId === "iterm2") return "Cue 無法控制 iTerm2。請在系統設定允許自動化權限。"
  if (backendId === "terminal") return "Cue 無法控制終端機。請在系統設定允許自動化權限。"
  return "Cue 無法控制 iTerm2／終端機。請在系統設定允許自動化權限。"
}

/**
 * 自動化權限被拒時固定在標題列下方的橫幅，任何一次終端機腳本成功後自動收起。
 * 背景不透明，毛玻璃主題下也能清楚閱讀。
 */
export function PermissionBanner() {
  const denied = useAutomationDenied()
  const backendId = useCue((s) => s.backend?.id)
  const [openFailed, setOpenFailed] = useState(false)

  function showOpenFailed() {
    setOpenFailed(true)
  }

  function handleOpenSettings() {
    setOpenFailed(false)
    openAutomationSettings().catch(showOpenFailed)
  }

  if (!denied) return null

  return (
    <section role="alert" className="shrink-0 border-b border-border-subtle bg-surface px-3 py-2.5">
      <div className="grid grid-cols-[16px_1fr] items-start gap-x-2.5 gap-y-2">
        <Warning className="mt-0.5 text-status-waiting" />
        <p className="text-[13px] leading-5 text-primary">{deniedText(backendId)}</p>
        <div className="col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            onClick={handleOpenSettings}
            className="rounded-sm border border-border-strong px-2.5 py-0.5 text-[12px] leading-5 text-primary hover:bg-selected focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            開啟系統設定
          </button>
          {openFailed && <p className="text-[12px] leading-4 text-status-waiting">{OPEN_FAILED_TEXT}</p>}
        </div>
      </div>
    </section>
  )
}
