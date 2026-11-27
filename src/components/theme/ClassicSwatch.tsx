// 經典配色的色票：背景色塊上排 4 個 ANSI 色點。推導後的主題沒有保留原始 ANSI 色，
// 這 4 個點直接讀它們推導出的變數：洋紅（強調色）、藍（執行中）、黃（等待）、綠（完成）。
import { scopedThemeStyle } from "../../themes/engine"
import type { ThemeDef } from "../../themes/types"

const DOT_CLASSES = ["text-accent", "text-status-running", "text-status-waiting", "text-status-done"] as const

function Dot({ className }: { className: string }) {
  return (
    <svg width={9} height={9} viewBox="0 0 10 10" className={className}>
      <circle cx="5" cy="5" r="5" fill="currentColor" />
    </svg>
  )
}

/** 純裝飾：卡片本身的文字已說明是哪套配色，色票對輔助技術隱藏。 */
export function ClassicSwatch({ theme }: { theme: ThemeDef }) {
  return (
    <div
      aria-hidden="true"
      style={scopedThemeStyle(theme)}
      className="flex h-9 items-center gap-1.5 rounded-sm border border-border-subtle bg-base px-2.5"
    >
      {DOT_CLASSES.map((className) => (
        <Dot key={className} className={className} />
      ))}
      <span className="ml-auto font-mono text-[10px] leading-none text-primary">Aa</span>
    </div>
  )
}
