import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App"
import { startThemeEngine } from "./themes/engine"
import { startFollowSystem } from "./themes/followSystem"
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
// 主題引擎與跟隨系統在 App 整個生命週期都要運作，不取消訂閱。
void startThemeEngine()
  .then(() => startFollowSystem())
  .finally(render)
