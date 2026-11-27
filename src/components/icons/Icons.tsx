// 極簡細線內嵌 SVG 圖示：24 viewBox、stroke="currentColor"、不填色、不使用 emoji。
import type { ReactNode, SVGProps } from "react"

export type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & {
  /** 邊長（px），預設 16。 */
  size?: number
}

function Icon({ size = 16, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  )
}

export function Plus(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  )
}

export function ChevronRight(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.5 6l6 6-6 6" />
    </Icon>
  )
}

export function ChevronDown(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 9.5l6 6 6-6" />
    </Icon>
  )
}

export function Folder(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.5 7.5v10a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5V9.5A1.5 1.5 0 0 0 19 8h-7l-2-2.5H5A1.5 1.5 0 0 0 3.5 7v.5z" />
    </Icon>
  )
}

export function Terminal(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="1.5" />
      <path d="M7.5 10l3 2.5-3 2.5M12.5 15.5h4" />
    </Icon>
  )
}

/** Cue 標誌：一筆斜線指揮棒與落點。 */
export function CueMark(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 19L18 5" />
      <circle cx="18" cy="5" r="1" />
      <path d="M4 15.5c1.5.5 2.5 1.5 3 3" />
    </Icon>
  )
}

/** 警示三角形。 */
export function Warning(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10.7 4.6a1.5 1.5 0 0 1 2.6 0l7.4 13a1.5 1.5 0 0 1-1.3 2.2H4.6a1.5 1.5 0 0 1-1.3-2.2z" />
      <path d="M12 9.5v4.5M12 16.75v.25" />
    </Icon>
  )
}

/** Git 分支：主線與一條分出的支線。 */
export function GitBranch(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="7" cy="5.5" r="2" />
      <circle cx="7" cy="18.5" r="2" />
      <circle cx="17" cy="7" r="2" />
      <path d="M7 7.5v9M17 9c0 4.5-4.5 6-8.5 8.1" />
    </Icon>
  )
}

/** 單一 commit：線上的一個節點，用於 Detached HEAD。 */
export function GitCommit(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="3.5" />
      <path d="M3.5 12h5M15.5 12h5" />
    </Icon>
  )
}

// 開啟方式示意：同一個視窗外框，以內部分隔線區分。

export function LayoutWindow(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <path d="M3.5 8.5h17" />
    </Icon>
  )
}

export function LayoutTab(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <path d="M3.5 8.5h17M9.5 5v3.5M15 5v3.5" />
    </Icon>
  )
}

export function LayoutSplitRows(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <path d="M3.5 12h17" />
    </Icon>
  )
}

export function LayoutSplitColumns(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <path d="M12 5v14" />
    </Icon>
  )
}

export function Sound(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 9.5h3l4-3.5v12l-4-3.5h-3z" />
      <path d="M15 9.5a3.5 3.5 0 0 1 0 5M17.5 7a7 7 0 0 1 0 10" />
    </Icon>
  )
}

export function SoundOff(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 9.5h3l4-3.5v12l-4-3.5h-3z" />
      <path d="M15.5 10l4 4M19.5 10l-4 4" />
    </Icon>
  )
}

/** 設定：兩條滑桿，比齒輪在小尺寸更清楚。 */
export function Settings(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
      <circle cx="15" cy="8" r="2" />
      <circle cx="9" cy="16" r="2" />
    </Icon>
  )
}

/** 視窗置頂：圖釘。 */
export function Pin(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.5 4.5h5M10.5 4.5L10 9.5l-2.5 3h9L14 9.5l-.5-5M12 12.5V20" />
    </Icon>
  )
}

/** 並排終端：兩個並列的視窗。 */
export function Columns(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="7" height="14" rx="1.5" />
      <rect x="13.5" y="5" width="7" height="14" rx="1.5" />
    </Icon>
  )
}

/** 分頁整理：一個視窗上方兩個分頁。 */
export function Tabs(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="8.5" width="17" height="10.5" rx="1.5" />
      <path d="M4.5 8.5v-2a1 1 0 0 1 1-1H10a1 1 0 0 1 1 1v2M12.5 8.5V7a1 1 0 0 1 1-1H18a1 1 0 0 1 1 1v1.5" />
    </Icon>
  )
}

/** 切到寬版：箭頭由中線往兩側推開。 */
export function Expand(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 6v12M9 12H3.5M6 9.5L3.5 12 6 14.5M15 12h5.5M18 9.5l2.5 2.5-2.5 2.5" />
    </Icon>
  )
}

/** 切到窄版：箭頭由兩側往中線收合。 */
export function Collapse(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 6v12M3.5 12H9.5M7 9.5L9.5 12 7 14.5M20.5 12h-6M17 9.5L14.5 12l2.5 2.5" />
    </Icon>
  )
}

export function Search(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
    </Icon>
  )
}

export function Check(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  )
}

export function Close(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </Icon>
  )
}

/** 螢幕：送到螢幕 2／收回螢幕 1。 */
export function Monitor(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="4.5" width="17" height="12" rx="1.5" />
      <path d="M12 16.5V20M9 20h6" />
    </Icon>
  )
}

/** 在 Finder 開啟：帶側欄與清單的檔案瀏覽視窗，不使用 Finder 的商標圖像。 */
export function Finder(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <path d="M9 5v14M12 9.5h5.5M12 12.5h5.5M12 15.5h3.5" />
    </Icon>
  )
}

/** 重新命名：斜放的筆。 */
export function Pencil(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M15.5 5.5l3 3L9 18l-4 1 1-4z" />
      <path d="M13.5 7.5l3 3" />
    </Icon>
  )
}

/** 刪除：有蓋的垃圾桶。 */
export function Trash(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
      <path d="M6.5 7l.8 11.6a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10.5 11v5M13.5 11v5" />
    </Icon>
  )
}

/** 匯入：箭頭落進托盤。 */
export function Import(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 4v10M8 10.5l4 4 4-4" />
      <path d="M4.5 14v4a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-4" />
    </Icon>
  )
}
