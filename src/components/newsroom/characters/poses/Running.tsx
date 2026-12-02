import { Chair, Desk, Floor, Hand, Head, Ink, Inked, Lamp, Laptop, Limb, WallProof } from "../parts"

/** 椅子往書桌推近的距離，讓雙手搆得到鍵盤。 */
const CHAIR_PUSH = 28

/** 從筆電飛出的草稿紙；原點為紙張中心。 */
function DraftSheet({ className }: { className: string }) {
  return (
    <g className={className}>
      <Inked d="M-3.6 -4.6 L3.4 -4.8 L3.8 4.6 L-3.2 4.8 Z" tone="paper" weight="fine" />
      <Ink d="M-1.8 -2.2 L1.8 -2.3 M-1.7 0 L2 -0.1 M-1.6 2.2 L0.8 2.1" weight="fine" />
    </g>
  )
}

/** 趕稿：椅子推近書桌，身體前傾搖擺、皺眉盯著螢幕，雙手輪流敲鍵盤，桌燈亮著。 */
export function RunningPose() {
  return (
    <>
      <Floor shadowX={46 + CHAIR_PUSH} />
      <WallProof />
      <Desk />
      <path d="M133.4 54 L140.6 57.6 L131 73.2 L109 73.2 Z" className="char-lamp-glow" />
      <Laptop />
      <Lamp />
      <g transform={`translate(${CHAIR_PUSH} 0)`}>
        <Chair />
      </g>
      <g className="char-body">
        <Limb className="char-leg-far" d="M66 80 L89 80.4 L92 105.4" tone="soft" width={6.4} />
        <g className="char-shoe-far">
          <Inked
            d="M90 104.4 C 90.4 102.2, 98.6 102.6, 100.6 106.6 L100.8 109.6 L89.4 109.6 Z"
            tone="ink"
            weight="fine"
          />
        </g>
        <Limb className="char-leg-near" d="M68 80.6 L92.4 79.4 L96 105" tone="soft" width={7} />
        <g className="char-shoe-near">
          <Inked
            d="M94 104.2 C 94.4 102, 102.6 102.4, 104.6 106.4 L104.8 109.4 L93.4 109.4 Z"
            tone="ink"
            weight="fine"
          />
        </g>
        <g className="char-lean">
          <g className="char-type-far">
            <Limb className="char-arm-far" d="M74 57.4 L80.6 70 L100 69.4" tone="main" width={4.6} />
            <Hand className="char-hand-far" x={101.4} y={69.6} />
          </g>
          <g className="char-torso">
            <Inked d="M73.4 45.6 L73.4 53.4 L78.8 53.2 L79.4 45.6 Z" tone="paper" weight="fine" />
            <Inked
              d="M70 53.2 C 74.6 50.4, 80.6 50.8, 83.8 54 C 86.6 58.6, 86 68, 83 79.6 C 77.4 82.2, 69.4 82.2, 64.8 80.4 C 64.8 70.6, 66.6 60.6, 70 53.2 Z"
              tone="main"
            />
            <Ink d="M71 53.8 C 74.4 56.2, 78.8 56.2, 82 53.4" weight="fine" />
          </g>
          <g transform="translate(79 38) rotate(8)">
            <Head expression="focused" />
          </g>
          <g className="char-type-near">
            <Limb className="char-arm-near" d="M78 57.6 L85 70.6 L106.4 69.8" tone="main" width={4.8} />
            <Hand className="char-hand-near" x={107.6} y={69.8} />
          </g>
        </g>
      </g>
      <g className="char-speed">
        <Ink d="M99.4 64.4 L98.2 61.4" weight="fine" />
        <Ink d="M104.4 63.8 L104.4 60.4" weight="fine" />
        <Ink d="M109.4 64.4 L110.6 61.4" weight="fine" />
        <Ink d="M60.4 33.6 L66.4 34.6" weight="fine" />
        <Ink d="M59 38.6 L65.6 39" weight="fine" />
      </g>
      <g transform="translate(118 44)">
        <DraftSheet className="char-draft" />
      </g>
      <g transform="translate(112 50)">
        <DraftSheet className="char-draft char-draft-late" />
      </g>
      <path d="M8 115.6 L152 115.6" className="char-progress-track" />
      <path d="M8 115.6 L32 115.6" className="char-progress-flow" />
    </>
  )
}
