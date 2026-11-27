import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import type { PrefsTab } from "../ipc/api"
import { onPrefsTab } from "../ipc/events"

interface TabInfo {
  id: PrefsTab
  label: string
  summary: string
}

const TABS: readonly TabInfo[] = [
  { id: "general", label: "一般", summary: "新工作階段的開啟方式與視窗行為。" },
  { id: "terminal", label: "終端機", summary: "Cue 要調度的終端機，以及 iTerm2 的連線方式。" },
  { id: "appearance", label: "外觀", summary: "主題、跟隨系統深淺色與背景透明度。" },
  { id: "notifications", label: "通知", summary: "工作階段完成或等待回應時的音效與系統通知。" },
  { id: "advanced", label: "進階", summary: "設定檔與 Hook 腳本的位置。" },
]

function isPrefsTab(value: string | null): value is PrefsTab {
  return TABS.some((tab) => tab.id === value)
}

/** 開啟視窗時由網址參數指定的分頁；沒有或不認得時為「一般」。 */
function initialTab(): PrefsTab {
  const requested = new URLSearchParams(window.location.search).get("tab")
  return isPrefsTab(requested) ? requested : "general"
}

/** 方向鍵在頭尾循環，Home／End 跳到第一個與最後一個。其他按鍵回傳 `null`。 */
function tabIndexForKey(key: string, current: number): number | null {
  const last = TABS.length - 1
  switch (key) {
    case "ArrowDown":
      return current === last ? 0 : current + 1
    case "ArrowUp":
      return current === 0 ? last : current - 1
    case "Home":
      return 0
    case "End":
      return last
    default:
      return null
  }
}

function tabButtonId(tab: PrefsTab): string {
  return `prefs-tab-${tab}`
}

function tabPanelId(tab: PrefsTab): string {
  return `prefs-panel-${tab}`
}

const TAB_CLASS =
  "w-full rounded-sm px-2.5 py-1.5 text-left text-[13px] leading-5 focus-visible:outline-2 focus-visible:outline-focus-ring"
const TAB_SELECTED_CLASS = `${TAB_CLASS} bg-selected text-primary`
const TAB_IDLE_CLASS = `${TAB_CLASS} text-muted hover:bg-surface hover:text-primary`

/**
 * 偏好設定視窗：左側直式分頁，右側是目前分頁的內容。
 * 分頁採 roving tabindex：Tab 鍵只停在選中的分頁上，方向鍵移動並立即切換。
 */
export function PrefsApp() {
  const [activeTab, setActiveTab] = useState<PrefsTab>(initialTab)
  const tabRefs = useRef<Partial<Record<PrefsTab, HTMLButtonElement | null>>>({})
  const active = TABS.find((tab) => tab.id === activeTab) ?? TABS[0]

  // 視窗已開啟時，從其他入口再次開啟（例如選單「外觀設定…」）會送來要切換的分頁。
  useEffect(() => onPrefsTab(setActiveTab), [])

  function handleTabListKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const next = tabIndexForKey(e.key, TABS.indexOf(active))
    if (next === null) return
    e.preventDefault()
    const { id } = TABS[next]
    setActiveTab(id)
    tabRefs.current[id]?.focus()
  }

  function registerTab(id: PrefsTab) {
    return (el: HTMLButtonElement | null) => {
      tabRefs.current[id] = el
    }
  }

  return (
    <div className="flex h-full bg-base text-primary">
      <nav className="w-44 shrink-0 border-r border-border-subtle bg-sidebar px-2 py-3">
        <div
          role="tablist"
          aria-label="偏好設定分頁"
          aria-orientation="vertical"
          onKeyDown={handleTabListKeyDown}
          className="flex flex-col gap-0.5"
        >
          {TABS.map((tab) => (
            <button
              key={tab.id}
              ref={registerTab(tab.id)}
              type="button"
              role="tab"
              id={tabButtonId(tab.id)}
              aria-selected={tab.id === activeTab}
              aria-controls={tabPanelId(tab.id)}
              tabIndex={tab.id === activeTab ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              className={tab.id === activeTab ? TAB_SELECTED_CLASS : TAB_IDLE_CLASS}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>
      <section
        role="tabpanel"
        id={tabPanelId(active.id)}
        aria-labelledby={tabButtonId(active.id)}
        tabIndex={0}
        className="min-w-0 flex-1 overflow-y-auto px-8 pt-6 pb-8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring"
      >
        <h1 className="header-rule pb-2 font-heading text-title leading-tight [font-weight:var(--heading-weight)] [letter-spacing:var(--heading-tracking)]">
          {active.label}
        </h1>
        <p className="mt-3 text-[13px] leading-5 text-muted">{active.summary}</p>
      </section>
    </div>
  )
}
