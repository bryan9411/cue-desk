import { useState } from "react"
import { setTerminalBackend, type PrefsOverview, type TerminalBackendPref } from "../../ipc/api"
import type { BackendInfo } from "../../types"
import { Code, RadioGroup, SettingsGroup, SwitchRow, type RadioOption, type RunChange } from "../controls"

function backendOptions(iterm2Installed: boolean): RadioOption<TerminalBackendPref>[] {
  return [
    { value: "auto", label: "自動偵測", description: "有安裝 iTerm2 時使用 iTerm2，否則使用終端機。" },
    {
      value: "iterm2",
      label: "iTerm2",
      description: iterm2Installed ? "支援新分頁、分割窗格與同步標題。" : "這台 Mac 沒有安裝 iTerm2。",
      disabled: !iterm2Installed,
    },
    { value: "terminal", label: "終端機", description: "macOS 內建的 Terminal.app，只能開新視窗。" },
  ]
}

/** 選了 iTerm2 卻找不到時，說明目前實際使用的是終端機。 */
function fallbackNote(backend: BackendInfo): string | null {
  if (backend.fallback === "iterm2NotInstalled") return "找不到 iTerm2，目前改用終端機。"
  return null
}

const PRECISE_TABS_GUIDE = (
  <>
    透過 iTerm2 的 Python API 精準對應每個分頁。需在 iTerm2 勾選{" "}
    <Code>Settings › General › Magic › Enable Python API</Code>
    ，無須安裝 Python 或開啟輔助使用權限；首次連線時 iTerm2 可能詢問一次。
  </>
)

/** 精準分頁對應尚未提供，開關固定停用。 */
function ignorePreciseTabsChange() {}

interface TerminalTabProps {
  overview: PrefsOverview
  run: RunChange
  onOverviewChange: (patch: Partial<PrefsOverview>) => void
}

/** 終端機：Cue 要調度的終端機後端，以及 iTerm2 的連線方式。 */
export function TerminalTab({ overview, run, onOverviewChange }: TerminalTabProps) {
  const [switching, setSwitching] = useState(false)
  const { backend } = overview

  function handleBackendChange(pref: TerminalBackendPref) {
    setSwitching(true)
    void run(() =>
      setTerminalBackend(pref).then((info) => onOverviewChange({ terminalBackend: pref, backend: info })),
    ).finally(() => setSwitching(false))
  }

  return (
    <>
      <SettingsGroup title="終端機後端">
        <RadioGroup
          title="使用的終端機"
          value={overview.terminalBackend}
          options={backendOptions(backend.installed.iterm2)}
          disabled={switching}
          note={fallbackNote(backend)}
          onChange={handleBackendChange}
        />
      </SettingsGroup>
      <SettingsGroup title="iTerm2">
        <SwitchRow
          title="精準分頁對應"
          badge="即將推出"
          description={PRECISE_TABS_GUIDE}
          checked={false}
          disabled
          onChange={ignorePreciseTabsChange}
        />
      </SettingsGroup>
    </>
  )
}
