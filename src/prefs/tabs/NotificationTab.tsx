import { setNotificationsEnabled, setSoundEnabled, type UiPrefs } from "../../ipc/api"
import { SettingsGroup, SwitchRow, type RunChange } from "../controls"

interface NotificationTabProps {
  uiPrefs: UiPrefs
  run: RunChange
  onUiPrefsChange: (prefs: UiPrefs) => void
}

/** 通知：工作階段完成或等待回應時的音效與 macOS 通知。 */
export function NotificationTab({ uiPrefs, run, onUiPrefsChange }: NotificationTabProps) {
  function handleSoundChange(enabled: boolean) {
    void run(() => setSoundEnabled(enabled).then(onUiPrefsChange))
  }

  function handleNotificationsChange(enabled: boolean) {
    void run(() => setNotificationsEnabled(enabled).then(onUiPrefsChange))
  }

  return (
    <SettingsGroup title="工作階段完成或等待回應時">
      <SwitchRow
        title="播放音效"
        description="也可以用側邊欄底部的喇叭按鈕切換。"
        checked={uiPrefs.soundEnabled}
        onChange={handleSoundChange}
      />
      <SwitchRow
        title="macOS 通知"
        description="同時在 macOS 通知中心送出提醒。"
        checked={uiPrefs.notificationsEnabled}
        onChange={handleNotificationsChange}
      />
    </SettingsGroup>
  )
}
