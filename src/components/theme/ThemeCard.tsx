// 可點選的主題卡片：游標移入或聚焦時預覽，移開或失焦時還原，點擊才套用。
import { Check } from "../icons/Icons"
import type { ThemeAppearance, ThemeDef } from "../../themes/types"
import { ClassicSwatch } from "./ClassicSwatch"
import { ThemeThumbnail } from "./ThemeThumbnail"
import type { ThemePreview } from "./useThemePreview"

const APPEARANCE_TEXT: Record<ThemeAppearance, string> = {
  light: "淺色",
  dark: "深色",
}

/** 風格主題畫成縮圖，經典配色與我的主題畫成色票。 */
export type CardVariant = "thumbnail" | "swatch"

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
  preview: ThemePreview
  /** roving tabindex 用：`false` 時 Tab 鍵略過這張卡片。省略時一律可用 Tab 進入。 */
  tabStop?: boolean
  buttonRef?: (el: HTMLButtonElement | null) => void
  onFocused?: () => void
}

export function ThemeCard({
  theme,
  variant,
  current,
  previewing,
  preview,
  tabStop = true,
  buttonRef,
  onFocused,
}: ThemeCardProps) {
  const tag = cardTag(theme, variant, previewing && !current)

  function handleFocus() {
    onFocused?.()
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
