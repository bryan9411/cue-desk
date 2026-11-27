// 「跟隨系統深淺色」開關，開啟時可分別指定淺色與深色時使用的主題。
import { useEffect, useId, useState, type ChangeEvent } from "react"
import {
  getSystemAppearance,
  getThemePrefs,
  setThemePrefs,
  type SystemAppearance,
  type ThemePrefs,
} from "../../ipc/api"
import { onThemeChanged } from "../../ipc/events"
import { SwitchRow, type RunChange } from "../../prefs/controls"
import { onSystemAppearanceChanged } from "../../themes/followSystem"
import { allThemes } from "../../themes/registry"
import type { ThemeAppearance } from "../../themes/types"

const APPEARANCE_TEXT: Record<SystemAppearance, string> = {
  light: "淺色",
  dark: "深色",
}

const SLOT_KEY = {
  light: "lightTheme",
  dark: "darkTheme",
} as const satisfies Record<ThemeAppearance, keyof ThemePrefs>

const SELECT_CLASS =
  "w-48 rounded-sm border border-border-strong bg-base px-2 py-1 text-[13px] leading-5 text-primary focus-visible:outline-2 focus-visible:outline-focus-ring disabled:opacity-50"

/** 依分組列出指定明暗的主題；沒有符合主題的分組不列出。 */
function themeSectionsFor(appearance: ThemeAppearance) {
  return allThemes()
    .map((section) => ({ ...section, themes: section.themes.filter((theme) => theme.appearance === appearance) }))
    .filter((section) => section.themes.length > 0)
}

function switchDescription(appearance: SystemAppearance | null): string {
  const now = appearance ? `目前系統為${APPEARANCE_TEXT[appearance]}。` : ""
  return `依 macOS 的外觀自動切換主題。${now}開啟期間手動選擇其他主題會關閉此選項。`
}

/** 跟隨系統時，系統目前的外觀用的是哪一套就標示「使用中」。 */
function slotLabel(slot: ThemeAppearance, systemAppearance: SystemAppearance | null): string {
  const label = `${APPEARANCE_TEXT[slot]}時`
  return slot === systemAppearance ? `${label}（使用中）` : label
}

interface ThemeSlotRowProps {
  slot: ThemeAppearance
  value: string
  systemAppearance: SystemAppearance | null
  onChange: (slot: ThemeAppearance, themeId: string) => void
}

/** 一列主題下拉選單，只列出與這一列相同明暗的主題。 */
function ThemeSlotRow({ slot, value, systemAppearance, onChange }: ThemeSlotRowProps) {
  const id = useId()
  const sections = themeSectionsFor(slot)

  function handleChange(e: ChangeEvent<HTMLSelectElement>) {
    onChange(slot, e.target.value)
  }

  return (
    <div className="flex items-center justify-between gap-6 border-b border-border-subtle py-2.5 pl-4">
      <label htmlFor={id} className="text-[13px] leading-5 text-primary">
        {slotLabel(slot, systemAppearance)}
      </label>
      <select id={id} value={value} onChange={handleChange} className={SELECT_CLASS}>
        {sections.map((section) => (
          <optgroup key={section.group} label={section.label}>
            {section.themes.map((theme) => (
              <option key={theme.id} value={theme.id}>
                {theme.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  )
}

interface FollowSystemControlProps {
  run: RunChange
}

/**
 * 跟隨系統深淺色的設定。實際依系統外觀切換主題的是主視窗；這裡只寫入偏好，
 * 開關與選單的狀態一律以 `theme-changed` 帶回的偏好為準，其他視窗或選單改動時也會同步。
 */
export function FollowSystemControl({ run }: FollowSystemControlProps) {
  const [prefs, setPrefs] = useState<ThemePrefs | null>(null)
  const [systemAppearance, setSystemAppearance] = useState<SystemAppearance | null>(null)

  useEffect(() => {
    let cancelled = false
    let receivedPrefs = false
    let receivedAppearance = false
    function handlePrefs(next: ThemePrefs) {
      receivedPrefs = true
      setPrefs(next)
    }
    function handleAppearance(next: SystemAppearance) {
      receivedAppearance = true
      setSystemAppearance(next)
    }
    // 先訂閱再取初始值；等待期間已收到事件時，事件較新，捨棄取回的值。
    const stopPrefs = onThemeChanged(handlePrefs)
    const stopAppearance = onSystemAppearanceChanged(handleAppearance)
    getThemePrefs()
      .then((initial) => {
        if (!cancelled && !receivedPrefs) setPrefs(initial)
      })
      .catch(() => undefined)
    getSystemAppearance()
      .then((initial) => {
        if (!cancelled && !receivedAppearance) setSystemAppearance(initial)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      stopPrefs()
      stopAppearance()
    }
  }, [])

  const following = prefs?.followSystem ?? false

  function handleToggle(checked: boolean) {
    void run(() => setThemePrefs({ followSystem: checked }))
  }

  function handleSlotChange(slot: ThemeAppearance, themeId: string) {
    void run(() => setThemePrefs({ [SLOT_KEY[slot]]: themeId }))
  }

  return (
    <>
      <SwitchRow
        title="跟隨系統深淺色"
        description={switchDescription(systemAppearance)}
        checked={following}
        disabled={prefs === null}
        onChange={handleToggle}
      />
      {prefs && following && (
        <>
          <ThemeSlotRow
            slot="light"
            value={prefs.lightTheme}
            systemAppearance={systemAppearance}
            onChange={handleSlotChange}
          />
          <ThemeSlotRow
            slot="dark"
            value={prefs.darkTheme}
            systemAppearance={systemAppearance}
            onChange={handleSlotChange}
          />
        </>
      )}
    </>
  )
}
