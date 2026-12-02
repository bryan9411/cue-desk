import { usePauseAnimationsWhileHidden } from "../../hooks/useDocumentVisibility"
import { selectWorkspaceGroups, useCue, type WorkspaceGroup } from "../../store/useCue"
import { Plus } from "../icons/Icons"
import { BranchBadge } from "../sidebar/BranchBadge"
import { DeskCard } from "./DeskCard"

/** 一個工作區的桌卡區塊：名稱與分支，下方為該工作區的每個工作階段。 */
function WorkspaceDesks({ group }: { group: WorkspaceGroup }) {
  const openCreateModal = useCue((s) => s.openCreateModal)
  const { workspace, sessions } = group

  function openCreate() {
    openCreateModal(workspace.id)
  }

  return (
    <section aria-label={workspace.name} className="flex flex-col gap-3">
      <header className="flex items-baseline gap-2 border-b border-border-subtle pb-1.5" title={workspace.path}>
        <h2 className="min-w-0 truncate leading-6 font-(family-name:--ws-name-font) text-(length:--ws-name-size) font-(--ws-name-weight)">
          {workspace.name}
        </h2>
        <BranchBadge branch={workspace.branch} detached={workspace.detached} />
      </header>
      {sessions.length === 0 ? (
        <div className="flex items-center gap-3 text-[12px] leading-4 text-muted">
          <p>在這個資料夾開啟終端機，就會出現在這裡。</p>
          <button
            type="button"
            onClick={openCreate}
            className="flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-primary hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <Plus size={12} />
            新增工作階段
          </button>
        </div>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-3">
          {sessions.map((node) => (
            <DeskCard key={node.id} node={node} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** 寬版右側的編輯室舞台：依工作區分組排出每個工作階段的桌卡；視窗隱藏時暫停角色動畫。 */
export function Stage() {
  usePauseAnimationsWhileHidden()
  const groups = useCue(selectWorkspaceGroups)
  const loaded = useCue((s) => s.backend !== null)
  const showEmptyState = loaded && groups.length === 0

  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-base-effective px-5 pt-4 pb-6 text-primary">
      {showEmptyState ? (
        <p className="pt-6 text-[13px] leading-5 text-muted">加入工作區後，其中的每個終端機會在這裡占一張桌子。</p>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <WorkspaceDesks key={group.workspace.id} group={group} />
          ))}
        </div>
      )}
    </div>
  )
}
