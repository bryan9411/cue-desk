import { useRef, useState, type KeyboardEvent } from "react"
import { ClassicSwatch } from "../../components/theme/ClassicSwatch"
import { FollowSystemControl } from "../../components/theme/FollowSystemControl"
import { OpacitySlider } from "../../components/theme/OpacitySlider"
import { ThemeThumbnail } from "../../components/theme/ThemeThumbnail"
import { useThemePreview, type ThemePreview } from "../../components/theme/useThemePreview"
import { Check } from "../../components/icons/Icons"
import { CLASSIC_THEMES } from "../../themes/classic"
import { STYLE_THEMES } from "../../themes/builtin"
import type { ThemeAppearance, ThemeDef } from "../../themes/types"
import { useCue } from "../../store/useCue"
import { SettingsGroup, type RunChange } from "../controls"

/** 每列的卡片數；上下方向鍵依此跨列移動。 */
const COLUMNS = 4

const APPEARANCE_TEXT: Record<ThemeAppearance, string> = {
  light: "淺色",
  dark: "深色",
}

type CardVariant = "thumbnail" | "swatch"

/** 方向鍵在格狀卡片間移動，到邊界時停住；Home／End 跳到第一張與最後一張。其他按鍵回傳 `null`。 */
function gridIndexForKey(key: string, index: number, count: number): number | null {
  const last = count - 1
  switch (key) {
    case "ArrowRight":
      return Math.min(index + 1, last)
    case "ArrowLeft":
      return Math.max(index - 1, 0)
    case "ArrowDown":
      return index + COLUMNS <= last ? index + COLUMNS : index
    case "ArrowUp":
      return index - COLUMNS >= 0 ? index - COLUMNS : index
    case "Home":
      return 0
    case "End":
      return last
    default:
      return null
  }
}

const CARD_CLASS =
  "flex w-full min-w-0 flex-col gap-1.5 rounded-lg border p-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"

function cardClass(current: boolean, previewing: boolean): string {
  if (current) return `${CARD_CLASS} border-accent bg-surface ring-1 ring-accent`
  if (previewing) return `${CARD_CLASS} border-border-strong bg-surface`
  return `${CARD_CLASS} border-border-subtle hover:border-border-strong`
}

/** 卡片右下的標記：預覽中優先，其次是縮圖卡片的明暗；色票卡片平常不顯示。 */
function cardTag(theme: ThemeDef, variant: CardVariant, previewing: boolean): string | null {
  if (previewing) return "預覽中"
  return variant === "thumbnail" ? APPEARANCE_TEXT[theme.appearance] : null
}

interface ThemeCardProps {
  theme: ThemeDef
  variant: CardVariant
  current: boolean
  previewing: boolean
  tabStop: boolean
  preview: ThemePreview
  buttonRef: (el: HTMLButtonElement | null) => void
  onFocused: () => void
}

function ThemeCard({ theme, variant, current, previewing, tabStop, preview, buttonRef, onFocused }: ThemeCardProps) {
  const tag = cardTag(theme, variant, previewing && !current)

  function handleFocus() {
    onFocused()
    preview.preview(theme.id)
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      tabIndex={tabStop ? 0 : -1}
      onMouseEnter={() => preview.preview(theme.id)}
      onMouseLeave={preview.release}
      onFocus={handleFocus}
      onBlur={preview.release}
      onClick={() => preview.commit(theme.id)}
      className={cardClass(current, previewing)}
    >
      <span className="flex flex-1 flex-col">
        {variant === "thumbnail" ? <ThemeThumbnail theme={theme} /> : <ClassicSwatch theme={theme} />}
      </span>
      <span className="flex min-w-0 items-center gap-1 px-0.5">
        {current && <Check size={13} strokeWidth={2} className="shrink-0 text-accent" />}
        <span className="min-w-0 flex-1 truncate text-[12px] leading-4 text-primary">{theme.name}</span>
        {tag && <span className="shrink-0 text-[11px] leading-4 text-muted">{tag}</span>}
        {current && <span className="sr-only">，目前使用</span>}
      </span>
    </button>
  )
}

interface ThemeGridProps {
  title: string
  themes: readonly ThemeDef[]
  variant: CardVariant
  currentId: string | null
  preview: ThemePreview
}

/**
 * 一組主題卡片，每列 4 張。採 roving tabindex：Tab 鍵只停在一張卡片上（預設為目前的主題），
 * 方向鍵移動焦點，焦點移到哪張就預覽哪張。
 */
function ThemeGrid({ title, themes, variant, currentId, preview }: ThemeGridProps) {
  const currentIndex = themes.findIndex((theme) => theme.id === currentId)
  const [focusIndex, setFocusIndex] = useState(Math.max(currentIndex, 0))
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([])

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const next = gridIndexForKey(e.key, focusIndex, themes.length)
    if (next === null) return
    e.preventDefault()
    cardRefs.current[next]?.focus()
  }

  function registerCard(index: number) {
    return (el: HTMLButtonElement | null) => {
      cardRefs.current[index] = el
    }
  }

  return (
    <SettingsGroup title={title}>
      <div role="group" aria-label={title} onKeyDown={handleKeyDown} className="grid grid-cols-4 gap-2.5 pt-3">
        {themes.map((theme, index) => (
          <ThemeCard
            key={theme.id}
            theme={theme}
            variant={variant}
            current={theme.id === currentId}
            previewing={theme.id === preview.previewingId}
            tabStop={index === focusIndex}
            preview={preview}
            buttonRef={registerCard(index)}
            onFocused={() => setFocusIndex(index)}
          />
        ))}
      </div>
    </SettingsGroup>
  )
}

interface AppearanceTabProps {
  run: RunChange
}

/**
 * 外觀分頁。移到卡片上或以鍵盤聚焦時，主面板與偏好設定視窗一起預覽該主題；
 * 點擊或按 Enter／空白鍵才套用，移開、失焦或按 Esc 還原。
 */
export function AppearanceTab({ run }: AppearanceTabProps) {
  const currentId = useCue((s) => s.themeId)
  const preview = useThemePreview((commit) => void run(commit))

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Escape" || preview.previewingId === null) return
    e.preventDefault()
    preview.cancel()
  }

  return (
    <div onKeyDown={handleKeyDown}>
      <SettingsGroup title="深淺色">
        <FollowSystemControl run={run} />
      </SettingsGroup>
      <ThemeGrid title="風格主題" themes={STYLE_THEMES} variant="thumbnail" currentId={currentId} preview={preview} />
      <ThemeGrid title="經典配色" themes={CLASSIC_THEMES} variant="swatch" currentId={currentId} preview={preview} />
      <SettingsGroup title="主視窗背景">
        <OpacitySlider run={run} />
      </SettingsGroup>
    </div>
  )
}
