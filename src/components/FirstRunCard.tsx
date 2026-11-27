// 首次啟動的「挑選你的外觀」卡片：游標移到縮圖上預覽，點選即套用；不論怎麼關閉，之後都不再出現。
import { useEffect, useId, useRef, type KeyboardEvent } from "react"
import { markFirstRunCardShown } from "../ipc/api"
import { useCue } from "../store/useCue"
import { STYLE_THEMES } from "../themes/builtin"
import { ThemeCard } from "./theme/ThemeCard"
import { useThemePreview } from "./theme/useThemePreview"

export function FirstRunCard({ onDone }: { onDone: () => void }) {
  const currentId = useCue((s) => s.themeId)
  const layout = useCue((s) => s.layout)
  const reportError = useCue((s) => s.reportError)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const skipRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const preview = useThemePreview(applyAndClose)
  const gridClass = layout === "wide" ? "grid grid-cols-4 gap-2.5" : "grid grid-cols-2 gap-2.5"

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    // showModal 會把焦點交給第一張卡片並觸發預覽；改停在「之後再說」，開啟時畫面維持原樣。
    skipRef.current?.focus()
  }, [])

  function close() {
    dialogRef.current?.close()
  }

  // 主題在呼叫的當下就已套用，之後才關閉，畫面不會先閃回原本的主題。
  function applyAndClose(commit: () => Promise<void>) {
    commit().catch(reportError)
    close()
  }

  function handleClose() {
    preview.cancel()
    markFirstRunCardShown().catch(reportError)
    onDone()
  }

  // 自己處理 Esc：沒有使用者操作就開啟的 dialog，瀏覽器可能只送出 cancel 卻不關閉。
  function handleKeyDown(e: KeyboardEvent<HTMLDialogElement>) {
    if (e.key !== "Escape") return
    e.preventDefault()
    close()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleClose}
      onKeyDown={handleKeyDown}
      className="m-auto max-h-[calc(100%-24px)] w-[calc(100%-24px)] max-w-150 overflow-y-auto rounded-lg border border-border-strong bg-base p-0 text-primary shadow-panel transition-[translate,opacity] duration-150 backdrop:bg-base/70 starting:translate-y-2 starting:opacity-0 motion-reduce:transition-none"
    >
      <div className="flex flex-col gap-4 px-4 pb-4 pt-3">
        <header className="flex flex-col gap-1 pb-2 header-rule">
          <h2 id={titleId} className="font-heading text-[17px] leading-6 [font-weight:var(--heading-weight)]">
            挑選你的外觀
          </h2>
          <p className="text-[13px] leading-5 text-muted">
            游標移到縮圖上就能預覽，點一下即套用。之後可以在偏好設定的「外觀」分頁更換。
          </p>
        </header>

        <div role="group" aria-label="風格主題" className={gridClass}>
          {STYLE_THEMES.map((theme) => (
            <ThemeCard
              key={theme.id}
              theme={theme}
              variant="thumbnail"
              current={theme.id === currentId}
              previewing={theme.id === preview.previewingId}
              preview={preview}
            />
          ))}
        </div>

        <div className="flex justify-end">
          <button
            ref={skipRef}
            type="button"
            onClick={close}
            className="rounded-sm border border-border-subtle px-3 py-1 text-[13px] leading-5 hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            之後再說
          </button>
        </div>
      </div>
    </dialog>
  )
}
