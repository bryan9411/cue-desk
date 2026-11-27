import { useAddWorkspace } from "../../hooks/useAddWorkspace"
import { CueMark, Plus } from "../icons/Icons"

/**
 * Overlay 標題列：左側留給紅黃綠燈，整列可拖曳視窗。
 * 拖曳只認帶 `data-tauri-drag-region` 的元素本身，所以標誌與字樣設為 `pointer-events-none`，讓點擊落到標題列上；
 * 按鈕則維持可點。內容列高度與系統標題列相同（28px），標誌才會和紅黃綠燈對齊。
 * 紋理畫在外層，內層的 `header-rule` 只在底部畫分隔，兩者的 background-image 不會互相覆蓋。
 */
export function TitleBar() {
  const { picking, addWorkspaceFromDialog } = useAddWorkspace()

  return (
    <div className="shrink-0 bg-sidebar [background-image:var(--texture)]">
      <header data-tauri-drag-region className="flex h-7 items-center gap-2 pr-2 pl-20 pb-1 box-content header-rule">
        <CueMark size={18} className="pointer-events-none shrink-0 text-accent" />
        <h1 className="pointer-events-none flex-1 truncate font-heading text-title leading-none [font-weight:var(--heading-weight)] [letter-spacing:var(--heading-tracking)] select-none">
          Cue
        </h1>
        <button
          type="button"
          onClick={addWorkspaceFromDialog}
          disabled={picking}
          aria-label="加入工作區"
          title="加入工作區"
          className="rounded-sm p-1 text-muted hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-focus-ring disabled:opacity-50"
        >
          <Plus size={18} />
        </button>
      </header>
    </div>
  )
}
