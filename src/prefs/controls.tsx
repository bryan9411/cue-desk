// 偏好設定分頁共用的版面與控制項：設定群組、設定列、開關、單選群組。
import { useId, type ComponentType, type ReactNode } from "react"
import type { IconProps } from "../components/icons/Icons"

/** 執行一個設定變更；失敗時由偏好設定視窗統一顯示錯誤，回傳的 Promise 不會 reject。 */
export type RunChange = (task: () => Promise<unknown>) => Promise<void>

const ROW_CLASS = "flex items-start justify-between gap-6 border-b border-border-subtle py-3"

/** 設定列右側的一般按鈕，例如「在 Finder 中顯示」。 */
export const BUTTON_CLASS =
  "flex shrink-0 items-center gap-1.5 rounded-sm border border-border-strong px-2.5 py-1 text-[12px] leading-4 text-primary hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus-ring disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent"

/** 一組相關設定，標題放在上方的細線之前。 */
export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className="mt-7">
      <h2 id={titleId} className="pb-1.5 text-[12px] leading-4 text-muted">
        {title}
      </h2>
      <div className="border-t border-border-subtle">{children}</div>
    </section>
  )
}

/** 行內的程式碼、路徑或選單位置。 */
export function Code({ children }: { children: ReactNode }) {
  return <code className="font-mono text-[11.5px] break-all text-primary select-text">{children}</code>
}

interface RowTextProps {
  id: string
  title: string
  description?: ReactNode
  /** 標題旁的低調標記，例如「即將推出」。 */
  badge?: string
}

function RowText({ id, title, description, badge }: RowTextProps) {
  return (
    <div className="min-w-0 flex-1">
      <p id={`${id}-title`} className="flex items-center gap-2 text-[13px] leading-5 text-primary">
        {title}
        {badge && (
          <span className="rounded-sm border border-border-subtle px-1.5 text-[11px] leading-4 text-muted">
            {badge}
          </span>
        )}
      </p>
      {description && (
        <div id={`${id}-desc`} className="mt-0.5 text-[12px] leading-[18px] text-muted">
          {description}
        </div>
      )}
    </div>
  )
}

interface SettingRowProps {
  title: string
  description?: ReactNode
  /** 放在右側的控制項，例如按鈕。 */
  children?: ReactNode
}

/** 左邊標題與說明、右邊控制項的一列設定。 */
export function SettingRow({ title, description, children }: SettingRowProps) {
  const id = useId()
  return (
    <div className={ROW_CLASS}>
      <RowText id={id} title={title} description={description} />
      {children}
    </div>
  )
}

const SWITCH_CLASS =
  "mt-0.5 flex h-[18px] w-8 shrink-0 items-center rounded-lg border p-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-default disabled:opacity-50"
const THUMB_CLASS = "size-3 rounded-sm motion-safe:transition-transform"

function switchClass(checked: boolean): string {
  const tone = checked ? "border-accent bg-accent" : "border-border-strong bg-selected"
  return `${SWITCH_CLASS} ${tone}`
}

function thumbClass(checked: boolean): string {
  const state = checked ? "translate-x-[14px] bg-base" : "bg-muted"
  return `${THUMB_CLASS} ${state}`
}

interface SwitchRowProps {
  title: string
  description?: ReactNode
  checked: boolean
  disabled?: boolean
  badge?: string
  onChange: (checked: boolean) => void
}

/** 一列開關設定；開關以 `role="switch"` 表達開或關，標題與說明作為它的名稱與描述。 */
export function SwitchRow({ title, description, checked, disabled = false, badge, onChange }: SwitchRowProps) {
  const id = useId()

  function handleClick() {
    onChange(!checked)
  }

  return (
    <div className={ROW_CLASS}>
      <RowText id={id} title={title} description={description} badge={badge} />
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-desc` : undefined}
        disabled={disabled}
        onClick={handleClick}
        className={switchClass(checked)}
      >
        <span className={thumbClass(checked)} />
      </button>
    </div>
  )
}

export interface RadioOption<T extends string> {
  value: T
  label: string
  description?: string
  Icon?: ComponentType<IconProps>
  disabled?: boolean
}

interface RadioGroupProps<T extends string> {
  title: string
  value: T
  options: readonly RadioOption<T>[]
  /** 整組暫時不能操作，例如切換中。 */
  disabled?: boolean
  /** 列在選項下方的補充說明。 */
  note?: ReactNode
  onChange: (value: T) => void
}

const OPTION_CLASS =
  "flex items-start gap-2.5 rounded-sm px-2 py-1.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus-ring"

function optionClass(checked: boolean, disabled: boolean): string {
  if (disabled) return `${OPTION_CLASS} cursor-default text-muted opacity-60`
  if (checked) return `${OPTION_CLASS} cursor-pointer bg-selected text-primary`
  return `${OPTION_CLASS} cursor-pointer text-primary hover:bg-surface`
}

function RadioMark({ checked }: { checked: boolean }) {
  return (
    <span className="mt-[3px] grid size-3.5 shrink-0 place-items-center rounded-lg border border-border-strong">
      {checked && <span className="size-1.5 rounded-sm bg-accent" />}
    </span>
  )
}

/** 一組單選設定：標題作為 legend，選項直向排列，可附說明與圖示。 */
export function RadioGroup<T extends string>({
  title,
  value,
  options,
  disabled = false,
  note,
  onChange,
}: RadioGroupProps<T>) {
  const name = useId()
  const noteId = `${name}-note`

  return (
    <fieldset aria-describedby={note ? noteId : undefined} className="border-b border-border-subtle py-3">
      <legend className="float-left mb-1.5 w-full text-[13px] leading-5 text-primary">{title}</legend>
      <div className="clear-both flex flex-col gap-0.5">
        {options.map((option) => {
          const checked = option.value === value
          const optionDisabled = disabled || (option.disabled ?? false)
          const { Icon } = option
          return (
            <label key={option.value} className={optionClass(checked, optionDisabled)}>
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                disabled={optionDisabled}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              <RadioMark checked={checked} />
              {Icon && <Icon size={18} className="shrink-0" />}
              <span className="min-w-0">
                <span className="block text-[13px] leading-5">{option.label}</span>
                {option.description && (
                  <span className="block text-[12px] leading-[18px] text-muted">{option.description}</span>
                )}
              </span>
            </label>
          )
        })}
      </div>
      {note && (
        <div id={noteId} className="mt-1.5 px-2 text-[12px] leading-[18px] text-muted">
          {note}
        </div>
      )}
    </fieldset>
  )
}
