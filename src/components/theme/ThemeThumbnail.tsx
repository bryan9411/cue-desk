// 主題縮圖：以該主題的變數即時繪製的迷你面板，不是圖片，主題定義改了縮圖就跟著變。
import { scopedThemeStyle } from "../../themes/engine"
import type { ThemeDef } from "../../themes/types"
import type { Status } from "../../types"
import { StatusLight } from "../StatusLight"

interface SampleSession {
  name: string
  status: Status
}

/** 三種由 Hook 驅動的狀態各一列，看得出這套主題的燈號顏色與形狀。 */
const SAMPLE_SESSIONS: readonly SampleSession[] = [
  { name: "claude", status: "running" },
  { name: "gemini", status: "waiting" },
  { name: "zsh", status: "done" },
]

const ROW_CLASS = "flex items-center gap-1 rounded-sm px-1 py-[1.5px] text-[9px] leading-[11px]"
/** 第一列畫成選中列，帶出主題的選中樣式（色塊、內框）。 */
const SELECTED_ROW_CLASS = `${ROW_CLASS} bg-selected [box-shadow:var(--selected-outline)]`

function SampleRow({ session, selected, theme }: { session: SampleSession; selected: boolean; theme: ThemeDef }) {
  return (
    <li className={selected ? SELECTED_ROW_CLASS : ROW_CLASS}>
      <StatusLight status={session.status} size={7} shape={theme.vars["--status-shape"]} />
      <span className="truncate">{session.name}</span>
    </li>
  )
}

/**
 * 純裝飾：卡片本身的文字已說明是哪套主題，縮圖對輔助技術隱藏。
 * 標題列分隔的高度依主題而不同（五線譜、色條），所以不固定比例、不裁切：
 * 縮圖填滿父元素給的高度，同一列以最高的那張為準。
 */
export function ThemeThumbnail({ theme }: { theme: ThemeDef }) {
  return (
    <div
      aria-hidden="true"
      style={scopedThemeStyle(theme)}
      className="flex min-h-20 flex-1 flex-col rounded-sm border-border-subtle bg-base pb-1.5 font-body text-primary [background-image:var(--texture)] [border-style:var(--border-style)] [border-width:var(--border-width)]"
    >
      <div className="header-rule mx-1.5 flex items-center justify-between gap-1 pt-1.5 pb-1">
        <span className="truncate font-heading text-[12px] leading-none [font-weight:var(--heading-weight)] [letter-spacing:var(--heading-tracking)]">
          Cue
        </span>
        <span className="shrink-0 rounded-sm border-border-strong bg-accent px-1 text-[8.5px] leading-[12px] text-on-accent shadow-control [border-style:var(--border-style)] [border-width:var(--border-width)]">
          新增
        </span>
      </div>
      <ul className="flex flex-col gap-px px-0.5 pt-1">
        {SAMPLE_SESSIONS.map((session, index) => (
          <SampleRow key={session.name} session={session} selected={index === 0} theme={theme} />
        ))}
      </ul>
    </div>
  )
}
