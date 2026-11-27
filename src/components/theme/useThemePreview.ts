// 主題卡片的即時預覽：游標移入或聚焦時預覽，移開、失焦或 Esc 還原，點擊才提交。
import { useEffect, useRef, useState } from "react"
import { cancelPreview, commitTheme, previewTheme } from "../../themes/engine"

/**
 * 游標從一張卡片移到相鄰卡片、或方向鍵移動焦點時，會先離開舊卡片再進入新卡片。
 * 稍等一下再還原，期間預覽了別張就不還原，畫面不會先閃回目前的主題。
 */
const RELEASE_DELAY_MS = 80

export interface ThemePreview {
  /** 正在預覽的主題；沒有預覽時為 `null`。 */
  previewingId: string | null
  preview: (id: string) => void
  /** 離開卡片：稍後還原，期間又預覽別張就取消還原。 */
  release: () => void
  /** 立即還原（Esc）。 */
  cancel: () => void
  /** 套用並保存；失敗時由 `onCommit` 的呼叫端處理錯誤。 */
  commit: (id: string) => void
}

/** `onCommit` 負責呼叫 `commitTheme` 並處理失敗，例如交給偏好設定視窗統一顯示錯誤。 */
export function useThemePreview(onCommit: (commit: () => Promise<void>) => void): ThemePreview {
  const [previewingId, setPreviewingId] = useState<string | null>(null)
  const releaseTimer = useRef<number | null>(null)

  function clearReleaseTimer() {
    if (releaseTimer.current === null) return
    window.clearTimeout(releaseTimer.current)
    releaseTimer.current = null
  }

  function cancel() {
    clearReleaseTimer()
    setPreviewingId(null)
    cancelPreview()
  }

  function preview(id: string) {
    clearReleaseTimer()
    setPreviewingId(id)
    previewTheme(id)
  }

  function release() {
    clearReleaseTimer()
    releaseTimer.current = window.setTimeout(cancel, RELEASE_DELAY_MS)
  }

  function commit(id: string) {
    clearReleaseTimer()
    setPreviewingId(null)
    onCommit(() => commitTheme(id))
  }

  // 離開外觀分頁時還原；沒有預覽時 `cancelPreview` 不做任何事。
  useEffect(
    () => () => {
      if (releaseTimer.current !== null) window.clearTimeout(releaseTimer.current)
      cancelPreview()
    },
    [],
  )

  return { previewingId, preview, release, cancel, commit }
}
