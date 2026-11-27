import { OPEN_MODES } from "../../components/CreateSessionModal"
import { setAlwaysOnTop, setDefaultOpenMode, type OpenMode, type PrefsOverview, type UiPrefs } from "../../ipc/api"
import type { Capabilities } from "../../types"
import { RadioGroup, SettingsGroup, SwitchRow, type RadioOption, type RunChange } from "../controls"

/** 單選群組的值不能是 `null`，「記住上次選擇」以這個值代表「沒有指定預設」。 */
const REMEMBER_LAST = "rememberLast"
type OpenModeChoice = OpenMode | typeof REMEMBER_LAST

const OPEN_MODE_OPTIONS: readonly RadioOption<OpenModeChoice>[] = [
  { value: REMEMBER_LAST, label: "記住上次選擇", description: "沿用上次建立工作階段時選的方式。" },
  ...OPEN_MODES.map(({ mode, label, Icon }) => ({ value: mode, label, Icon })),
]

function toChoice(mode: OpenMode | null): OpenModeChoice {
  return mode ?? REMEMBER_LAST
}

function toOpenMode(choice: OpenModeChoice): OpenMode | null {
  return choice === REMEMBER_LAST ? null : choice
}

/** 目前的終端機不支援分頁或分割時，說明這些方式建立時會改開新視窗。 */
function openModeNote(caps: Capabilities): string | null {
  if (caps.newTab && caps.split) return null
  return "目前的終端機不支援部分開啟方式，選到時建立工作階段會改以新視窗開啟。"
}

interface GeneralTabProps {
  overview: PrefsOverview
  uiPrefs: UiPrefs
  run: RunChange
  onOverviewChange: (patch: Partial<PrefsOverview>) => void
  onUiPrefsChange: (prefs: UiPrefs) => void
}

/** 一般：新工作階段的預設開啟方式與主視窗置頂。 */
export function GeneralTab({ overview, uiPrefs, run, onOverviewChange, onUiPrefsChange }: GeneralTabProps) {
  function handleOpenModeChange(choice: OpenModeChoice) {
    void run(() => setDefaultOpenMode(toOpenMode(choice)).then((mode) => onOverviewChange({ defaultOpenMode: mode })))
  }

  function handleAlwaysOnTopChange(enabled: boolean) {
    void run(() => setAlwaysOnTop(enabled).then(onUiPrefsChange))
  }

  return (
    <>
      <SettingsGroup title="新工作階段">
        <RadioGroup
          title="預設開啟方式"
          value={toChoice(overview.defaultOpenMode)}
          options={OPEN_MODE_OPTIONS}
          note={openModeNote(overview.backend.capabilities)}
          onChange={handleOpenModeChange}
        />
      </SettingsGroup>
      <SettingsGroup title="視窗">
        <SwitchRow
          title="視窗置頂"
          description="主視窗維持在其他 App 的視窗上方。"
          checked={uiPrefs.alwaysOnTop}
          onChange={handleAlwaysOnTopChange}
        />
      </SettingsGroup>
    </>
  )
}
