import { useEffect, useState } from "react"
import { Finder } from "../../components/icons/Icons"
import { getHookScriptPath, revealCueDir } from "../../ipc/api"
import { Code, SettingRow, SettingsGroup, type RunChange } from "../controls"

const BUTTON_CLASS =
  "flex shrink-0 items-center gap-1.5 rounded-sm border border-border-strong px-2.5 py-1 text-[12px] leading-4 text-primary hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus-ring"

/** 取不到路徑時維持顯示預設位置。 */
function ignoreHookPathError() {}

/** 進階：設定資料夾與 Hook 腳本的位置。 */
export function AdvancedTab({ run }: { run: RunChange }) {
  const [hookPath, setHookPath] = useState("~/.cue/bin/cue-notify")

  useEffect(() => {
    let cancelled = false
    getHookScriptPath()
      .then((path) => {
        if (!cancelled && path) setHookPath(path)
      })
      .catch(ignoreHookPathError)
    return () => {
      cancelled = true
    }
  }, [])

  function handleReveal() {
    void run(revealCueDir)
  }

  return (
    <SettingsGroup title="檔案位置">
      <SettingRow
        title="設定資料夾"
        description={
          <>
            <Code>~/.cue</Code>，存放設定檔與 Hook 腳本。
          </>
        }
      >
        <button type="button" onClick={handleReveal} className={BUTTON_CLASS}>
          <Finder size={14} />在 Finder 中顯示
        </button>
      </SettingRow>
      <SettingRow
        title="Hook 腳本"
        description={
          <>
            <Code>{hookPath}</Code>
            <span className="mt-1 block">claude 與 gemini 的 Hook 透過它把狀態傳給 Cue。</span>
          </>
        }
      />
    </SettingsGroup>
  )
}
