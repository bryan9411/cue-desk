import type { CSSProperties } from "react"
import { Chair, Desk, Floor, HeadFront, Inked, Lamp, Laptop, Limb, OpenHand, WallProof } from "../parts"

/** 椅子往後推開的距離，讓出站起來的空間。 */
const CHAIR_PUSH = -8

/** 四角星芒；原點為中心，半徑 4。 */
const SPARKLE =
  "M0 -4 C 0.5 -1.2, 1.2 -0.5, 4 0 C 1.2 0.5, 0.5 1.2, 0 4 C -0.5 1.2, -1.2 0.5, -4 0 C -1.2 -0.5, -0.5 -1.2, 0 -4 Z"

const SPARKLES = [
  { x: 33, y: 14, scale: 1.1 },
  { x: 128, y: 12, scale: 0.8 },
  { x: 104, y: 48, scale: 0.9 },
  { x: 24, y: 34, scale: 0.7 },
]

/** 紙花：小方片與彎曲的紙帶；原點為中心。 */
const CONFETTI_SHAPES = {
  chip: "M-2 -1.4 L2 -1.4 L2 1.4 L-2 1.4 Z",
  ribbon: "M-3 0.5 C -1.8 -2, 0 2.2, 1.5 -0.2 C 2 -1, 2.5 -0.8, 3 -0.2",
}

type ConfettiShape = keyof typeof CONFETTI_SHAPES

type ConfettiTone = "done" | "accent"

interface ConfettiPiece {
  x: number
  y: number
  shape: ConfettiShape
  tone: ConfettiTone
}

const CONFETTI: ConfettiPiece[] = [
  { x: 48, y: 34, shape: "chip", tone: "done" },
  { x: 84, y: 32, shape: "ribbon", tone: "accent" },
  { x: 58, y: 44, shape: "ribbon", tone: "done" },
  { x: 76, y: 46, shape: "chip", tone: "accent" },
  { x: 40, y: 46, shape: "ribbon", tone: "accent" },
  { x: 92, y: 40, shape: "chip", tone: "done" },
]

/** 方片是色塊、紙帶是色線，各自只上一種顏色。 */
function confettiClass(piece: ConfettiPiece): string {
  return `char-confetti char-confetti-${piece.shape} char-confetti-${piece.tone}`
}

/** 讓同一組裝飾依序錯開出場；`--char-order` 由樣式表換算成延遲。 */
function orderStyle(order: number): CSSProperties {
  return { "--char-order": order } as CSSProperties
}

/**
 * 大功告成：從椅子上站起來、轉向正面，雙手高舉成 V 字跳躍歡呼，
 * 彎月笑眼；身旁星芒閃爍，紙花往上飄。
 */
export function DonePose() {
  return (
    <>
      <Floor shadowX={46 + CHAIR_PUSH} />
      <WallProof />
      <Desk />
      <Laptop />
      <Lamp />
      <g transform={`translate(${CHAIR_PUSH} 0)`}>
        <Chair />
      </g>
      <ellipse cx={66} cy={109.6} rx={10} ry={1.8} className="char-tone char-tone-soft char-jump-shadow" />
      <g className="char-sparkles">
        {SPARKLES.map((s, i) => (
          <g key={i} transform={`translate(${s.x} ${s.y}) scale(${s.scale})`}>
            <path d={SPARKLE} className="char-sparkle" style={orderStyle(i)} />
          </g>
        ))}
      </g>
      <g className="char-body char-jump">
        <Limb className="char-leg-far" d="M62.6 73 L60.4 89 L59.4 104" tone="soft" width={7} />
        <Limb className="char-leg-near" d="M69.4 73 L71.6 89 L72.6 104" tone="soft" width={7} />
        <g className="char-shoe-far">
          <Inked
            d="M54 108.6 C 53.6 104.6, 58 102.6, 61.6 103.6 C 63 104.6, 63.2 107, 62.8 108.6 Z"
            tone="ink"
            weight="fine"
          />
        </g>
        <g className="char-shoe-near">
          <Inked
            d="M78 108.6 C 78.4 104.6, 74 102.6, 70.4 103.6 C 69 104.6, 68.8 107, 69.2 108.6 Z"
            tone="ink"
            weight="fine"
          />
        </g>
        <g className="char-cheer-far">
          <Limb className="char-arm-far" d="M58.6 50 L50.4 39.6 L46.4 27.4" tone="main" width={4.6} />
          <g transform="translate(45.6 23.4) rotate(-16) scale(-1 1)">
            <OpenHand />
          </g>
        </g>
        <g className="char-cheer-near">
          <Limb className="char-arm-near" d="M73.4 50 L81.6 39.6 L85.6 27.4" tone="main" width={4.8} />
          <g transform="translate(86.4 23.4) rotate(16)">
            <OpenHand />
          </g>
        </g>
        <g className="char-torso">
          <Inked d="M63.2 38.6 L63.4 47 L68.8 47 L68.8 38.6 Z" tone="paper" weight="fine" />
          <Inked
            d="M57.4 48.6 C 60.6 45.6, 71.4 45.6, 74.6 48.6 C 76.4 56, 76 66, 74.4 76.4 C 69 78.4, 63 78.4, 57.6 76.4 C 56 66, 55.6 56, 57.4 48.6 Z"
            tone="main"
          />
          <path d="M61.4 46.8 L66 51.6 L70.6 46.8" className="char-ink char-ink-fine" />
        </g>
        <g transform="translate(66 29) rotate(-5)">
          <HeadFront expression="joyful" />
        </g>
      </g>
      <g className="char-confetti-group">
        {CONFETTI.map((c, i) => (
          <g key={i} transform={`translate(${c.x} ${c.y})`}>
            <path d={CONFETTI_SHAPES[c.shape]} className={confettiClass(c)} style={orderStyle(i)} />
          </g>
        ))}
      </g>
    </>
  )
}
