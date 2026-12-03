import { useEffect, useState, type ReactNode } from "react"
import { setTerminalBackend, type Iterm2ApiStatus, type PrefsOverview, type TerminalBackendPref } from "../../ipc/api"
import { subscribeIterm2ApiStatus } from "../../ipc/events"
import type { BackendInfo } from "../../types"
import { Code, RadioGroup, SettingRow, SettingsGroup, type RadioOption, type RunChange } from "../controls"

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

interface StatusView {
  label: string
  /** 狀態點的顏色。 */
  dotClass: string
  /** 目前的情況，或使用者接下來要做的事。 */
  hint: ReactNode
}

const API_STATUS: Record<Iterm2ApiStatus, StatusView> = {
  disabled: {
    label: "未啟用",
    dotClass: "fill-muted",
    hint: "iTerm2 沒有執行，或不是目前使用的終端機。",
  },
  notEnabledInIterm: {
    label: "尚未開啟 Python API",
    dotClass: "fill-status-waiting",
    hint: (
      <>
        請在 iTerm2 勾選 <Code>Settings › General › Magic › Enable Python API</Code>
        。無須安裝 Python 或開啟輔助使用權限；首次連線時 iTerm2 可能詢問一次。
      </>
    ),
  },
  connecting: {
    label: "連線中",
    dotClass: "fill-muted",
    hint: "首次連線時 iTerm2 可能詢問是否允許。",
  },
  connected: {
    label: "已連線",
    dotClass: "fill-accent",
    hint: "開關視窗或分頁時，工作階段清單會立即更新。",
  },
  unauthorized: {
    label: "未授權",
    dotClass: "fill-status-waiting",
    hint: (
      <>
        請在 <Code>系統設定 › 隱私權與安全性 › 自動化</Code> 允許 Cue 控制 iTerm2，Cue 會自動重新連線。
      </>
    ),
  },
}

/** 與 iTerm2 的連線狀態；取得之前只顯示標題與用途。 */
function PreciseTabsRow() {
  const [status, setStatus] = useState<Iterm2ApiStatus | null>(null)
  useEffect(() => subscribeIterm2ApiStatus(setStatus), [])
  const view = status && API_STATUS[status]

  return (
    <SettingRow
      title="精準分頁"
      description={
        <>
          <p>連線後可以單獨搬動一個分頁；未連線時會移動整個視窗。</p>
          {view && <p className="mt-1">{view.hint}</p>}
        </>
      }
    >
      <p role="status" className="flex shrink-0 items-center gap-1.5 text-[12px] leading-5 text-primary">
        {view && (
          <>
            <svg width="6" height="6" viewBox="0 0 6 6" aria-hidden="true" className={view.dotClass}>
              <circle cx="3" cy="3" r="3" />
            </svg>
            {view.label}
          </>
        )}
      </p>
    </SettingRow>
  )
}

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
        <PreciseTabsRow />
      </SettingsGroup>
    </>
  )
}
