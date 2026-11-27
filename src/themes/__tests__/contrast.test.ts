import { describe, expect, it } from "vitest"
import { STYLE_THEMES } from "../builtin"
import { CLASSIC_THEMES } from "../classic"
import { contrastRatio } from "../color"
import type { RequiredVarKey } from "../types"

const MIN_RATIO = 4.5

// 只檢查不透明色的文字組合；半透明的 --bg-surface 等需要合成才有意義，不列入。
const PAIRS: ReadonlyArray<readonly [RequiredVarKey, RequiredVarKey]> = [
  ["--text-primary", "--bg-base"],
  ["--text-muted", "--bg-base"],
  ["--on-accent", "--accent"],
]

const ALL_THEMES = [...STYLE_THEMES, ...CLASSIC_THEMES]

describe("主題對比度", () => {
  it.each(ALL_THEMES.map((t) => [t.id, t] as const))("%s 的文字對比至少 4.5:1", (_id, theme) => {
    for (const [fg, bg] of PAIRS) {
      const ratio = contrastRatio(theme.vars[fg], theme.vars[bg])
      expect(ratio, `${fg} 對 ${bg}：${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(MIN_RATIO)
    }
  })
})
