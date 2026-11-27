import { open } from "@tauri-apps/plugin-dialog"
import { addWorkspace } from "../ipc/api"
import { useCue } from "../store/useCue"
import { usePendingTask } from "./usePendingTask"

/** 開啟資料夾選擇對話框，選了資料夾就加入工作區；取消時不做任何事。 */
export async function pickAndAddWorkspace() {
  const path = await open({ directory: true, multiple: false, title: "選擇工作區資料夾" })
  if (typeof path === "string") await addWorkspace(path)
}

/** 以原生資料夾選擇對話框加入工作區；失敗時設為全域錯誤。對話框開啟期間 `picking` 為 true。 */
export function useAddWorkspace() {
  const reportError = useCue((s) => s.reportError)
  const { pending: picking, run } = usePendingTask()

  function addWorkspaceFromDialog() {
    run(pickAndAddWorkspace, reportError)
  }

  return { picking, addWorkspaceFromDialog }
}
