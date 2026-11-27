// 指令面板的模糊搜尋：查詢字元依序出現在目標中即命中（子序列比對），再依命中的位置排分。
// 一律逐字元（Unicode code point）比對，中文不需要斷詞；英文不分大小寫。

/** 每個命中字元的基本分。 */
const MATCH_SCORE = 1
/** 緊接在上一個命中字元之後。 */
const CONSECUTIVE_BONUS = 5
/** 命中目標的第一個字元。 */
const START_BONUS = 8
/** 命中單字開頭：分隔符號之後，或小寫字母後的大寫字母。 */
const WORD_START_BONUS = 4
/** 兩個命中字元之間每跳過一個字元扣的分；第一個命中字元之前跳過的不扣。 */
const GAP_PENALTY = 1
/** 查詢詞只在關鍵字命中時扣的分，同樣命中時標題優先。 */
const KEYWORD_PENALTY = 2

const SEPARATOR = /[\s\-_/\\.,:;|()[\]{}<>'"`·・，、：；（）［］「」『』【】《》〈〉]/u

export interface FuzzyMatch {
  score: number
  /** 命中字元在目標中的位置（以 code point 計），由小到大、不重複。 */
  positions: number[]
}

function isUpperLetter(char: string): boolean {
  return char !== char.toLowerCase() && char === char.toUpperCase()
}

function isLowerLetter(char: string): boolean {
  return char !== char.toUpperCase() && char === char.toLowerCase()
}

/** 命中目標第 `index` 個字元時，依它所在的位置額外加的分。 */
function positionBonus(chars: string[], index: number): number {
  if (index === 0) return START_BONUS
  const prev = chars[index - 1]
  if (SEPARATOR.test(prev)) return WORD_START_BONUS
  if (isLowerLetter(prev) && isUpperLetter(chars[index])) return WORD_START_BONUS
  return 0
}

function foldCase(chars: string[]): string[] {
  return chars.map((char) => char.toLowerCase())
}

/** 從最後一個命中字元沿著來源往回走，得到所有命中位置。 */
function tracePositions(from: number[][], last: number, length: number): number[] {
  const positions = new Array<number>(length)
  let j = last
  for (let i = length - 1; i >= 0; i--) {
    positions[i] = j
    j = from[i][j]
  }
  return positions
}

/**
 * 單一查詢詞對單一目標的比對；查詢字元沒有全部依序出現時為 `null`。
 * 以動態規劃找出分數最高的對齊方式，例如「ab」對「a-xxxab」會選後面連續的「ab」。
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const needle = foldCase(Array.from(query))
  if (needle.length === 0) return { score: 0, positions: [] }
  const original = Array.from(target)
  const haystack = foldCase(original)
  if (needle.length > haystack.length) return null

  // best[i][j]：查詢第 i 個字元命中目標第 j 個字元時的最高分；from[i][j]：上一個字元命中的位置。
  const best: number[][] = []
  const from: number[][] = []
  for (let i = 0; i < needle.length; i++) {
    best.push(new Array<number>(haystack.length).fill(-Infinity))
    from.push(new Array<number>(haystack.length).fill(-1))
    for (let j = i; j < haystack.length; j++) {
      if (haystack[j] !== needle[i]) continue
      const own = MATCH_SCORE + positionBonus(original, j)
      if (i === 0) {
        best[i][j] = own
        continue
      }
      for (let k = i - 1; k < j; k++) {
        const prev = best[i - 1][k]
        if (prev === -Infinity) continue
        const link = k === j - 1 ? CONSECUTIVE_BONUS : -GAP_PENALTY * (j - k - 1)
        const score = prev + link + own
        if (score > best[i][j]) {
          best[i][j] = score
          from[i][j] = k
        }
      }
    }
  }

  const lastRow = best[needle.length - 1]
  let last = -1
  let score = -Infinity
  for (let j = 0; j < lastRow.length; j++) {
    if (lastRow[j] <= score) continue
    score = lastRow[j]
    last = j
  }
  if (last === -1) return null
  return { score, positions: tracePositions(from, last, needle.length) }
}

/** 以空白分開的查詢詞；全是空白時為空陣列。 */
export function queryTerms(query: string): string[] {
  return query.split(/\s+/u).filter((term) => term !== "")
}

/** 要比對的欄位：命中標題的字元會回傳位置供高亮，關鍵字只用來找到項目。 */
export interface FuzzyFields {
  title: string
  keywords?: readonly string[]
}

function bestKeywordScore(term: string, keywords: readonly string[]): number | null {
  let best: number | null = null
  for (const keyword of keywords) {
    const match = fuzzyMatch(term, keyword)
    if (match && (best === null || match.score > best)) best = match.score
  }
  return best === null ? null : best - KEYWORD_PENALTY
}

/**
 * 每個查詢詞都要在標題或某個關鍵字中命中，分數為各詞最佳分數的總和；任一詞沒有命中時為 `null`。
 * 例如「主題 暖紙」可以由關鍵字命中「主題」、由標題命中「暖紙」。空查詢一律命中、分數 0。
 */
export function matchFields(query: string, { title, keywords = [] }: FuzzyFields): FuzzyMatch | null {
  let score = 0
  const positions = new Set<number>()
  for (const term of queryTerms(query)) {
    const inTitle = fuzzyMatch(term, title)
    const inKeywords = bestKeywordScore(term, keywords)
    if (inTitle && (inKeywords === null || inTitle.score >= inKeywords)) {
      score += inTitle.score
      for (const position of inTitle.positions) positions.add(position)
    } else if (inKeywords !== null) {
      score += inKeywords
    } else {
      return null
    }
  }
  return { score, positions: [...positions].sort((a, b) => a - b) }
}

export interface Ranked<T> {
  item: T
  match: FuzzyMatch
}

/** 篩出命中的項目並依分數由高到低排序；同分維持原本順序。空查詢回傳全部項目、順序不變。 */
export function rankByQuery<T>(items: readonly T[], query: string, fieldsOf: (item: T) => FuzzyFields): Ranked<T>[] {
  const ranked: (Ranked<T> & { order: number })[] = []
  items.forEach((item, order) => {
    const match = matchFields(query, fieldsOf(item))
    if (match) ranked.push({ item, match, order })
  })
  ranked.sort((a, b) => b.match.score - a.match.score || a.order - b.order)
  return ranked.map(({ item, match }) => ({ item, match }))
}

export interface HighlightSegment {
  text: string
  hit: boolean
}

/** 把文字依命中位置切成連續的段落，供以多個純文字 `<span>` 渲染高亮。 */
export function highlightSegments(text: string, positions: readonly number[]): HighlightSegment[] {
  const hits = new Set(positions)
  const segments: HighlightSegment[] = []
  Array.from(text).forEach((char, index) => {
    const hit = hits.has(index)
    const current = segments[segments.length - 1]
    if (current && current.hit === hit) current.text += char
    else segments.push({ text: char, hit })
  })
  return segments
}
