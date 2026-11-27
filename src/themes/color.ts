/** 0–255 的 sRGB 通道與 0–1 的透明度。 */
export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

const HEX_PATTERN = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const RGB_FUNCTION_PATTERN = /^rgba?\((.*)\)$/i

function clampChannel(value: number) {
  return Math.min(255, Math.max(0, value))
}

function clampAlpha(value: number) {
  return Math.min(1, Math.max(0, value))
}

function parseHex(digits: string): Rgba {
  // #RGB／#RGBA 每一位數各重複一次即為完整的兩位數。
  const full = digits.length <= 4 ? [...digits].map((d) => d + d).join("") : digits
  const channel = (index: number) => parseInt(full.slice(index * 2, index * 2 + 2), 16)
  return { r: channel(0), g: channel(1), b: channel(2), a: full.length === 8 ? channel(3) / 255 : 1 }
}

function parseAlpha(token: string) {
  return token.endsWith("%") ? Number(token.slice(0, -1)) / 100 : Number(token)
}

/** 同時接受 `rgb(1, 2, 3)`、`rgba(1,2,3,.5)` 與 `rgb(1 2 3 / 50%)` 寫法。 */
function parseRgbFunction(body: string): Rgba | null {
  const tokens = body.trim().split(/\s*[,/]\s*|\s+/)
  if (tokens.length !== 3 && tokens.length !== 4) return null
  const [r, g, b] = tokens.slice(0, 3).map(Number)
  const a = tokens.length === 4 ? parseAlpha(tokens[3]) : 1
  if ([r, g, b, a].some(Number.isNaN)) return null
  return { r: clampChannel(r), g: clampChannel(g), b: clampChannel(b), a: clampAlpha(a) }
}

/** 解析 hex 或 `rgb()`／`rgba()` 色彩；其他格式（具名顏色、`var()`、漸層）回傳 `null`。 */
export function parseColor(value: string): Rgba | null {
  const text = value.trim()
  const hex = HEX_PATTERN.exec(text)
  if (hex) return parseHex(hex[1])
  const rgbFunction = RGB_FUNCTION_PATTERN.exec(text)
  if (rgbFunction) return parseRgbFunction(rgbFunction[1])
  return null
}

function requireColor(value: string): Rgba {
  const color = parseColor(value)
  if (!color) throw new Error(`無法解析的色彩：${value}`)
  return color
}

function toHexPair(value: number) {
  return Math.round(value).toString(16).padStart(2, "0").toUpperCase()
}

/** 輸出大寫 `#RRGGBB`；有透明度時輸出 `#RRGGBBAA`。 */
export function toHex(color: Rgba): string {
  const rgb = `#${toHexPair(color.r)}${toHexPair(color.g)}${toHexPair(color.b)}`
  return color.a < 1 ? rgb + toHexPair(color.a * 255) : rgb
}

/** 把任何可解析的色彩正規化成大寫 hex。 */
export function normalizeColor(value: string): string {
  return toHex(requireColor(value))
}

/** 在 sRGB 空間把 `from` 往 `to` 線性混合 `amount`（0 為 `from`，1 為 `to`）。 */
export function mix(from: string, to: string, amount: number): string {
  const a = requireColor(from)
  const b = requireColor(to)
  const t = clampAlpha(amount)
  const lerp = (x: number, y: number) => x + (y - x) * t
  return toHex({ r: lerp(a.r, b.r), g: lerp(a.g, b.g), b: lerp(a.b, b.b), a: lerp(a.a, b.a) })
}

function linearize(channel: number) {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** WCAG 2 相對亮度（0–1）。透明度不納入計算，半透明色要先自行合成到底色上。 */
export function relativeLuminance(value: string): number {
  const { r, g, b } = requireColor(value)
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)
}

/** WCAG 2 對比度，1 到 21。 */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** 相對亮度低於 0.5 視為深色背景。 */
export function isDarkColor(value: string): boolean {
  return relativeLuminance(value) < 0.5
}

/** 黑或白之中與 `background` 對比較高者。 */
export function pickBlackOrWhite(background: string): string {
  return contrastRatio("#000000", background) >= contrastRatio("#FFFFFF", background) ? "#000000" : "#FFFFFF"
}

const CONTRAST_STEP = 0.05

/**
 * 對比度不足時把 `foreground` 逐步往白（深色背景）或黑（淺色背景）混合，直到達到 `minRatio`。
 * 背景亮度接近中間值時，純白或純黑也可能達不到門檻，此時回傳純白或純黑。
 */
export function adjustForContrast(foreground: string, background: string, minRatio = 4.5): string {
  const start = normalizeColor(foreground)
  if (contrastRatio(start, background) >= minRatio) return start
  const target = isDarkColor(background) ? "#FFFFFF" : "#000000"
  for (let amount = CONTRAST_STEP; amount < 1; amount += CONTRAST_STEP) {
    const candidate = mix(start, target, amount)
    if (contrastRatio(candidate, background) >= minRatio) return candidate
  }
  return target
}
