import { describe, expect, it } from "vitest"
import { fuzzyMatch, highlightSegments, matchFields, queryTerms, rankByQuery } from "../fuzzy"

function titles(items: readonly string[], query: string): string[] {
  return rankByQuery(items, query, (title) => ({ title })).map(({ item }) => item)
}

describe("fuzzyMatch", () => {
  it("查詢字元依序出現即命中，不分大小寫", () => {
    expect(fuzzyMatch("TBL", "toggle bottom layout")?.positions).toEqual([0, 7, 14])
    expect(fuzzyMatch("dark", "Tokyo Night")).toBeNull()
    expect(fuzzyMatch("ab", "ba")).toBeNull()
  })

  it("選擇分數最高的對齊方式，連續命中優先", () => {
    expect(fuzzyMatch("ab", "a-xxxab")?.positions).toEqual([5, 6])
  })

  it("中文逐字元比對", () => {
    expect(fuzzyMatch("暖雜", "暖紙雜誌")?.positions).toEqual([0, 2])
    expect(fuzzyMatch("並排", "並排終端")?.positions).toEqual([0, 1])
    expect(fuzzyMatch("終並", "並排終端")).toBeNull()
  })

  it("位置以 code point 計，不受代理對影響", () => {
    expect(fuzzyMatch("b", "😀b")?.positions).toEqual([1])
  })

  it("空查詢命中且分數為 0", () => {
    expect(fuzzyMatch("", "任何文字")).toEqual({ score: 0, positions: [] })
  })
})

describe("排序", () => {
  it("連續命中排在分散命中之前", () => {
    expect(titles(["n-o-r-d", "Nord"], "nord")).toEqual(["Nord", "n-o-r-d"])
  })

  it("字首命中排在中間命中之前", () => {
    expect(titles(["Catppuccin Mocha", "Mocha Latte"], "mo")).toEqual(["Mocha Latte", "Catppuccin Mocha"])
  })

  it("單字開頭命中排在單字中間命中之前", () => {
    expect(titles(["xxsplit", "xx split"], "sp")).toEqual(["xx split", "xxsplit"])
    expect(titles(["onedark", "oneDark"], "d")).toEqual(["oneDark", "onedark"])
  })

  it("中文的字首與連續命中同樣加分", () => {
    expect(titles(["收回螢幕 1", "送往螢幕 2", "螢幕設定"], "螢幕")).toEqual(["螢幕設定", "收回螢幕 1", "送往螢幕 2"])
  })

  it("同分維持原本順序；空查詢回傳全部", () => {
    const items = ["乙", "甲", "丙"]
    expect(titles(items, "")).toEqual(items)
    expect(titles(["a1", "a2"], "a")).toEqual(["a1", "a2"])
  })

  it("篩掉沒有命中的項目", () => {
    expect(titles(["新增工作區", "切換靜音"], "靜音")).toEqual(["切換靜音"])
  })
})

describe("matchFields", () => {
  it("每個查詢詞可分別由標題或關鍵字命中，只回傳標題的命中位置", () => {
    const match = matchFields("主題 暖紙", { title: "暖紙雜誌", keywords: ["主題", "paper"] })
    expect(match?.positions).toEqual([0, 1])
  })

  it("任一查詢詞都沒有命中就不算命中", () => {
    expect(matchFields("主題 夜", { title: "暖紙雜誌", keywords: ["主題"] })).toBeNull()
  })

  it("同樣命中時標題優先於關鍵字", () => {
    const fromTitle = matchFields("nord", { title: "Nord" })
    const fromKeyword = matchFields("nord", { title: "北極", keywords: ["Nord"] })
    expect(fromTitle!.score).toBeGreaterThan(fromKeyword!.score)
    expect(fromKeyword?.positions).toEqual([])
  })

  it("多餘的空白不影響結果", () => {
    expect(queryTerms("  主題   暖紙 ")).toEqual(["主題", "暖紙"])
    expect(matchFields("   ", { title: "任何" })).toEqual({ score: 0, positions: [] })
  })
})

describe("highlightSegments", () => {
  it("依命中位置切成連續段落", () => {
    expect(highlightSegments("暖紙雜誌", [0, 1, 3])).toEqual([
      { text: "暖紙", hit: true },
      { text: "雜", hit: false },
      { text: "誌", hit: true },
    ])
  })

  it("沒有命中時整段為一般文字；空字串沒有段落", () => {
    expect(highlightSegments("Nord", [])).toEqual([{ text: "Nord", hit: false }])
    expect(highlightSegments("", [])).toEqual([])
  })
})
