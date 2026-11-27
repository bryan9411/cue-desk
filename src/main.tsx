import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App"
import { startThemeEngine } from "./themes/engine"
import { startFollowSystem } from "./themes/followSystem"
import { startCustomThemes } from "./themes/registry"
import "./styles/fonts.css"
import "./index.css"

function render() {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}

// 先套用使用者的主題（跟隨系統深淺色時為系統外觀對應的主題）再繪製，避免啟動時先閃一下別的主題。
// 我的主題要先載入，設定檔指向自訂主題時才找得到。這些訂閱在 App 整個生命週期都要運作，不取消。
void startCustomThemes()
  .then(() => startThemeEngine())
  .then(() => startFollowSystem())
  .finally(render)
