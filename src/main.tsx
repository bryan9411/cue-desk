import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App"
import { startThemeEngine } from "./themes/engine"
import "./styles/fonts.css"
import "./index.css"

function render() {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}

// 先套用使用者的主題再繪製，避免啟動時先閃一下預設主題。主題引擎在 App 整個生命週期都要運作，不取消訂閱。
void startThemeEngine().finally(render)
