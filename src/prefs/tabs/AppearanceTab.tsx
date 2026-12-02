import { ask, open } from "@tauri-apps/plugin-dialog"
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react"
import { CustomThemeCard } from "../../components/theme/CustomThemeCard"
import { FollowSystemControl } from "../../components/theme/FollowSystemControl"
import { OpacitySlider } from "../../components/theme/OpacitySlider"
import { ThemeCard, type CardVariant } from "../../components/theme/ThemeCard"
import { useThemePreview, type ThemePreview } from "../../components/theme/useThemePreview"
import { Import } from "../../components/icons/Icons"
import { deleteCustomTheme, importItermcolors, renameCustomTheme } from "../../ipc/api"
import { CLASSIC_THEMES } from "../../themes/classic"
import { customThemeDefs } from "../../themes/registry"
import { STYLE_THEMES } from "../../themes/builtin"
import type { ThemeDef } from "../../themes/types"
import { useCue } from "../../store/useCue"
import { BUTTON_CLASS, SettingRow, SettingsGroup, type RunChange } from "../controls"

/** 每列的卡片數；上下方向鍵依此跨列移動。 */
const COLUMNS = 4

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

interface ThemeGridProps {
  title: string
  themes: readonly ThemeDef[]
  variant: CardVariant
  currentId: string | null
  preview: ThemePreview
  /** 包住每張卡片，例如加上操作列。 */
  wrapCard?: (theme: ThemeDef, card: ReactElement) => ReactNode
  /** 放在卡片下方，例如匯入按鈕。 */
  children?: ReactNode
}

/**
 * 一組主題卡片，每列 4 張。採 roving tabindex：Tab 鍵只停在一張卡片上（預設為目前的主題），
 * 方向鍵移動焦點，焦點移到哪張就預覽哪張。
 */
function ThemeGrid({ title, themes, variant, currentId, preview, wrapCard, children }: ThemeGridProps) {
  const currentIndex = themes.findIndex((theme) => theme.id === currentId)
  const [focusIndex, setFocusIndex] = useState(Math.max(currentIndex, 0))
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([])
  // 清單變短（刪除主題）時，停在最後一張，Tab 鍵仍能進到這組卡片。
  const tabStopIndex = Math.min(focusIndex, themes.length - 1)

  /** 只有焦點在卡片上時才由方向鍵移動；操作按鈕與名稱輸入框保留按鍵的原本作用。 */
  function isCardTarget(target: EventTarget): boolean {
    return cardRefs.current.some((card) => card === target)
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!isCardTarget(e.target)) return
    const next = gridIndexForKey(e.key, tabStopIndex, themes.length)
    if (next === null) return
    e.preventDefault()
    cardRefs.current[next]?.focus()
  }

  function registerCard(index: number) {
    return (el: HTMLButtonElement | null) => {
      cardRefs.current[index] = el
    }
  }

  function renderCard(theme: ThemeDef, index: number): ReactNode {
    const card = (
      <ThemeCard
        key={theme.id}
        theme={theme}
        variant={variant}
        current={theme.id === currentId}
        previewing={theme.id === preview.previewingId}
        tabStop={index === tabStopIndex}
        preview={preview}
        buttonRef={registerCard(index)}
        onFocused={() => setFocusIndex(index)}
      />
    )
    return wrapCard ? <Fragment key={theme.id}>{wrapCard(theme, card)}</Fragment> : card
  }

  return (
    <SettingsGroup title={title}>
      {themes.length > 0 && (
        <div role="group" aria-label={title} onKeyDown={handleKeyDown} className="grid grid-cols-4 gap-2.5 pt-3">
          {themes.map(renderCard)}
        </div>
      )}
      {children}
    </SettingsGroup>
  )
}

const IMPORT_DESCRIPTION = "選擇從 iTerm2 匯出的配色檔，Cue 會依其中的顏色產生一套主題，並調整到文字清楚可讀。"
const EMPTY_DESCRIPTION = `還沒有匯入的主題。${IMPORT_DESCRIPTION}`

async function pickAndImport() {
  const path = await open({
    multiple: false,
    directory: false,
    title: "選擇 .itermcolors 配色檔",
    filters: [{ name: "iTerm2 配色", extensions: ["itermcolors"] }],
  })
  if (typeof path === "string") await importItermcolors(path)
}

function deleteMessage(theme: ThemeDef, inUse: boolean): string {
  const message = `「${theme.name}」會從我的主題中刪除，刪除後無法復原。`
  return inUse ? `${message}\n\n目前正在使用這套主題，刪除後會改回預設主題。` : message
}

async function confirmAndDelete(theme: ThemeDef, inUse: boolean) {
  const ok = await ask(deleteMessage(theme, inUse), {
    title: "刪除主題",
    kind: "warning",
    okLabel: "刪除",
    cancelLabel: "取消",
  })
  if (ok) await deleteCustomTheme(theme.id)
}

interface CustomThemesProps {
  run: RunChange
  currentId: string | null
  preview: ThemePreview
}

/** 我的主題：匯入的 `.itermcolors` 卡片（可重新命名、刪除）與匯入按鈕；沒有主題時只留匯入說明。 */
function CustomThemes({ run, currentId, preview }: CustomThemesProps) {
  const customThemes = useCue((s) => s.customThemes)
  const themes = customThemeDefs(customThemes)
  const [importing, setImporting] = useState(false)

  function handleImport() {
    setImporting(true)
    void run(pickAndImport).finally(() => setImporting(false))
  }

  function wrapCard(theme: ThemeDef, card: ReactElement): ReactNode {
    function rename(name: string) {
      void run(() => renameCustomTheme(theme.id, name))
    }
    function remove() {
      void run(() => confirmAndDelete(theme, theme.id === currentId))
    }
    return (
      <CustomThemeCard theme={theme} onRename={rename} onDelete={remove}>
        {card}
      </CustomThemeCard>
    )
  }

  const description = themes.length > 0 ? IMPORT_DESCRIPTION : EMPTY_DESCRIPTION

  return (
    <ThemeGrid
      title="我的主題"
      themes={themes}
      variant="swatch"
      currentId={currentId}
      preview={preview}
      wrapCard={wrapCard}
    >
      <SettingRow title="匯入 .itermcolors" description={description}>
        <button type="button" disabled={importing} onClick={handleImport} className={BUTTON_CLASS}>
          <Import size={14} />
          選擇檔案…
        </button>
      </SettingRow>
    </ThemeGrid>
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

  // 用滑鼠預覽時，鍵盤焦點常停在左側分頁列，所以 Esc 要在整個視窗監聽，不能只靠分頁內的元素。
  // 已被其他元件處理的 Esc（例如取消重新命名）不還原預覽。
  const previewing = preview.previewingId !== null
  const cancelPreview = preview.cancel
  useEffect(() => {
    if (!previewing) return
    function handleEscape(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return
      e.preventDefault()
      cancelPreview()
    }
    window.addEventListener("keydown", handleEscape)
    return () => window.removeEventListener("keydown", handleEscape)
  }, [previewing, cancelPreview])

  return (
    <div>
      <SettingsGroup title="深淺色">
        <FollowSystemControl run={run} />
      </SettingsGroup>
      <ThemeGrid title="風格主題" themes={STYLE_THEMES} variant="thumbnail" currentId={currentId} preview={preview} />
      <ThemeGrid title="經典配色" themes={CLASSIC_THEMES} variant="swatch" currentId={currentId} preview={preview} />
      <CustomThemes run={run} currentId={currentId} preview={preview} />
      <SettingsGroup title="主視窗背景">
        <OpacitySlider run={run} />
      </SettingsGroup>
    </div>
  )
}
