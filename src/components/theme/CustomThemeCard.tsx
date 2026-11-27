// 「我的主題」的卡片：主題卡片下方多一列重新命名與刪除。
// 卡片本身是按鈕，按鈕裡不能再放按鈕或輸入框，所以操作列放在卡片外、緊接在下方。
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react"
import { isImeComposing } from "../../lib/keyboard"
import type { ThemeDef } from "../../themes/types"
import { Pencil, Trash } from "../icons/Icons"

/** 與 Rust 端的名稱上限一致；超過時 Rust 仍會拒絕並說明。 */
const NAME_MAX_LENGTH = 40

const ACTION_BUTTON_CLASS =
  "rounded-sm p-1 text-muted hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"

const NAME_INPUT_CLASS =
  "h-[26px] w-full min-w-0 rounded-sm border border-border-strong bg-base px-1.5 text-[12px] leading-4 text-primary outline-none focus-visible:border-accent"

interface CustomThemeCardProps {
  theme: ThemeDef
  /** 主題卡片本身（預覽、套用）。 */
  children: ReactNode
  /** 名稱有變動時才呼叫；傳入的是使用者輸入的原文，空白與長度由 Rust 驗證。 */
  onRename: (name: string) => void
  onDelete: () => void
}

interface NameInputProps {
  name: string
  /** 編輯結束；`value` 為 `null` 表示取消，`byKey` 表示是按 Enter／Esc 結束（而不是焦點移走）。 */
  onDone: (value: string | null, byKey: boolean) => void
}

/** 重新命名的輸入框：Enter 或移開焦點時保存，Esc 取消。 */
function NameInput({ name, onDone }: NameInputProps) {
  // Enter／Esc 結束後輸入框卸載時可能還會收到 blur，只回報第一次。
  const done = useRef(false)

  function finish(value: string | null, byKey: boolean) {
    if (done.current) return
    done.current = true
    onDone(value, byKey)
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (isImeComposing(e)) return
    if (e.key === "Enter") {
      e.preventDefault()
      finish(e.currentTarget.value, true)
    } else if (e.key === "Escape") {
      // 只取消這次編輯，不讓外層把 Esc 當成還原主題預覽。
      e.preventDefault()
      e.stopPropagation()
      finish(null, true)
    }
  }

  function handleBlur(e: FocusEvent<HTMLInputElement>) {
    finish(e.currentTarget.value, false)
  }

  function handleFocus(e: FocusEvent<HTMLInputElement>) {
    e.currentTarget.select()
  }

  return (
    <input
      type="text"
      aria-label={`「${name}」的新名稱`}
      defaultValue={name}
      maxLength={NAME_MAX_LENGTH}
      autoFocus
      spellCheck={false}
      onFocus={handleFocus}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      className={NAME_INPUT_CLASS}
    />
  )
}

/** 名稱一律以純文字渲染（React 文字節點），不解讀任何標記。 */
export function CustomThemeCard({ theme, children, onRename, onDelete }: CustomThemeCardProps) {
  const [editing, setEditing] = useState(false)
  const renameButton = useRef<HTMLButtonElement>(null)
  // 以鍵盤結束編輯時，輸入框消失後焦點回到重新命名按鈕，不會掉到視窗最上層。
  const refocusRename = useRef(false)

  useEffect(() => {
    if (editing || !refocusRename.current) return
    refocusRename.current = false
    renameButton.current?.focus()
  }, [editing])

  function handleNameDone(value: string | null, byKey: boolean) {
    refocusRename.current = byKey
    setEditing(false)
    if (value !== null && value.trim() !== theme.name) onRename(value)
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {children}
      <div className="flex h-[26px] items-center justify-end gap-0.5">
        {editing && <NameInput name={theme.name} onDone={handleNameDone} />}
        {!editing && (
          <>
            <button
              ref={renameButton}
              type="button"
              aria-label={`重新命名「${theme.name}」`}
              title="重新命名"
              onClick={() => setEditing(true)}
              className={ACTION_BUTTON_CLASS}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              aria-label={`刪除「${theme.name}」`}
              title="刪除"
              onClick={onDelete}
              className={ACTION_BUTTON_CLASS}
            >
              <Trash size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
