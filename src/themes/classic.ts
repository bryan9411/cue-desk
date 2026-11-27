import { deriveTheme, type TerminalPalette } from "./derive"
import type { ThemeDef } from "./types"

/*
 * 經典配色只寫各專案官方的背景、前景與 16 色 ANSI，其餘變數全由推導規則產生。
 * ANSI 順序：黑、紅、綠、黃、藍、洋紅、青、白，接著是同順序的 8 個亮色。
 */

// https://github.com/catppuccin/alacritty/blob/main/catppuccin-mocha.toml
const catppuccinMocha: TerminalPalette = {
  id: "catppuccin-mocha",
  name: "Catppuccin Mocha",
  background: "#1e1e2e",
  foreground: "#cdd6f4",
  // prettier-ignore
  ansi: [
    "#45475a", "#f38ba8", "#a6e3a1", "#f9e2af", "#89b4fa", "#f5c2e7", "#94e2d5", "#a6adc8",
    "#585b70", "#f37799", "#89d88b", "#ebd391", "#74a8fc", "#f2aede", "#6bd7ca", "#bac2de",
  ],
}

// https://github.com/folke/tokyonight.nvim/blob/main/extras/alacritty/tokyonight_night.toml
const tokyoNight: TerminalPalette = {
  id: "tokyo-night",
  name: "Tokyo Night",
  background: "#1a1b26",
  foreground: "#c0caf5",
  // prettier-ignore
  ansi: [
    "#15161e", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#a9b1d6",
    "#414868", "#ff899d", "#9fe044", "#faba4a", "#8db0ff", "#c7a9ff", "#a4daff", "#c0caf5",
  ],
}

// https://github.com/dracula/alacritty/blob/master/dracula.toml
const dracula: TerminalPalette = {
  id: "dracula",
  name: "Dracula",
  background: "#282a36",
  foreground: "#f8f8f2",
  // prettier-ignore
  ansi: [
    "#21222c", "#ff5555", "#50fa7b", "#f1fa8c", "#bd93f9", "#ff79c6", "#8be9fd", "#f8f8f2",
    "#6272a4", "#ff6e6e", "#69ff94", "#ffffa5", "#d6acff", "#ff92df", "#a4ffff", "#ffffff",
  ],
}

// https://github.com/nordtheme/alacritty/blob/main/src/nord.yaml
const nord: TerminalPalette = {
  id: "nord",
  name: "Nord",
  background: "#2e3440",
  foreground: "#d8dee9",
  // prettier-ignore
  ansi: [
    "#3b4252", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#88c0d0", "#e5e9f0",
    "#4c566a", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#8fbcbb", "#eceff4",
  ],
}

// https://github.com/morhetz/gruvbox/blob/master/colors/gruvbox.vim
// 一般色為 neutral_*、亮色為 bright_*，黑／白取 dark0、light4、gray_245、light1。
const gruvboxDark: TerminalPalette = {
  id: "gruvbox-dark",
  name: "Gruvbox Dark",
  background: "#282828",
  foreground: "#ebdbb2",
  // prettier-ignore
  ansi: [
    "#282828", "#cc241d", "#98971a", "#d79921", "#458588", "#b16286", "#689d6a", "#a89984",
    "#928374", "#fb4934", "#b8bb26", "#fabd2f", "#83a598", "#d3869b", "#8ec07c", "#ebdbb2",
  ],
}

// https://github.com/atom/atom/blob/master/packages/one-dark-syntax/styles/colors.less
// 官方只定義 HSL 色相，以下為換算後的 hex；亮色沿用一般色，亮黑為 mono-3。
const oneDark: TerminalPalette = {
  id: "one-dark",
  name: "One Dark",
  background: "#282c34",
  foreground: "#abb2bf",
  // prettier-ignore
  ansi: [
    "#282c34", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#abb2bf",
    "#5c6370", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#ffffff",
  ],
}

// https://github.com/rose-pine/alacritty/blob/main/dist/rose-pine.toml
const rosePine: TerminalPalette = {
  id: "rose-pine",
  name: "Rosé Pine",
  background: "#191724",
  foreground: "#e0def4",
  // prettier-ignore
  ansi: [
    "#26233a", "#eb6f92", "#31748f", "#f6c177", "#9ccfd8", "#c4a7e7", "#ebbcba", "#e0def4",
    "#6e6a86", "#eb6f92", "#31748f", "#f6c177", "#9ccfd8", "#c4a7e7", "#ebbcba", "#e0def4",
  ],
}

// https://github.com/catppuccin/alacritty/blob/main/catppuccin-latte.toml
const catppuccinLatte: TerminalPalette = {
  id: "catppuccin-latte",
  name: "Catppuccin Latte",
  background: "#eff1f5",
  foreground: "#4c4f69",
  // prettier-ignore
  ansi: [
    "#5c5f77", "#d20f39", "#40a02b", "#df8e1d", "#1e66f5", "#ea76cb", "#179299", "#acb0be",
    "#6c6f85", "#de293e", "#49af3d", "#eea02d", "#456eff", "#fe85d8", "#2d9fa8", "#bcc0cc",
  ],
}

export const CLASSIC_PALETTES: readonly TerminalPalette[] = [
  catppuccinMocha,
  tokyoNight,
  dracula,
  nord,
  gruvboxDark,
  oneDark,
  rosePine,
  catppuccinLatte,
]

/** 顯示順序即主題選單中的順序。 */
export const CLASSIC_THEMES: readonly ThemeDef[] = CLASSIC_PALETTES.map((palette) => deriveTheme(palette))
