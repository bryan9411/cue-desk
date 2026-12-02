import { Chair, Desk, Floor, Ink, Lamp, Mug, WallProof } from "../parts"

/** 沒人坐的椅子被推離書桌的距離。 */
const CHAIR_PUSH = -6

/** 闔上的筆電：底座上蓋著上蓋，上蓋用已關閉的狀態色。 */
function ClosedLaptop() {
  return (
    <g className="char-laptop">
      <path d="M95.8 71.2 L121 71 L120.6 68.6 L96.4 68.8 Z" className="char-tone char-lid" />
      <Ink d="M95.8 71.2 L121 71 L120.6 68.6 L96.4 68.8 Z" weight="fine" />
      <path d="M95.2 73.6 L121.6 73.6 L121 71.2 L95.8 71.4 Z" className="char-tone char-tone-soft" />
      <Ink d="M95.2 73.6 L121.6 73.6 L121 71.2 L95.8 71.4 Z" weight="fine" />
    </g>
  )
}

/** 已關閉：座位空著，椅子推開，筆電闔上，桌燈熄滅，杯子留在桌上；整張圖淡掉且不動。 */
export function ExitedPose() {
  return (
    <g className="char-vacant">
      <Floor shadowX={46 + CHAIR_PUSH} />
      <WallProof />
      <Desk />
      <ClosedLaptop />
      <g transform="translate(86.4 63.8)">
        <Mug />
      </g>
      <Lamp />
      <g transform={`translate(${CHAIR_PUSH} 0)`}>
        <Chair />
      </g>
    </g>
  )
}
