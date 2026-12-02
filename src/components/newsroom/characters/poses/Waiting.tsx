import { Chair, Desk, Floor, Hand, HeadFront, Ink, Inked, Lamp, Laptop, Limb, Mug, OpenHand, WallProof } from "../parts"

/** 頭部左上方的對話氣泡，尾巴指向頭頂，裡面是以圖形畫的驚嘆號；原點為氣泡中心。 */
function AlertBubble() {
  return (
    <g className="char-bubble">
      <Inked
        d="M-6 -7 L6 -7 C 8 -7, 9 -6, 9 -4 L9 4 C 9 6, 8 7, 6 7 L5.4 7 L8.4 10.6 L1.4 7 L-6 7 C -8 7, -9 6, -9 4 L-9 -4 C -9 -6, -8 -7, -6 -7 Z"
        tone="paper"
        weight="fine"
      />
      <path d="M-1.2 -4.4 L1.2 -4.4 L0.6 1.8 L-0.6 1.8 Z" className="char-alert" />
      <circle cx={0} cy={4.2} r={1.2} className="char-alert" />
    </g>
  )
}

/**
 * 等你拍板：杯子放回桌上，離開椅背坐直，轉頭正面看著你，
 * 上臂往外、前臂朝上張開手掌，以手肘為軸左右揮手；身後擴散琥珀色波紋。
 */
export function WaitingPose() {
  return (
    <>
      <circle cx={38} cy={40} r={36} className="char-ripple" />
      <circle cx={38} cy={40} r={36} className="char-ripple char-ripple-late" />
      <Floor />
      <WallProof />
      <Desk />
      <Laptop />
      <g transform="translate(86.4 63.8)">
        <Mug />
      </g>
      <Lamp />
      <Chair />
      <g className="char-body">
        <Limb className="char-leg-far" d="M38 80 L64 80.6 L69.2 105.4" tone="soft" width={6.4} />
        <g className="char-shoe-far">
          <Inked
            d="M67.2 104.4 C 67.6 102.2, 75.8 102.6, 77.8 106.6 L78 109.6 L66.6 109.6 Z"
            tone="ink"
            weight="fine"
          />
        </g>
        <Limb className="char-leg-near" d="M40 80.6 L68 79.4 L73.6 105" tone="soft" width={7} />
        <g className="char-shoe-near">
          <Inked d="M71.6 104.2 C 72 102, 80.2 102.4, 82.2 106.4 L82.4 109.4 L71 109.4 Z" tone="ink" weight="fine" />
        </g>
        <Limb className="char-arm-far" d="M34 58 Q 38 76, 55 77" tone="main" width={4.6} />
        <Hand className="char-hand-far" x={56} y={77} />
        <g className="char-torso">
          <Inked d="M35.4 44.8 L35.4 53.2 L40.8 53.2 L40.6 44.8 Z" tone="paper" weight="fine" />
          <Inked
            d="M32.4 52.6 C 36.8 50, 42.8 50.2, 45.6 53.2 C 48.6 58, 50 66, 50.4 78.6 C 45 81.6, 38 82, 34 80.2 C 32.6 71, 32 61.6, 32.4 52.6 Z"
            tone="main"
          />
          <Ink d="M33.4 53.2 C 36.8 55.6, 41.2 55.6, 44.4 52.8" weight="fine" />
        </g>
        <g transform="translate(38 39) rotate(10)">
          <HeadFront expression="eager" />
        </g>
        <Limb className="char-arm-near" d="M42 57.4 L55.6 54.4" tone="main" width={4.8} />
        <g className="char-wave">
          <Limb className="char-forearm-near" d="M55.6 54.4 L58.4 42" tone="main" width={4.6} />
          <g transform="translate(58.8 37.6)">
            <OpenHand />
          </g>
        </g>
      </g>
      <g className="char-wave-marks">
        <Ink d="M66.6 31.6 C 68.6 34.2, 68.6 38.2, 66.6 40.8" weight="fine" />
        <Ink d="M70.4 29.8 C 73.2 33.4, 73.2 38.6, 70.4 42.2" weight="fine" />
      </g>
      <g transform="translate(20 13)">
        <AlertBubble />
      </g>
    </>
  )
}
