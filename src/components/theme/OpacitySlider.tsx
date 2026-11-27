// 主視窗背景的不透明度滑桿。
import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react"
import { setOpacity } from "../../ipc/api"
import { useThemePrefs } from "../../hooks/useThemePrefs"
import { throttle } from "../../lib/throttle"
import { SettingRow, type RunChange } from "../../prefs/controls"
import { useCue } from "../../store/useCue"
import { DEFAULT_THEME_ID } from "../../themes/builtin"
import { findTheme } from "../../themes/registry"

const MIN_PERCENT = 70
const MAX_PERCENT = 100
/** 拖曳時每次寫設定都會讓主視窗重畫背景，間隔太短只是白忙；60ms 拖起來仍然跟手。 */
const SEND_INTERVAL_MS = 60

const SOLID_THEME_TEXT = "此主題為實色風格，已停用毛玻璃與透明度。"
const OPACITY_TEXT = "100% 為完全不透明；數值越低，越能透出後方的毛玻璃。"

function toPercent(opacity: number): number {
  return Math.round(opacity * 100)
}

/** 軌道已填滿的比例交給 `range-slider` 的 `--range-fill` 畫出來。 */
function fillStyle(percent: number): CSSProperties {
  const fill = ((percent - MIN_PERCENT) / (MAX_PERCENT - MIN_PERCENT)) * 100
  return { "--range-fill": `${fill}%` } as CSSProperties
}

function valueClass(disabled: boolean): string {
  const tone = disabled ? "text-muted" : "text-primary"
  return `w-10 text-right text-[13px] leading-5 tabular-nums ${tone}`
}

interface OpacitySliderProps {
  run: RunChange
}

/**
 * 拖曳時畫面先顯示拖到的值，節流寫入設定；`theme-changed` 帶回相同的值後才改回顯示已保存的值，
 * 避免較早送出的值回來時把滑桿拉回去。目前主題是實色風格時停用，但保留原本的值。
 */
export function OpacitySlider({ run }: OpacitySliderProps) {
  const prefs = useThemePrefs()
  const solidTheme = useCue((s) => !findTheme(s.themeId ?? DEFAULT_THEME_ID).vibrancy)
  const [draft, setDraft] = useState<number | null>(null)
  const runRef = useRef(run)
  const [send] = useState(() => throttle(saveOpacity, SEND_INTERVAL_MS))

  useEffect(() => {
    runRef.current = run
  })

  // 切換分頁或關閉視窗時，拖曳中最後的值不能丟掉。
  useEffect(() => () => send.flush(), [send])

  const savedPercent = prefs ? toPercent(prefs.opacity) : MAX_PERCENT
  if (draft !== null && draft === savedPercent) setDraft(null)
  const shownPercent = draft ?? savedPercent
  const disabled = prefs === null || solidTheme

  function saveOpacity(percent: number) {
    void runRef.current(() =>
      setOpacity(percent / 100).catch((e: unknown) => {
        // 寫入失敗時改回顯示已保存的值，錯誤交給偏好設定視窗顯示。
        setDraft(null)
        throw e
      }),
    )
  }

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const percent = Number(e.target.value)
    setDraft(percent)
    send(percent)
  }

  return (
    <SettingRow title="不透明度" description={solidTheme ? SOLID_THEME_TEXT : OPACITY_TEXT}>
      <div className="mt-0.5 flex shrink-0 items-center gap-3">
        <input
          type="range"
          min={MIN_PERCENT}
          max={MAX_PERCENT}
          step={1}
          value={shownPercent}
          disabled={disabled}
          aria-label="主視窗背景不透明度"
          aria-valuetext={`${shownPercent}%`}
          onChange={handleChange}
          style={fillStyle(shownPercent)}
          className="range-slider w-40"
        />
        <span aria-hidden="true" className={valueClass(disabled)}>
          {shownPercent}%
        </span>
      </div>
    </SettingRow>
  )
}
