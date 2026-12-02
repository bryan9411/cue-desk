import { Chair, Desk, Floor, Hand, Head, Inked, Lamp, Laptop, Limb, Mug, Steam, WallProof } from "../parts"

/**
 * 小憩：靠在後仰的椅背上，雙眼瞇起，手捧陶杯，杯口冒著熱氣。
 * 上半身隨呼吸起伏，每隔幾秒舉杯到嘴邊啜一口；舉杯時熱氣先散掉，放下後再冒出來。
 */
export function IdlePose() {
  return (
    <>
      <Floor />
      <WallProof />
      <Desk />
      <Laptop />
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
        <g className="char-breathe">
          <Limb className="char-arm-far" d="M33 58 Q 37 76, 55 77" tone="main" width={4.6} />
          <Hand className="char-hand-far" x={56} y={77} />
          <g className="char-torso">
            <Inked d="M30.6 45 L31.2 53.4 L36.6 53.2 L36.2 45 Z" tone="paper" weight="fine" />
            <Inked
              d="M28.6 53 C 33 50.4, 39 50.4, 42 53.4 C 46 58, 48.6 66, 50.2 78.6 C 45 81.6, 38 82.2, 34 80.2 C 31 71, 29.2 62, 28.6 53 Z"
              tone="main"
            />
            <path d="M29.6 53.6 C 33 56, 37.4 56, 40.6 53.2" className="char-ink char-ink-fine" />
          </g>
          <g transform="translate(33 38) rotate(-6)">
            <g className="char-sip-head">
              <Head expression="calm" />
            </g>
          </g>
          <g className="char-steam-fade">
            <g transform="translate(51.5 47)">
              <Steam />
            </g>
          </g>
          <g className="char-sip">
            <g transform="translate(47 47.6)">
              <Mug />
            </g>
            <Limb className="char-arm-near" d="M37 57 Q 44 74, 47.4 55" tone="main" width={4.8} />
            <Hand className="char-hand-near" x={47.6} y={54.2} />
          </g>
        </g>
      </g>
    </>
  )
}
