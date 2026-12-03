import { tidyAllWindows } from "../../commands/arrange"
import { usePendingTask } from "../../hooks/usePendingTask"
import { arrangeBesideTerminal, openPrefs, setSoundEnabled } from "../../ipc/api"
import { selectSoundEnabled, selectCapabilities, useCue } from "../../store/useCue"
import type { BackendInfo } from "../../types"
import { Close, Columns, Pin, Settings, Sound, SoundOff, Tabs } from "../icons/Icons"

const BACKEND_NAME = { iterm2: "iTerm2", terminal: "終端機" } as const

const TEXT_BUTTON_CLASS =
  "flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-sm border border-border-subtle px-2 py-1 text-[12px] leading-4 text-primary hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus-ring disabled:opacity-50"

const ICON_BUTTON_CLASS =
  "rounded-sm p-1 text-muted hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-focus-ring disabled:opacity-50"

/** 指定 iTerm2 卻沒有安裝時，狀態點改用提醒色並說明原因。 */
function backendDotClass(backend: BackendInfo): string {
  const tone = backend.fallback ? "fill-status-waiting" : "fill-accent"
  return `shrink-0 ${tone}`
}

function backendTitle(backend: BackendInfo): string {
  if (backend.fallback === "iterm2NotInstalled") return "找不到 iTerm2，改用終端機"
  return `目前使用 ${BACKEND_NAME[backend.id]}`
}

/** 目前終端機後端的狀態點與名稱；視窗置頂時附上低調的「置頂」標記。 */
function TerminalStatus() {
  const backend = useCue((s) => s.backend)
  const alwaysOnTop = useCue((s) => s.uiPrefs?.alwaysOnTop ?? false)

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 text-[12px] leading-4 text-muted">
      {backend && (
        <span className="flex min-w-0 items-center gap-1.5" title={backendTitle(backend)}>
          <svg width="6" height="6" viewBox="0 0 6 6" aria-hidden="true" className={backendDotClass(backend)}>
            <circle cx="3" cy="3" r="3" />
          </svg>
          <span className="truncate">{BACKEND_NAME[backend.id]}</span>
        </span>
      )}
      {alwaysOnTop && (
        <span className="flex shrink-0 items-center gap-0.5 opacity-80" title="視窗置頂中">
          <Pin size={12} />
          置頂
        </span>
      )}
    </div>
  )
}

/** 音效開關：label 固定，以 `aria-pressed` 表達開或關。 */
function SoundToggle() {
  const soundEnabled = useCue(selectSoundEnabled)
  const loaded = useCue((s) => s.uiPrefs !== null)
  const setUiPrefs = useCue((s) => s.setUiPrefs)
  const reportError = useCue((s) => s.reportError)
  const SoundIcon = soundEnabled ? Sound : SoundOff
  const title = soundEnabled ? "通知音效已開啟" : "通知音效已關閉"

  function handleToggle() {
    setSoundEnabled(!soundEnabled).then(setUiPrefs).catch(reportError)
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      disabled={!loaded}
      aria-label="通知音效"
      aria-pressed={soundEnabled}
      title={title}
      className={ICON_BUTTON_CLASS}
    >
      <SoundIcon size={16} />
    </button>
  )
}

/** 開啟偏好設定視窗；已開啟時聚焦並維持原本的分頁。 */
function SettingsButton() {
  const reportError = useCue((s) => s.reportError)

  function handleOpenPrefs() {
    openPrefs().catch(reportError)
  }

  return (
    <button
      type="button"
      onClick={handleOpenPrefs}
      aria-label="偏好設定"
      title="偏好設定"
      className={ICON_BUTTON_CLASS}
    >
      <Settings size={16} />
    </button>
  )
}

/** 並排終端與分頁整理；兩者都會移動視窗，一次只執行一個。 */
function ArrangeButtons() {
  const reportError = useCue((s) => s.reportError)
  const canMergeTabs = useCue((s) => selectCapabilities(s)?.preciseTabs ?? false)
  const { pending, run } = usePendingTask()

  function handleArrangeBeside() {
    run(arrangeBesideTerminal, reportError)
  }

  function handleTidy() {
    run(tidyAllWindows, reportError)
  }

  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        onClick={handleArrangeBeside}
        disabled={pending}
        title="把最前面的終端機視窗移到 Cue 右側"
        className={TEXT_BUTTON_CLASS}
      >
        <Columns size={14} className="shrink-0" />
        <span className="truncate">並排終端</span>
      </button>
      <button
        type="button"
        onClick={handleTidy}
        disabled={pending}
        title={canMergeTabs ? "把所有終端機合併成一個視窗的分頁" : "依工作區把終端機視窗收攏到螢幕 1"}
        className={TEXT_BUTTON_CLASS}
      >
        <Tabs size={14} className="shrink-0" />
        <span className="truncate">分頁整理</span>
      </button>
    </div>
  )
}

/** 收攏視窗後的說明，例如有視窗留在原位。 */
function ArrangeNotice() {
  const notice = useCue((s) => s.arrangeNotice)
  const setArrangeNotice = useCue((s) => s.setArrangeNotice)
  if (!notice) return null

  function handleDismiss() {
    setArrangeNotice(null)
  }

  return (
    <div className="mt-1.5 flex items-start gap-1 text-[12px] leading-4 text-muted">
      <p role="status" className="min-w-0 flex-1 py-0.5">
        {notice}
      </p>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="關閉說明"
        title="關閉說明"
        className={ICON_BUTTON_CLASS}
      >
        <Close size={12} />
      </button>
    </div>
  )
}

/** 側邊欄底部的控制列：上排是整理終端機視窗的動作，下排是終端機狀態與常用開關。 */
export function BottomBar() {
  return (
    <div className="shrink-0 border-t border-border-subtle px-2 pt-2 pb-1.5">
      <ArrangeButtons />
      <ArrangeNotice />
      <div className="mt-1.5 flex items-center gap-1">
        <TerminalStatus />
        <SoundToggle />
        <SettingsButton />
      </div>
    </div>
  )
}
