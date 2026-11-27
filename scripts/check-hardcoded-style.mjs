#!/usr/bin/env node
// 檢查元件中的硬編碼顏色、字型與圓角：元件只能讀主題 CSS Variables，否則切換主題時會有殘留的固定樣式。
// 主題定義、字型宣告、index.css 的 :root 初始值與測試檔本來就要寫實際數值，不列入掃描。
import { readFileSync, readdirSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const SRC = join(ROOT, "src")
const EXTENSIONS = /\.(ts|tsx|css)$/

const CSS_NAMED_COLORS = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown " +
    "burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan " +
    "darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred " +
    "darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink " +
    "deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold " +
    "goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush " +
    "lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey " +
    "lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime " +
    "limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
    "mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin " +
    "navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise " +
    "palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue " +
    "saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow " +
    "springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
  ).split(" "),
)

const TAILWIND_PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe"
const TAILWIND_COLOR_PREFIX =
  "bg|text|border(?:-[xytrblse])?|fill|stroke|ring|ring-offset|outline|from|via|to|shadow|inset-shadow|inset-ring|drop-shadow|text-shadow|divide|placeholder|accent|caret|decoration"

// 掃全文（已去除註解）的規則
const TEXT_RULES = [
  {
    name: "hex 色碼",
    // 排除 JS 私有欄位（this.#add、#add = 1）、HTML 字元參照（&#123;）與網址片段（/#abc）
    pattern: /(?<![\w&.#/])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])(?!\s*[=(])/g,
  },
  {
    name: "色彩函式",
    pattern: /(?<![\w$.-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g,
  },
  {
    name: "具名顏色",
    // CSS 宣告與 JS style 物件：color: red、backgroundColor: "white"
    pattern:
      /(?<![\w-])(?:color|fill|stroke|background(?:-color)?|backgroundColor|border(?:-[a-z]+)?-color|border[A-Z][a-z]*Color|outline-color|outlineColor|stop-color|stopColor)\s*:\s*["'`]?([a-zA-Z]+)(?![\w-])/g,
    test: (match) => CSS_NAMED_COLORS.has(match[1].toLowerCase()),
  },
  {
    name: "具名顏色",
    // JSX／SVG 屬性：fill="red"、stroke='black'
    pattern: /(?<![\w-])(?:color|fill|stroke|stop-color|stopColor)\s*=\s*["']([a-zA-Z]+)["']/g,
    test: (match) => CSS_NAMED_COLORS.has(match[1].toLowerCase()),
  },
  {
    name: "font-family 字面值",
    pattern: /(?<![\w-])font-family\s*:\s*([^;}\n]+)/g,
    test: (match) => !isVariableOnly(match[1]),
  },
  {
    name: "font-family 字面值",
    pattern: /(?<![\w$])fontFamily\s*:\s*(["'`])(.*?)\1/g,
    test: (match) => !isVariableOnly(match[2]),
  },
  {
    name: "border-radius 數值",
    pattern: /(?<![\w-])border(?:-[a-z]+)*-radius\s*:\s*([^;}\n]+)/g,
    test: (match) => hasLiteralNumber(match[1]),
  },
  {
    name: "border-radius 數值",
    pattern: /(?<![\w$])border\w*Radius\s*:\s*([^,}\n]+)/g,
    test: (match) => hasLiteralNumber(match[1]),
  },
]

// 掃 Tailwind class 的規則（每個 token 已去除 hover: 等變體前綴與 ! 標記）
const CLASS_RULES = [
  {
    name: "Tailwind 預設色票類別",
    pattern: new RegExp(
      `^-?(?:${TAILWIND_COLOR_PREFIX})-(?:white|black|(?:${TAILWIND_PALETTE})-\\d{2,3})(?:/[\\w.\\[\\]%]+)?$`,
    ),
  },
  {
    name: "Tailwind 任意值顏色類別",
    pattern: new RegExp(`^-?(?:${TAILWIND_COLOR_PREFIX})-\\[(?:color:)?([a-zA-Z]+)\\]$`),
    test: (match) => CSS_NAMED_COLORS.has(match[1].toLowerCase()),
  },
  {
    name: "Tailwind 字型類別",
    // font-mono 已在 @theme 對應到主題變數，font-sans／font-serif 仍是 Tailwind 內建字型堆疊
    pattern: /^font-(?:sans|serif|\[(?!var\().*['"a-zA-Z].*\])$/,
  },
  {
    name: "非變數圓角類別",
    // 只有 rounded-sm、rounded-lg 在 @theme 對應到主題變數；任意值只允許 var(…) 或 (--…)
    pattern: /^rounded(?:-(?:[trblse]|tl|tr|bl|br|ss|se|es|ee))?(?:-(.+))?$/,
    test: (match) => !isVariableRadiusClass(match[1]),
  },
]

function isVariableOnly(value) {
  const rest = value
    .replace(/var\([^)]*\)/g, "")
    .replace(/!important/g, "")
    .trim()
  return rest === "" || /^(?:inherit|initial|unset|revert)$/.test(rest)
}

function hasLiteralNumber(value) {
  return /\d/.test(value.replace(/var\([^)]*\)/g, ""))
}

function isVariableRadiusClass(size) {
  if (size === "sm" || size === "lg") return true
  if (size === undefined) return false
  return /^\[var\(--[\w-]+\)\]$/.test(size) || /^\(--[\w-]+\)$/.test(size)
}

function isExcluded(relPath) {
  const posix = relPath.split(sep).join("/")
  return (
    posix.startsWith("src/themes/") ||
    posix === "src/styles/fonts.css" ||
    posix.includes("/__tests__/") ||
    /\.(test|spec)\.[tj]sx?$/.test(posix)
  )
}

function listSourceFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && EXTENSIONS.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !isExcluded(relative(ROOT, file)))
    .sort()
}

// 把一段範圍換成空白但保留換行，讓後續規則回報的行號不變
function blankOut(text, start, end) {
  return text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, " ") + text.slice(end)
}

function stripComments(text, isCss) {
  let result = text.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
  if (!isCss) {
    // 只去除前面是行首或空白的 //，避免吃掉字串裡的 https://
    result = result.replace(/(^|[ \t])\/\/[^\n]*/gm, (line, lead) => lead + line.slice(lead.length).replace(/./g, " "))
  }
  return result
}

// index.css 的 :root 區塊是 paper 主題的初始值，必須寫實際數值
function stripRootBlock(text) {
  const start = text.search(/^:root\s*\{/m)
  if (start === -1) return text
  const end = text.indexOf("\n}", start)
  return end === -1 ? text : blankOut(text, start, end + 2)
}

function lineOf(text, index) {
  let line = 1
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++
  return line
}

// hover:bg-white、md:!rounded-md → 取最後一個不在 [] 內的 : 之後，再去掉 ! 標記
function stripVariants(token) {
  let depth = 0
  let lastColon = -1
  for (let i = 0; i < token.length; i++) {
    const ch = token[i]
    if (ch === "[" || ch === "(") depth++
    else if (ch === "]" || ch === ")") depth--
    else if (ch === ":" && depth === 0) lastColon = i
  }
  return token
    .slice(lastColon + 1)
    .replace(/^!/, "")
    .replace(/!$/, "")
}

// Tailwind class 只會出現在字串（className、clsx 參數）與 CSS 的 @apply
function classCandidates(text, isCss) {
  const pattern = isCss ? /@apply\s+([^;]+)/g : /"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g
  const candidates = []
  for (const match of text.matchAll(pattern)) {
    const body = match[1] ?? match[2] ?? match[3] ?? ""
    const bodyStart = match.index + match[0].indexOf(body)
    for (const token of body.matchAll(/[^\s"'`{}]+/g)) {
      candidates.push({ utility: stripVariants(token[0]), token: token[0], index: bodyStart + token.index })
    }
  }
  return candidates
}

function checkFile(file) {
  const relPath = relative(ROOT, file).split(sep).join("/")
  const isCss = file.endsWith(".css")
  let text = stripComments(readFileSync(file, "utf8"), isCss)
  if (relPath === "src/index.css") text = stripRootBlock(text)

  const violations = []
  for (const rule of TEXT_RULES) {
    for (const match of text.matchAll(rule.pattern)) {
      if (rule.test && !rule.test(match)) continue
      violations.push({ line: lineOf(text, match.index), rule: rule.name, snippet: match[0].trim() })
    }
  }
  for (const candidate of classCandidates(text, isCss)) {
    for (const rule of CLASS_RULES) {
      const match = candidate.utility.match(rule.pattern)
      if (!match || (rule.test && !rule.test(match))) continue
      violations.push({ line: lineOf(text, candidate.index), rule: rule.name, snippet: candidate.token })
    }
  }
  return violations.sort((a, b) => a.line - b.line).map((v) => ({ ...v, file: relPath }))
}

const files = listSourceFiles(SRC)
const violations = files.flatMap(checkFile)

if (violations.length > 0) {
  for (const v of violations) console.error(`${v.file}:${v.line}  ${v.rule}  ${v.snippet}`)
  console.error(`\n共 ${violations.length} 處硬編碼樣式，請改用主題 CSS Variables。`)
  process.exit(1)
}

console.log(`樣式檢查通過（${files.length} 支檔案）`)
