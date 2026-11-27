// Cmd + P 指令面板：搜尋框加上依分組列出的結果，鍵盤上下移動、Enter 執行、Esc 關閉。
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react"
import { buildCommands, searchCommands, type Command, type CommandSection } from "../commands/registry"
import { highlightSegments, type Ranked } from "../lib/fuzzy"
import { isImeComposing } from "../lib/keyboard"
import { useCue } from "../store/useCue"
import { cancelPreview } from "../themes/engine"
import { Search } from "./icons/Icons"

interface Entry {
  ranked: Ranked<Command>
  /** 在所有結果中的位置，方向鍵依這個順序移動。 */
  index: number
}

interface Group {
  group: string
  entries: Entry[]
}

/** 為每個結果編上跨分組的連續位置。 */
function indexSections(sections: CommandSection[]): Group[] {
  let next = 0
  return sections.map(({ group, items }) => ({
    group,
    entries: items.map((ranked) => ({ ranked, index: next++ })),
  }))
}

/** 在 `count` 個結果中往前或往後移一格，超出頭尾時繞回另一端。 */
function wrapIndex(current: number, step: number, count: number): number {
  return (current + step + count) % count
}

/** 點擊結果時不讓搜尋框失去焦點，點到停用項目後仍能繼續用鍵盤操作。 */
function keepInputFocus(e: MouseEvent) {
  e.preventDefault()
}

function rowClass(active: boolean, disabled: boolean): string {
  const background = active ? "bg-selected" : ""
  const tone = disabled ? "text-muted" : "text-primary"
  return `mx-1.5 cursor-default rounded-sm px-2.5 py-1.5 ${background} ${tone}`
}

const HIT_CLASS = "font-semibold underline decoration-accent decoration-2 underline-offset-[3px]"

/** 命中的字元以粗體與強調色底線標出；全部以純文字 `<span>` 渲染。 */
function Highlighted({ text, positions }: { text: string; positions: readonly number[] }) {
  const segments = highlightSegments(text, positions)
  return (
    <>
      {segments.map(({ text: segment, hit }, i) => (
        <span key={i} className={hit ? HIT_CLASS : undefined}>
          {segment}
        </span>
      ))}
    </>
  )
}

interface RowProps {
  entry: Entry
  optionId: string
  active: boolean
  onHover: (index: number) => void
  onExecute: (command: Command) => void
}

function CommandRow({ entry, optionId, active, onHover, onExecute }: RowProps) {
  const { item: command, match } = entry.ranked
  const disabled = command.disabledReason !== undefined
  // 停用時以原因取代補充說明，讓使用者知道為什麼按 Enter 沒有反應。
  const note = command.disabledReason ?? command.detail
  return (
    <div
      id={optionId}
      role="option"
      aria-selected={active}
      aria-disabled={disabled}
      onMouseMove={() => onHover(entry.index)}
      onMouseDown={keepInputFocus}
      onClick={() => onExecute(command)}
      className={rowClass(active, disabled)}
    >
      <span className="block truncate text-[13px] leading-5">
        <Highlighted text={command.title} positions={match.positions} />
      </span>
      {note && <span className="block truncate text-[11px] leading-4 text-muted">{note}</span>}
    </div>
  )
}

function KeyHint({ keys, action }: { keys: string[]; action: string }) {
  return (
    <span className="flex items-center gap-1">
      {keys.map((key) => (
        <kbd key={key} className="rounded-sm border border-border-subtle px-1 font-mono text-[10px] leading-4">
          {key}
        </kbd>
      ))}
      <span>{action}</span>
    </span>
  )
}

export function CommandPalette() {
  const state = useCue()
  const { closeCommandPalette, reportError } = state
  const [query, setQuery] = useState("")
  const [activeIndex, setActiveIndex] = useState(0)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // 只還原這個面板自己發起的預覽，不打斷偏好設定視窗正在進行的預覽。
  const previewingRef = useRef(false)
  const listId = useId()

  // 開啟期間工作階段、工作區或主題有變動時，結果跟著更新。
  const groups = useMemo(() => indexSections(searchCommands(buildCommands(state), query)), [state, query])
  const entries = groups.flatMap((g) => g.entries)
  const count = entries.length
  const active = count > 0 ? entries[Math.min(activeIndex, count - 1)] : null
  const activeCommand = active?.ranked.item ?? null
  const activeOptionId = active ? optionId(active.index) : undefined

  function optionId(index: number): string {
    return `${listId}-option-${index}`
  }

  function restorePreview() {
    if (!previewingRef.current) return
    previewingRef.current = false
    cancelPreview()
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    inputRef.current?.focus()
    return restorePreview
  }, [])

  // 選到有預覽的指令（主題）就即時預覽，移到其他指令時還原。
  const activeId = activeCommand?.id ?? null
  useEffect(() => {
    if (activeCommand?.preview) {
      previewingRef.current = true
      activeCommand.preview()
    } else {
      restorePreview()
    }
    // 只在選取的指令換了才動作：指令物件會隨 store 變動重建，選的還是同一個時不需要重新預覽。
  }, [activeId])

  useEffect(() => {
    if (activeOptionId) document.getElementById(activeOptionId)?.scrollIntoView({ block: "nearest" })
  }, [activeOptionId])

  function close() {
    dialogRef.current?.close()
  }

  function handleClose() {
    restorePreview()
    closeCommandPalette()
  }

  function execute(command: Command) {
    if (command.disabledReason) return
    // 先執行再關閉：主題在執行的當下就已套用，關閉時不會先閃回原本的主題。
    const task = command.run()
    previewingRef.current = false
    close()
    task.catch(reportError)
  }

  function move(step: number) {
    if (count === 0) return
    setActiveIndex(wrapIndex(Math.min(activeIndex, count - 1), step, count))
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (isImeComposing(e)) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      move(e.key === "ArrowDown" ? 1 : -1)
      return
    }
    if (e.key === "Enter") {
      e.preventDefault()
      if (activeCommand) execute(activeCommand)
      return
    }
    // 自己關閉而不靠 dialog 內建的 Esc：沒有使用者操作就開啟的 dialog（例如從選單快捷鍵開啟），
    // 瀏覽器可能只送出 cancel 卻不關閉。
    if (e.key === "Escape") {
      e.preventDefault()
      close()
    }
  }

  function handleQueryChange(e: ChangeEvent<HTMLInputElement>) {
    setQuery(e.target.value)
    setActiveIndex(0)
  }

  /** 點在面板外的遮罩上（事件目標是 dialog 本身）時關閉。 */
  function handleDialogClick(e: MouseEvent<HTMLDialogElement>) {
    if (e.target === e.currentTarget) close()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="指令面板"
      onClose={handleClose}
      onClick={handleDialogClick}
      className="mx-auto mb-auto mt-3 max-h-[min(460px,calc(100%-24px))] w-[calc(100%-24px)] max-w-120 flex-col overflow-hidden rounded-lg border border-border-strong bg-base p-0 text-primary shadow-panel transition-[translate,opacity] duration-150 backdrop:bg-base/70 open:flex starting:-translate-y-2 starting:opacity-0 motion-reduce:transition-none"
    >
      <div className="flex shrink-0 items-center gap-2.5 px-3.5 py-3 header-rule">
        <Search size={16} className="shrink-0 text-muted" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={count > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          aria-label="搜尋指令"
          value={query}
          placeholder="搜尋指令，輸入「主題」切換外觀"
          spellCheck={false}
          autoComplete="off"
          onChange={handleQueryChange}
          onKeyDown={handleKeyDown}
          className="min-w-0 flex-1 bg-transparent text-[15px] leading-6 outline-none placeholder:text-muted"
        />
      </div>

      <div id={listId} role="listbox" aria-label="指令" className="min-h-0 flex-1 overflow-y-auto py-1.5">
        {groups.map(({ group, entries: items }) => (
          <div key={group} role="group" aria-label={group} className="pb-1">
            <div role="presentation" className="px-4 pb-1 pt-2 text-[11px] leading-4 text-muted">
              {group}
            </div>
            {items.map((entry) => (
              <CommandRow
                key={entry.ranked.item.id}
                entry={entry}
                optionId={optionId(entry.index)}
                active={entry.index === active?.index}
                onHover={setActiveIndex}
                onExecute={execute}
              />
            ))}
          </div>
        ))}
      </div>
      {count === 0 && <p className="px-4 pb-5 pt-1 text-[13px] leading-5 text-muted">沒有符合「{query}」的指令。</p>}

      <footer className="flex shrink-0 flex-wrap gap-x-4 gap-y-1 border-t border-border-subtle px-3.5 py-2 text-[11px] leading-4 text-muted">
        <KeyHint keys={["↑", "↓"]} action="移動" />
        <KeyHint keys={["Enter"]} action="執行" />
        <KeyHint keys={["Esc"]} action="關閉" />
      </footer>
    </dialog>
  )
}
