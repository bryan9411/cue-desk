// 角色與場景的可重用部件。座標都在 160 × 120 的 viewBox 內；
// 會隨姿勢移動的部件（頭、杯子、熱氣）以自己的原點繪製，由姿勢用外層 <g transform> 擺位，
// 部件本身的 className 群組不放 transform 屬性，留給 CSS 動畫使用（CSS transform 會蓋掉屬性）。
import type { ReactNode } from "react"

export type Tone = "main" | "soft" | "paper" | "ink"
type Weight = "fine" | "regular" | "bold"

const TONE_CLASS: Record<Tone, string> = {
  main: "char-tone char-tone-main",
  soft: "char-tone char-tone-soft",
  paper: "char-tone char-tone-paper",
  ink: "char-tone char-tone-ink",
}

const LIMB_FILL_CLASS: Record<Tone, string> = {
  main: "char-limb char-limb-main",
  soft: "char-limb char-limb-soft",
  paper: "char-limb char-limb-paper",
  ink: "char-limb char-limb-ink",
}

const WEIGHT_CLASS: Record<Weight, string> = {
  fine: "char-ink char-ink-fine",
  regular: "char-ink",
  bold: "char-ink char-ink-bold",
}

/** 墨線輪廓比色塊寬出的量，左右各一半就是看得到的線寬。 */
const LIMB_OUTLINE = 3.6

/** 一塊有墨線輪廓的色塊：先鋪錯位的色塊，再描同一條路徑的墨線。 */
export function Inked({ d, tone, weight = "regular" }: { d: string; tone: Tone; weight?: Weight }) {
  return (
    <>
      <path d={d} className={TONE_CLASS[tone]} />
      <path d={d} className={WEIGHT_CLASS[weight]} />
    </>
  )
}

/** 只有墨線、沒有色塊的筆畫。 */
export function Ink({ d, weight = "regular" }: { d: string; weight?: Weight }) {
  return <path d={d} className={WEIGHT_CLASS[weight]} />
}

/** 手臂或腿：沿路徑畫出有輪廓的圓頭粗管，關節處自然轉折。 */
export function Limb({ d, tone, width, className }: { d: string; tone: Tone; width: number; className: string }) {
  return (
    <g className={className}>
      <path d={d} className="char-limb char-limb-ink" strokeWidth={width + LIMB_OUTLINE} />
      <path d={d} className={LIMB_FILL_CLASS[tone]} strokeWidth={width} />
    </g>
  )
}

/** 手：一個略扁的圓。 */
export function Hand({ x, y, className }: { x: number; y: number; className: string }) {
  return (
    <g className={className}>
      <ellipse cx={x} cy={y} rx={2.9} ry={2.6} className="char-tone char-tone-paper" />
      <ellipse cx={x} cy={y} rx={2.9} ry={2.6} className={WEIGHT_CLASS.fine} />
    </g>
  )
}

export type Expression = "calm" | "focused"

/** 臉朝右的五官；原點為頭部中心。 */
const FACES: Record<Expression, ReactNode> = {
  calm: (
    <>
      <ellipse cx={4.6} cy={3.2} rx={2.1} ry={1.2} className="char-blush" />
      <Ink d="M2.4 -1.2 C 3.4 0.5, 5.6 0.5, 6.6 -1.2" weight="fine" />
      <Ink d="M6.2 5.4 C 7.3 6.3, 8.6 6.1, 9.3 5" weight="fine" />
    </>
  ),
  // 眉尾往鼻樑壓低成皺眉，嘴抿成一直線。
  focused: (
    <>
      <Ink d="M2.2 -4.2 L7 -2.6" weight="fine" />
      <circle cx={4.8} cy={-0.2} r={1.15} className="char-tone-ink" />
      <Ink d="M6.6 5.8 L9.4 5.2" weight="fine" />
    </>
  ),
}

/** 頭部：側臉、包頭與五官；原點為頭部中心，半徑約 10.5。 */
export function Head({ expression }: { expression: Expression }) {
  return (
    <g className="char-head">
      <Inked
        d="M0 -10.5 C 6.5 -10.7, 10.8 -6, 10.5 0.5 C 10.4 1.6, 12.4 2.6, 10.6 3.6 C 9.4 7.6, 5 10.3, -0.4 10 C -6.2 9.7, -10.4 5.2, -10.2 -0.6 C -10 -6.6, -5.8 -10.3, 0 -10.5 Z"
        tone="paper"
      />
      <Inked d="M-12.6 -11.2 C -12.8 -15.4, -6.8 -16.2, -5.6 -12.6 C -4.8 -9.6, -8.2 -7.4, -10.6 -8 Z" tone="ink" />
      <Inked
        d="M-9.9 1.4 C -11.8 -6.8, -7.2 -11.4, -0.6 -11.6 C 5 -11.8, 9.2 -9.4, 10.6 -4.6 C 5.4 -5.2, 1.2 -6.8, -1.6 -8.6 C -2.8 -4.4, -5.4 -0.8, -9.9 1.4 Z"
        tone="ink"
        weight="fine"
      />
      <Ink d="M-3.2 -0.6 C -5.8 -1.2, -6.2 3.9, -3.1 3.7" weight="fine" />
      <g className="char-face">{FACES[expression]}</g>
    </g>
  )
}

export type FrontExpression = "eager" | "joyful"

/** 正面的五官；原點為頭部中心。 */
const FRONT_FACES: Record<FrontExpression, ReactNode> = {
  // 雙眼彎成向上拱的月牙、嘴大大張開笑。眼睛比 eager 略低，避開左側斜瀏海。
  joyful: (
    <>
      <ellipse cx={-6.2} cy={3.6} rx={2} ry={1.2} className="char-blush" />
      <ellipse cx={6.2} cy={3.6} rx={2} ry={1.2} className="char-blush" />
      <Ink d="M-5.6 0.8 C -4.8 -1.6, -2.6 -1.6, -1.8 0.8 M1.8 0.8 C 2.6 -1.6, 4.8 -1.6, 5.6 0.8" weight="fine" />
      <path d="M-3.2 3.6 C -2.6 7.8, 2.6 7.8, 3.2 3.6 Z" className="char-tone-ink" />
    </>
  ),
  // 眉毛上揚、雙眼睜大看著你，嘴張成小圓。
  eager: (
    <>
      <ellipse cx={-6} cy={3.2} rx={1.9} ry={1.1} className="char-blush" />
      <ellipse cx={6} cy={3.2} rx={1.9} ry={1.1} className="char-blush" />
      <Ink d="M-5.8 -4.6 C -4.8 -5.8, -2.8 -5.8, -1.8 -4.8 M1.8 -4.8 C 2.8 -5.8, 4.8 -5.8, 5.8 -4.6" weight="fine" />
      <ellipse cx={-3.6} cy={-0.8} rx={1.15} ry={1.6} className="char-tone-ink" />
      <ellipse cx={3.6} cy={-0.8} rx={1.15} ry={1.6} className="char-tone-ink" />
      <path d="M-1.8 4.4 C -1.2 7, 1.2 7, 1.8 4.4 Z" className="char-tone-ink" />
    </>
  ),
}

/** 轉向正面的頭部：頭頂包頭、斜瀏海與正面五官；原點為頭部中心。 */
export function HeadFront({ expression }: { expression: FrontExpression }) {
  return (
    <g className="char-head">
      <Inked d="M-2.6 -12.4 C -3.2 -17, 4.4 -17.6, 4.6 -13 C 4.8 -10.6, 1.6 -9.6, -0.6 -10 Z" tone="ink" />
      <Inked
        d="M0 -10.6 C 6.2 -10.6, 10.6 -6, 10.4 0.2 C 10.2 6.2, 5.6 10.2, 0 10.2 C -5.6 10.2, -10.2 6.2, -10.4 0.2 C -10.6 -6, -6.2 -10.6, 0 -10.6 Z"
        tone="paper"
      />
      <Inked
        d="M-10.4 1.6 C -11.6 -7.4, -6 -11.8, 0 -11.8 C 6 -11.8, 11.6 -7.4, 10.4 1.6 C 9 -3.2, 5.4 -6, 1 -6.4 C -1 -3.8, -4.8 -1.6, -10.4 1.6 Z"
        tone="ink"
        weight="fine"
      />
      <g className="char-face">{FRONT_FACES[expression]}</g>
    </g>
  )
}

/** 張開的手掌：三指加拇指，掌心朝外；原點為掌心。 */
export function OpenHand() {
  return (
    <g className="char-open-hand">
      <Inked
        d="M-3.4 3.2 C -4.2 0.4, -4.4 -3.4, -3.6 -5.6 C -3.2 -6.6, -2.2 -6.4, -2 -5.4 L-1.6 -3.4 L-1.2 -6.8 C -1 -7.8, 0.2 -7.8, 0.3 -6.8 L0.6 -3.4 L1.6 -6.2 C 2 -7.2, 3.2 -6.8, 3 -5.8 L2.4 -2.6 L4.2 -4 C 5 -4.6, 5.8 -3.8, 5.2 -3 L3.2 0.4 C 3 2.6, 2.2 3.8, 0 4 C -1.6 4.2, -2.8 4, -3.4 3.2 Z"
        tone="paper"
        weight="fine"
      />
    </g>
  )
}

/** 陶杯：原點為杯身左上角，杯身約 9 × 10，把手朝右。 */
export function Mug() {
  return (
    <g className="char-mug">
      <Ink d="M8.6 2.4 C 12.6 2, 12.8 7.8, 8.4 7.6" />
      <Inked d="M0 0 L9 0 L8.4 9.6 C 6 10.8, 3 10.8, 0.6 9.6 Z" tone="paper" />
      <path d="M0.3 4 L8.75 4 L8.5 6.6 L0.5 6.6 Z" className="char-tone char-tone-main" />
    </g>
  )
}

/** 杯口熱氣：三縷彎曲細線；原點為杯口中央。 */
export function Steam() {
  return (
    <g className="char-steam">
      <Ink d="M-2.4 -2.5 C -4.4 -5.2, -0.6 -7.2, -2.6 -10.2" weight="fine" />
      <Ink d="M1 -3.4 C -0.8 -6.6, 3 -8.6, 1.2 -12.6" weight="fine" />
      <Ink d="M4.2 -2.4 C 2.8 -4.6, 5.8 -6, 4.6 -8.4" weight="fine" />
    </g>
  )
}

/** 地板線與椅子底下的影子；`shadowX` 為椅子支柱的位置。 */
export function Floor({ shadowX = 46 }: { shadowX?: number }) {
  return (
    <g className="char-floor">
      <ellipse cx={shadowX} cy={109.6} rx={20} ry={2.2} className="char-tone char-tone-soft" />
      <Ink d="M6 110.4 C 40 109.6, 96 111.2, 154 110" weight="fine" />
    </g>
  )
}

/** 釘在牆上的雜誌校樣：標題、兩欄文字與一張圖。 */
export function WallProof() {
  return (
    <g transform="rotate(-4 108 26)">
      <g className="char-paper">
        <Inked d="M96.6 13.4 L119.6 12.8 L120.2 38.8 L97.2 39.4 Z" tone="paper" weight="fine" />
        <Ink d="M100.2 18 L113.6 17.6" weight="bold" />
        <path d="M109.4 22.4 L116.8 22.2 L117 29.6 L109.6 29.8 Z" className="char-tone char-tone-main" />
        <Ink
          d="M100.2 23 L106.6 22.9 M100.2 26.2 L105.8 26.1 M100.2 29.4 L106.8 29.3 M100.2 32.6 L105 32.5"
          weight="fine"
        />
        <Ink d="M109.6 33 L116.6 32.8 M109.6 35.6 L114.4 35.5" weight="fine" />
        <circle cx={108.4} cy={14.2} r={1.4} className="char-tone-ink" />
      </g>
    </g>
  )
}

/** 書桌：桌面、側邊抽屜與桌腳。 */
export function Desk() {
  return (
    <g className="char-desk">
      <Inked d="M129.4 78.2 L150.4 78 L150.2 96.4 L129.6 96.6 Z" tone="soft" weight="fine" />
      <Ink d="M136.2 87 L143.8 86.9" />
      <Ink d="M91.2 78 L90.6 110 M147.8 96.4 L148.2 110" weight="bold" />
      <Inked
        d="M85.6 73.6 C 104 73, 130 74, 152.6 73.2 L152.8 78 C 130 78.6, 104 77.8, 85.8 78.4 Z"
        tone="paper"
        weight="bold"
      />
    </g>
  )
}

/** 打開的筆電，螢幕朝左面向座位。 */
export function Laptop() {
  return (
    <g className="char-laptop">
      <Inked d="M115.8 72.4 L123.6 49.6 L126.6 50.6 L119.2 72.8 Z" tone="soft" weight="fine" />
      <Inked d="M95.2 73.6 L121.6 73.6 L121 71.2 L95.8 71.4 Z" tone="soft" weight="fine" />
    </g>
  )
}

/** 桌燈：底座、折臂與朝左下的燈罩。 */
export function Lamp() {
  return (
    <g className="char-lamp">
      <Ink d="M145.6 72.4 L148.8 58.2 L141.8 50.6" weight="bold" />
      <Inked d="M140 73.4 C 140.4 70.4, 151 70.2, 151.4 73.4 Z" tone="ink" weight="fine" />
      <circle cx={148.8} cy={58.2} r={1.6} className="char-tone-ink" />
      <Inked d="M138.6 46.6 L145.2 50.6 L141 57.8 C 137.6 59, 133.4 56.6, 132.6 53.6 Z" tone="main" />
    </g>
  )
}

/** 後仰的辦公椅：椅背、坐墊、支柱與滾輪。 */
export function Chair() {
  return (
    <g className="char-chair">
      <Ink d="M46 85 L46 101.4 M46 101.4 L34.4 104.8 M46 101.4 L57.6 104.8" weight="bold" />
      <Inked d="M34.2 106.6 m-2.2 0 a2.2 2.2 0 1 0 4.4 0 a2.2 2.2 0 1 0 -4.4 0" tone="paper" weight="fine" />
      <Inked d="M57.8 106.6 m-2.2 0 a2.2 2.2 0 1 0 4.4 0 a2.2 2.2 0 1 0 -4.4 0" tone="paper" weight="fine" />
      <Inked d="M27.4 80.6 L19.4 49.6 C 18.8 45.8, 23.6 44.8, 25.2 48.2 L33.8 79.2 Z" tone="soft" />
      <Inked
        d="M25.8 80.4 C 38 79.4, 56 79.4, 66 80.8 C 67.6 83.4, 66.2 85.2, 64 85.2 L28 85.4 C 25.4 85.2, 24.8 82.2, 25.8 80.4 Z"
        tone="soft"
      />
    </g>
  )
}
