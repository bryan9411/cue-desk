import React from "react"
import ReactDOM from "react-dom/client"
import { startThemeEngine } from "../themes/engine"
import { PrefsApp } from "./PrefsApp"
import "../styles/fonts.css"
import "../index.css"

function render() {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <PrefsApp />
    </React.StrictMode>,
  )
}

// 和主視窗一樣先套用主題再繪製；引擎訂閱 `theme-changed`，任一視窗提交主題，這裡都跟著換。
void startThemeEngine().finally(render)
