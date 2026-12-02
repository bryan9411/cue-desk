//! `~/.cue/config.json` 設定檔：資料模型、讀取與原子寫入。
//!
//! - 所有欄位都有預設值；未知欄位（頂層與工作區）原樣保留，避免新舊版本互相覆蓋時遺失資料。
//! - 寫入一律「寫暫存檔 → `sync_all` → `rename`」，並經 [`ConfigWriter`] 以 debounce 合併。
//! - 讀取失敗（JSON 壞掉）時把原檔備份為 `config.json.bak-<毫秒時間戳>`，以預設值啟動。

use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{Map, Value};

use crate::error::CueError;
use crate::model::SessionKind;
use crate::terminal::OpenMode;

/// 目前的設定檔格式版本。
pub const CONFIG_VERSION: u32 = 1;
/// 寫檔合併的預設等待時間。
pub const DEFAULT_DEBOUNCE: Duration = Duration::from_millis(300);

/// `preferences` 中記錄上次建立工作階段所用開啟方式的鍵。
const PREF_LAST_OPEN_MODE: &str = "lastOpenMode";
/// `preferences` 中使用者指定的預設開啟方式的鍵。
const PREF_DEFAULT_OPEN_MODE: &str = "defaultOpenMode";

/// `preferences` 中主題偏好的鍵。
const PREF_THEME: &str = "theme";
const PREF_FOLLOW_SYSTEM: &str = "followSystem";
const PREF_LIGHT_THEME: &str = "lightTheme";
const PREF_DARK_THEME: &str = "darkTheme";
const PREF_FIRST_RUN_CARD_SHOWN: &str = "firstRunCardShown";
const PREF_OPACITY: &str = "opacity";

/// 背景不透明度的範圍。設下限是因為再透明下去，文字會和桌面內容混在一起難以閱讀。
pub const OPACITY_MIN: f64 = 0.7;
pub const OPACITY_MAX: f64 = 1.0;

/// `preferences` 中主視窗置頂、音效與 macOS 通知開關的鍵。
const PREF_ALWAYS_ON_TOP: &str = "alwaysOnTop";
const PREF_SOUND_ENABLED: &str = "soundEnabled";
const PREF_NOTIFICATIONS_ENABLED: &str = "notificationsEnabled";

/// 主題 id 的最大字元數。
pub const THEME_ID_MAX_CHARS: usize = 64;

/// 節點標籤的最大字元數（以 Unicode 字元計）。
pub const LABEL_MAX_CHARS: usize = 64;

const CONFIG_DIR_NAME: &str = ".cue";
const CONFIG_FILE_NAME: &str = "config.json";
/// Hook 腳本相對於 `~/.cue` 的位置。
const HOOK_SCRIPT_PATH: &str = "bin/cue-notify";

/// 主題偏好。`followSystem` 開啟時依系統明暗改用 `lightTheme`／`darkTheme`，否則用 `theme`。
///
/// Rust 端不認得主題清單，只保證 id 格式安全；前端找不到對應主題時自行回到預設主題。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePrefs {
    pub theme: String,
    pub follow_system: bool,
    pub light_theme: String,
    pub dark_theme: String,
    /// 首次啟動的主題介紹卡是否已顯示過。
    pub first_run_card_shown: bool,
    /// 外殼背景的不透明度，介於 [`OPACITY_MIN`] 與 [`OPACITY_MAX`]。實色主題一律不透明，但不改寫這個值。
    pub opacity: f64,
}

impl Default for ThemePrefs {
    fn default() -> Self {
        Self {
            theme: "paper".into(),
            follow_system: false,
            light_theme: "paper".into(),
            dark_theme: "roast".into(),
            first_run_card_shown: false,
            opacity: OPACITY_MAX,
        }
    }
}

/// 主視窗與通知的開關：視窗置頂、通知音效與 macOS 通知。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiPrefs {
    pub always_on_top: bool,
    pub sound_enabled: bool,
    pub notifications_enabled: bool,
}

impl Default for UiPrefs {
    fn default() -> Self {
        Self { always_on_top: false, sound_enabled: true, notifications_enabled: true }
    }
}

/// 主題偏好的部分更新：省略的欄位維持原值。拼錯的欄位名稱直接拒絕，不會默默忽略。
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ThemePrefsPatch {
    pub theme: Option<String>,
    pub follow_system: Option<bool>,
    pub light_theme: Option<String>,
    pub dark_theme: Option<String>,
    pub first_run_card_shown: Option<bool>,
}

/// 設定檔根結構。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CueConfig {
    pub version: u32,
    pub workspaces: Vec<Workspace>,
    /// 以 `SessionKey` 字串為鍵的節點資訊（標籤與最後已知狀態）。
    pub nodes: HashMap<String, NodeMeta>,
    /// 未歸類區的忽略清單（`SessionKey` 字串）。
    pub ignored: Vec<String>,
    pub terminal_backend: TerminalBackendPref,
    /// 偏好設定，以原始 JSON 物件保存。
    pub preferences: Map<String, Value>,
    /// 視窗位置與大小，以原始 JSON 物件保存。
    pub window: Map<String, Value>,
    /// 目前版本不認得的頂層欄位，原樣保留。
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Default for CueConfig {
    fn default() -> Self {
        Self {
            version: CONFIG_VERSION,
            workspaces: Vec::new(),
            nodes: HashMap::new(),
            ignored: Vec::new(),
            terminal_backend: TerminalBackendPref::default(),
            preferences: Map::new(),
            window: Map::new(),
            extra: Map::new(),
        }
    }
}

impl CueConfig {
    /// 補齊讀入後缺漏的衍生欄位（例如工作區名稱）。
    fn normalize(&mut self) {
        for ws in &mut self.workspaces {
            if ws.name.trim().is_empty() {
                ws.name = default_workspace_name(&ws.path);
            }
        }
    }

    /// 產生一個不與既有工作區重複的 id。
    pub fn new_workspace_id(&self) -> String {
        let mut n = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        loop {
            let id = format!("ws-{n:x}");
            if !self.workspaces.iter().any(|w| w.id == id) {
                return id;
            }
            n = n.wrapping_add(1);
        }
    }

    /// 記住這次建立工作階段所用的開啟方式。回傳是否有變動（沒變動就不必寫檔）。
    pub fn set_last_open_mode(&mut self, mode: OpenMode) -> bool {
        let value = serde_json::to_value(mode).unwrap_or(Value::Null);
        self.set_preference(PREF_LAST_OPEN_MODE, value)
    }

    /// 寫入一個偏好值。回傳是否有變動（相同值不必寫檔）。
    fn set_preference(&mut self, key: &str, value: Value) -> bool {
        if self.preferences.get(key) == Some(&value) {
            return false;
        }
        self.preferences.insert(key.into(), value);
        true
    }

    /// 目前的主題偏好。手動編輯成缺漏、型別不符或格式不合法的欄位個別回到預設值。
    pub fn theme_prefs(&self) -> ThemePrefs {
        let defaults = ThemePrefs::default();
        let theme_id = |key: &str, fallback: String| {
            self.preferences
                .get(key)
                .and_then(Value::as_str)
                .filter(|id| is_valid_theme_id(id))
                .map_or(fallback, str::to_owned)
        };
        let flag = |key: &str, fallback: bool| self.preferences.get(key).and_then(Value::as_bool).unwrap_or(fallback);
        ThemePrefs {
            theme: theme_id(PREF_THEME, defaults.theme),
            follow_system: flag(PREF_FOLLOW_SYSTEM, defaults.follow_system),
            light_theme: theme_id(PREF_LIGHT_THEME, defaults.light_theme),
            dark_theme: theme_id(PREF_DARK_THEME, defaults.dark_theme),
            first_run_card_shown: flag(PREF_FIRST_RUN_CARD_SHOWN, defaults.first_run_card_shown),
            opacity: self.preferences.get(PREF_OPACITY).and_then(Value::as_f64).map_or(defaults.opacity, clamp_opacity),
        }
    }

    /// 套用主題偏好的部分更新，回傳是否有變動。
    /// 任何一個 id 不合法就整筆拒絕，不會只寫入一半。
    pub fn update_theme_prefs(&mut self, patch: ThemePrefsPatch) -> Result<bool, CueError> {
        let ids = [&patch.theme, &patch.light_theme, &patch.dark_theme];
        if ids.into_iter().flatten().any(|id| !is_valid_theme_id(id)) {
            return Err(CueError::InvalidTheme);
        }
        let updates = [
            (PREF_THEME, patch.theme.map(Value::from)),
            (PREF_FOLLOW_SYSTEM, patch.follow_system.map(Value::from)),
            (PREF_LIGHT_THEME, patch.light_theme.map(Value::from)),
            (PREF_DARK_THEME, patch.dark_theme.map(Value::from)),
            (PREF_FIRST_RUN_CARD_SHOWN, patch.first_run_card_shown.map(Value::from)),
        ];
        let mut changed = false;
        for (key, value) in updates {
            if let Some(value) = value {
                changed |= self.set_preference(key, value);
            }
        }
        Ok(changed)
    }

    /// 主題被刪除時，把指向它的目前主題與跟隨系統的淺色／深色主題改回預設值，回傳是否有變動。
    pub fn forget_theme(&mut self, id: &str) -> bool {
        let defaults = ThemePrefs::default();
        let slots = [
            (PREF_THEME, defaults.theme),
            (PREF_LIGHT_THEME, defaults.light_theme),
            (PREF_DARK_THEME, defaults.dark_theme),
        ];
        let mut changed = false;
        for (key, fallback) in slots {
            if self.preferences.get(key).and_then(Value::as_str) == Some(id) {
                changed |= self.set_preference(key, Value::from(fallback));
            }
        }
        changed
    }

    /// 設定背景不透明度，超出範圍時夾回。回傳是否有變動（沒變動就不必寫檔）。
    pub fn set_opacity(&mut self, value: f64) -> bool {
        self.set_preference(PREF_OPACITY, Value::from(clamp_opacity(value)))
    }

    /// 目前的置頂、音效與通知開關。手動編輯成非布林值的欄位個別回到預設值。
    pub fn ui_prefs(&self) -> UiPrefs {
        let defaults = UiPrefs::default();
        let flag = |key: &str, fallback: bool| self.preferences.get(key).and_then(Value::as_bool).unwrap_or(fallback);
        UiPrefs {
            always_on_top: flag(PREF_ALWAYS_ON_TOP, defaults.always_on_top),
            sound_enabled: flag(PREF_SOUND_ENABLED, defaults.sound_enabled),
            notifications_enabled: flag(PREF_NOTIFICATIONS_ENABLED, defaults.notifications_enabled),
        }
    }

    /// 設定主視窗是否置頂。回傳是否有變動（沒變動就不必寫檔）。
    pub fn set_always_on_top(&mut self, enabled: bool) -> bool {
        self.set_preference(PREF_ALWAYS_ON_TOP, Value::from(enabled))
    }

    /// 設定是否播放通知音效。回傳是否有變動（沒變動就不必寫檔）。
    pub fn set_sound_enabled(&mut self, enabled: bool) -> bool {
        self.set_preference(PREF_SOUND_ENABLED, Value::from(enabled))
    }

    /// 設定是否送出 macOS 通知。回傳是否有變動（沒變動就不必寫檔）。
    pub fn set_notifications_enabled(&mut self, enabled: bool) -> bool {
        self.set_preference(PREF_NOTIFICATIONS_ENABLED, Value::from(enabled))
    }

    /// 使用者指定的預設開啟方式；沒有指定或手動編輯成不認得的值時為 `None`（記住上次選擇）。
    pub fn default_open_mode(&self) -> Option<OpenMode> {
        self.preferences.get(PREF_DEFAULT_OPEN_MODE).and_then(|v| serde_json::from_value(v.clone()).ok())
    }

    /// 設定預設開啟方式；`None` 移除設定，改回記住上次選擇。回傳是否有變動。
    pub fn set_default_open_mode(&mut self, mode: Option<OpenMode>) -> bool {
        match mode {
            Some(mode) => self.set_preference(PREF_DEFAULT_OPEN_MODE, serde_json::to_value(mode).unwrap_or(Value::Null)),
            None => self.preferences.remove(PREF_DEFAULT_OPEN_MODE).is_some(),
        }
    }

    /// 設定終端機後端偏好。回傳是否有變動（沒變動就不必寫檔）。
    pub fn set_terminal_backend(&mut self, pref: TerminalBackendPref) -> bool {
        if self.terminal_backend == pref {
            return false;
        }
        self.terminal_backend = pref;
        true
    }

    /// 建立工作階段 Modal 的預設開啟方式：有指定 `defaultOpenMode` 時用它，否則用上次的。
    /// 手動編輯成不認得的值時視為沒有設定。
    pub fn preferred_open_mode(&self) -> Option<OpenMode> {
        let read = |key: &str| {
            self.preferences.get(key).and_then(|v| serde_json::from_value::<OpenMode>(v.clone()).ok())
        };
        self.default_open_mode().or_else(|| read(PREF_LAST_OPEN_MODE))
    }

    /// 把使用者標籤綁到節點。空白標籤表示清除，節點回到預設名稱。
    pub fn set_node_label(&mut self, node_id: String, label: &str) {
        let label = label.trim();
        if label.is_empty() {
            if let Some(meta) = self.nodes.get_mut(&node_id) {
                meta.label = None;
            }
            return;
        }
        self.nodes.entry(node_id).or_default().label = Some(label.to_owned());
    }

    /// 忘掉節點的所有紀錄（標籤、最後狀態、忽略）。回傳是否有變動。
    pub fn forget_node(&mut self, node_id: &str) -> bool {
        let before = self.ignored.len();
        self.ignored.retain(|id| id != node_id);
        self.nodes.remove(node_id).is_some() | (self.ignored.len() != before)
    }

    /// 把未歸類的工作階段加入忽略清單。回傳是否有變動（已在清單中就不必寫檔）。
    pub fn ignore_node(&mut self, node_id: &str) -> bool {
        if self.ignored.iter().any(|id| id == node_id) {
            return false;
        }
        self.ignored.push(node_id.to_owned());
        true
    }

    /// 從清單移除工作區；只動設定，不碰磁碟上的任何檔案。回傳是否有找到。
    pub fn remove_workspace(&mut self, workspace_id: &str) -> bool {
        let before = self.workspaces.len();
        self.workspaces.retain(|w| w.id != workspace_id);
        self.workspaces.len() != before
    }
}

/// 把不透明度夾在允許範圍內；不是有限數值時視為完全不透明。
pub fn clamp_opacity(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(OPACITY_MIN, OPACITY_MAX)
    } else {
        OPACITY_MAX
    }
}

/// 主題 id 只允許 ASCII 英數字與 `-`、`_`，避免設定檔被手動改成奇怪的字串後一路傳到前端。
pub fn is_valid_theme_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= THEME_ID_MAX_CHARS
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// 驗證並整理使用者輸入的標籤：去掉前後空白，拒絕過長或含控制字元的標籤。
/// 回傳空字串表示清除標籤。標籤會送進終端機標題，控制字元可能被當成跳脫序列。
pub fn normalize_label(label: &str) -> Result<String, CueError> {
    let label = label.trim();
    if label.chars().any(char::is_control) {
        return Err(CueError::InvalidLabel("不得含有換行或控制字元".into()));
    }
    if label.chars().count() > LABEL_MAX_CHARS {
        return Err(CueError::InvalidLabel(format!("最多 {LABEL_MAX_CHARS} 個字元")));
    }
    Ok(label.to_owned())
}

/// 已加入的工作區。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub id: String,
    /// realpath 後的根目錄。
    pub path: PathBuf,
    /// 顯示名稱，預設為資料夾名稱。
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub collapsed: bool,
    /// 保留給未來的擴充欄位，讀寫時原樣保留。
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Workspace {
    pub fn new(id: String, path: PathBuf) -> Self {
        let name = default_workspace_name(&path);
        Self { id, path, name, collapsed: false, extra: Map::new() }
    }
}

/// 資料夾名稱；根目錄等沒有名稱的路徑以完整路徑代替。
fn default_workspace_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string())
}

/// 依節點身分記錄的資訊。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NodeMeta {
    pub label: Option<String>,
    pub last_tty: Option<String>,
    pub last_cwd: Option<PathBuf>,
    pub last_kind: Option<SessionKind>,
}

/// 使用的終端機後端。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum TerminalBackendPref {
    /// 依安裝與執行狀態自動選擇。
    #[default]
    Auto,
    Iterm2,
    Terminal,
}

impl TerminalBackendPref {
    pub fn as_str(self) -> &'static str {
        match self {
            TerminalBackendPref::Auto => "auto",
            TerminalBackendPref::Iterm2 => "iterm2",
            TerminalBackendPref::Terminal => "terminal",
        }
    }
}

impl Serialize for TerminalBackendPref {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

/// 不認得的值一律視為 `auto`：使用者手動編輯打錯字時，不應讓整份設定被當成壞檔。
impl<'de> Deserialize<'de> for TerminalBackendPref {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let v = Value::deserialize(deserializer)?;
        Ok(match v.as_str() {
            Some("iterm2") => TerminalBackendPref::Iterm2,
            Some("terminal") => TerminalBackendPref::Terminal,
            _ => TerminalBackendPref::Auto,
        })
    }
}

/// `~/.cue`；取不到 `HOME` 時回傳 `None`。
pub fn cue_dir() -> Option<PathBuf> {
    let home = std::env::var_os("HOME").filter(|h| !h.is_empty())?;
    Some(PathBuf::from(home).join(CONFIG_DIR_NAME))
}

/// `~/.cue/config.json`；取不到 `HOME` 時回傳 `None`。
pub fn default_config_path() -> Option<PathBuf> {
    Some(cue_dir()?.join(CONFIG_FILE_NAME))
}

/// Hook 腳本 `~/.cue/bin/cue-notify`；取不到 `HOME` 時回傳 `None`。
pub fn hook_script_path() -> Option<PathBuf> {
    Some(cue_dir()?.join(HOOK_SCRIPT_PATH))
}

/// 讀取設定檔。檔案不存在時回傳預設值；內容無法解析時先備份原檔再回傳預設值。
pub fn load(path: &Path) -> CueConfig {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return CueConfig::default(),
        Err(e) => {
            eprintln!("[cue] 無法讀取設定檔 {}：{e}", path.display());
            return CueConfig::default();
        }
    };
    match serde_json::from_str::<CueConfig>(&text) {
        Ok(mut config) => {
            config.normalize();
            config
        }
        Err(e) => {
            eprintln!("[cue] 設定檔格式錯誤，改用預設值：{e}");
            match backup_broken(path) {
                Ok(bak) => eprintln!("[cue] 原設定檔已備份為 {}", bak.display()),
                Err(e) => eprintln!("[cue] 無法備份設定檔：{e}"),
            }
            CueConfig::default()
        }
    }
}

/// 把壞掉的設定檔改名為 `config.json.bak-<毫秒時間戳>`。
fn backup_broken(path: &Path) -> io::Result<PathBuf> {
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".bak-{millis}"));
    let bak = path.with_file_name(name);
    fs::rename(path, &bak)?;
    Ok(bak)
}

/// 原子寫入設定檔，見 [`write_atomic`]。
pub fn save_atomic(path: &Path, config: &CueConfig) -> io::Result<()> {
    let mut json = serde_json::to_vec_pretty(config).map_err(io::Error::other)?;
    json.push(b'\n');
    write_atomic(path, &json)
}

/// 原子寫入：同目錄寫 `<檔名>.tmp` → `sync_all` → `rename`。目錄權限設為 `0700`、檔案 `0600`。
pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    write_atomic_with_mode(path, bytes, 0o600)
}

/// 同 [`write_atomic`]，檔案權限改為 `mode`。權限在 rename 前就設好，
/// 讀取端不會看到寫到一半或權限還沒改好的檔案。
pub fn write_atomic_with_mode(path: &Path, bytes: &[u8], mode: u32) -> io::Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "檔案路徑沒有上層目錄"))?;
    fs::create_dir_all(dir)?;
    fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;

    let mut tmp_name = path.file_name().unwrap_or_default().to_os_string();
    tmp_name.push(".tmp");
    let tmp = path.with_file_name(tmp_name);

    let result = (|| {
        let mut file = OpenOptions::new().write(true).create(true).truncate(true).mode(mode).open(&tmp)?;
        // `mode()` 只在新建時生效且受 umask 影響；殘留的暫存檔或嚴格的 umask 都要明確設定。
        file.set_permissions(fs::Permissions::from_mode(mode))?;
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

enum WriterMsg {
    Save(Box<CueConfig>),
    Flush(mpsc::SyncSender<()>),
}

/// 背景寫檔器：同一段時間內的多次 [`save`](ConfigWriter::save) 只寫入最後一版。
///
/// 第一次變動後最多等待 `debounce` 就寫檔（不會因持續變動而一直延後）。
/// 寫入失敗只記錄錯誤，不影響 App。被 drop 時會先寫完尚未寫入的內容再結束執行緒。
pub struct ConfigWriter {
    tx: mpsc::Sender<WriterMsg>,
}

impl ConfigWriter {
    pub fn spawn(path: PathBuf, debounce: Duration) -> Self {
        let (tx, rx) = mpsc::channel();
        thread::Builder::new()
            .name("cue-config-writer".into())
            .spawn(move || writer_loop(rx, &path, debounce))
            .expect("無法啟動設定檔寫入執行緒");
        Self { tx }
    }

    /// 排入一次寫檔。
    pub fn save(&self, config: CueConfig) {
        let _ = self.tx.send(WriterMsg::Save(Box::new(config)));
    }

    /// 立即寫入尚未寫入的內容並等待完成（例如 App 結束前）。
    pub fn flush(&self) {
        let (ack_tx, ack_rx) = mpsc::sync_channel(1);
        if self.tx.send(WriterMsg::Flush(ack_tx)).is_ok() {
            let _ = ack_rx.recv();
        }
    }
}

fn writer_loop(rx: mpsc::Receiver<WriterMsg>, path: &Path, debounce: Duration) {
    let mut pending: Option<(Box<CueConfig>, Instant)> = None;
    let write = |config: &CueConfig| {
        if let Err(e) = save_atomic(path, config) {
            eprintln!("[cue] 寫入設定檔失敗：{e}");
        }
    };
    loop {
        let msg = match &pending {
            None => match rx.recv() {
                Ok(m) => m,
                Err(_) => return,
            },
            Some((_, deadline)) => {
                match rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                    Ok(m) => m,
                    Err(RecvTimeoutError::Timeout) => {
                        if let Some((c, _)) = pending.take() {
                            write(&c);
                        }
                        continue;
                    }
                    Err(RecvTimeoutError::Disconnected) => {
                        if let Some((c, _)) = pending.take() {
                            write(&c);
                        }
                        return;
                    }
                }
            }
        };
        match msg {
            WriterMsg::Save(c) => {
                let deadline = pending.take().map(|(_, d)| d).unwrap_or_else(|| Instant::now() + debounce);
                pending = Some((c, deadline));
            }
            WriterMsg::Flush(ack) => {
                if let Some((c, _)) = pending.take() {
                    write(&c);
                }
                let _ = ack.send(());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn forget_ignore_and_remove_workspace_report_changes() {
        let mut c = sample_config();
        c.ignored.clear();
        assert!(c.ignore_node("iterm2:ABC-123"));
        assert!(!c.ignore_node("iterm2:ABC-123"), "重複忽略不算變動");
        assert_eq!(c.ignored, ["iterm2:ABC-123"]);

        assert!(c.forget_node("iterm2:ABC-123"));
        assert!(!c.nodes.contains_key("iterm2:ABC-123"));
        assert!(c.ignored.is_empty());
        assert!(!c.forget_node("iterm2:ABC-123"));

        assert!(!c.remove_workspace("ws-missing"));
        assert!(c.remove_workspace("ws-1"));
        assert!(c.workspaces.is_empty());
    }

    fn sample_config() -> CueConfig {
        let mut c = CueConfig::default();
        c.workspaces.push(Workspace::new("ws-1".into(), PathBuf::from("/Users/u/code/cue")));
        c.nodes.insert(
            "iterm2:ABC-123".into(),
            NodeMeta {
                label: Some("後端".into()),
                last_tty: Some("ttys003".into()),
                last_cwd: Some(PathBuf::from("/Users/u/code/cue")),
                last_kind: Some(SessionKind::Claude),
            },
        );
        c.ignored.push("terminal:42:ttys001".into());
        c.terminal_backend = TerminalBackendPref::Terminal;
        c.preferences.insert("fontSize".into(), json!(13));
        c
    }

    fn entries(dir: &Path) -> Vec<String> {
        let mut v: Vec<String> =
            fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        v.sort();
        v
    }

    #[test]
    fn round_trip_serialization() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        let config = sample_config();
        save_atomic(&path, &config).unwrap();
        assert_eq!(load(&path), config);

        let v: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(v["version"], json!(1));
        assert_eq!(v["terminalBackend"], json!("terminal"));
        assert_eq!(v["nodes"]["iterm2:ABC-123"]["lastTty"], json!("ttys003"));
        assert_eq!(v["nodes"]["iterm2:ABC-123"]["lastKind"], json!({ "type": "claude" }));
        assert_eq!(v["workspaces"][0]["name"], json!("cue"));
    }

    #[test]
    fn missing_file_and_fields_use_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        assert_eq!(load(&path), CueConfig::default());

        fs::write(&path, r#"{ "workspaces": [{ "id": "a", "path": "/tmp/proj" }] }"#).unwrap();
        let c = load(&path);
        assert_eq!(c.version, CONFIG_VERSION);
        assert_eq!(c.terminal_backend, TerminalBackendPref::Auto);
        assert_eq!(c.workspaces[0].name, "proj");
        assert!(!c.workspaces[0].collapsed);
    }

    #[test]
    fn unknown_fields_are_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        fs::write(
            &path,
            r#"{
                "workspaces": [{ "id": "a", "path": "/p", "name": "P", "color": "teal", "pinned": true }],
                "window": { "x": 10 },
                "futureTopLevel": [1, 2]
            }"#,
        )
        .unwrap();
        let c = load(&path);
        assert_eq!(c.workspaces[0].extra.get("color"), Some(&json!("teal")));
        save_atomic(&path, &c).unwrap();

        let v: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(v["workspaces"][0]["color"], json!("teal"));
        assert_eq!(v["workspaces"][0]["pinned"], json!(true));
        assert_eq!(v["window"], json!({ "x": 10 }));
        assert_eq!(v["futureTopLevel"], json!([1, 2]));
    }

    #[test]
    fn unknown_backend_falls_back_to_auto() {
        let c: CueConfig = serde_json::from_str(r#"{ "terminalBackend": "warp" }"#).unwrap();
        assert_eq!(c.terminal_backend, TerminalBackendPref::Auto);
        let c: CueConfig = serde_json::from_str(r#"{ "terminalBackend": "iterm2" }"#).unwrap();
        assert_eq!(c.terminal_backend, TerminalBackendPref::Iterm2);
    }

    #[test]
    fn broken_file_is_backed_up() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        fs::write(&path, "{ not json").unwrap();

        assert_eq!(load(&path), CueConfig::default());
        let names = entries(dir.path());
        assert_eq!(names.len(), 1, "{names:?}");
        assert!(names[0].starts_with("config.json.bak-"), "{names:?}");
        assert_eq!(fs::read_to_string(dir.path().join(&names[0])).unwrap(), "{ not json");
    }

    #[test]
    fn atomic_write_leaves_no_tmp_and_sets_permissions() {
        let dir = tempfile::tempdir().unwrap();
        let cue_dir = dir.path().join(".cue");
        let path = cue_dir.join("config.json");
        save_atomic(&path, &sample_config()).unwrap();
        save_atomic(&path, &CueConfig::default()).unwrap();

        assert_eq!(entries(&cue_dir), vec!["config.json".to_string()]);
        assert_eq!(fs::metadata(&cue_dir).unwrap().permissions().mode() & 0o777, 0o700);
        assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(load(&path), CueConfig::default());
    }

    #[test]
    fn writer_debounces_to_latest_and_flushes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        let writer = ConfigWriter::spawn(path.clone(), Duration::from_secs(60));

        for i in 0..5 {
            let mut c = CueConfig::default();
            c.ignored.push(format!("iterm2:N{i}"));
            writer.save(c);
        }
        assert!(!path.exists(), "debounce 期間不應寫檔");

        writer.flush();
        assert_eq!(load(&path).ignored, vec!["iterm2:N4".to_string()]);
        assert_eq!(entries(dir.path()), vec!["config.json".to_string()]);
    }

    #[test]
    fn writer_writes_after_debounce_and_on_drop() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");

        let writer = ConfigWriter::spawn(path.clone(), Duration::from_millis(20));
        writer.save(sample_config());
        let start = Instant::now();
        while !path.exists() && start.elapsed() < Duration::from_secs(5) {
            thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(load(&path), sample_config());

        let writer2 = ConfigWriter::spawn(path.clone(), Duration::from_secs(60));
        writer2.save(CueConfig::default());
        drop(writer);
        drop(writer2);
        let start = Instant::now();
        while load(&path) != CueConfig::default() && start.elapsed() < Duration::from_secs(5) {
            thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(load(&path), CueConfig::default());
    }

    #[test]
    fn ui_prefs_default_and_round_trip() {
        let mut c = CueConfig::default();
        assert_eq!(c.ui_prefs(), UiPrefs { always_on_top: false, sound_enabled: true, notifications_enabled: true });

        assert!(c.set_always_on_top(true));
        assert!(!c.set_always_on_top(true), "相同值不算變動");
        assert!(c.set_sound_enabled(false));
        assert!(c.set_notifications_enabled(false));
        assert!(!c.set_notifications_enabled(false), "相同值不算變動");
        assert_eq!(c.preferences["alwaysOnTop"], json!(true));
        assert_eq!(c.preferences["soundEnabled"], json!(false));
        assert_eq!(c.preferences["notificationsEnabled"], json!(false));
        assert_eq!(c.ui_prefs(), UiPrefs { always_on_top: true, sound_enabled: false, notifications_enabled: false });

        let json = serde_json::to_value(c.ui_prefs()).unwrap();
        assert_eq!(json, json!({ "alwaysOnTop": true, "soundEnabled": false, "notificationsEnabled": false }));
    }

    #[test]
    fn ui_prefs_ignore_non_boolean_values() {
        let mut c = CueConfig::default();
        c.preferences.insert("alwaysOnTop".into(), json!("yes"));
        c.preferences.insert("soundEnabled".into(), json!(0));
        c.preferences.insert("notificationsEnabled".into(), json!(null));
        assert_eq!(c.ui_prefs(), UiPrefs::default());
    }

    #[test]
    fn default_open_mode_can_be_set_and_cleared() {
        let mut c = CueConfig::default();
        assert_eq!(c.default_open_mode(), None);
        assert!(!c.set_default_open_mode(None), "沒有設定時清除不算變動");

        assert!(c.set_default_open_mode(Some(OpenMode::NewTab)));
        assert!(!c.set_default_open_mode(Some(OpenMode::NewTab)), "相同值不算變動");
        assert_eq!(c.preferences["defaultOpenMode"], json!("newTab"));
        assert_eq!(c.default_open_mode(), Some(OpenMode::NewTab));

        assert!(c.set_default_open_mode(None));
        assert!(!c.preferences.contains_key("defaultOpenMode"));
        assert_eq!(c.default_open_mode(), None);

        c.preferences.insert("defaultOpenMode".into(), json!("splitEverywhere"));
        assert_eq!(c.default_open_mode(), None, "不認得的值視為沒有設定");
    }

    #[test]
    fn terminal_backend_setter_reports_change() {
        let mut c = CueConfig::default();
        assert!(!c.set_terminal_backend(TerminalBackendPref::Auto));
        assert!(c.set_terminal_backend(TerminalBackendPref::Terminal));
        assert!(!c.set_terminal_backend(TerminalBackendPref::Terminal));
        assert_eq!(serde_json::to_value(&c).unwrap()["terminalBackend"], json!("terminal"));
    }

    #[test]
    fn open_mode_preference_prefers_default_over_last() {
        let mut c = CueConfig::default();
        assert_eq!(c.preferred_open_mode(), None);

        assert!(c.set_last_open_mode(OpenMode::NewTab));
        assert!(!c.set_last_open_mode(OpenMode::NewTab), "相同值不算變動");
        assert_eq!(c.preferences["lastOpenMode"], json!("newTab"));
        assert_eq!(c.preferred_open_mode(), Some(OpenMode::NewTab));

        c.preferences.insert("defaultOpenMode".into(), json!("aiLeftZshRight"));
        assert_eq!(c.preferred_open_mode(), Some(OpenMode::AiLeftZshRight));
        assert!(c.set_last_open_mode(OpenMode::NewWindow));
        assert_eq!(c.preferred_open_mode(), Some(OpenMode::AiLeftZshRight));

        // 不認得的值視為沒有設定
        c.preferences.insert("defaultOpenMode".into(), json!("splitEverywhere"));
        assert_eq!(c.preferred_open_mode(), Some(OpenMode::NewWindow));
        c.preferences.insert("lastOpenMode".into(), json!(3));
        assert_eq!(c.preferred_open_mode(), None);
    }

    #[test]
    fn node_label_is_trimmed_and_blank_is_skipped() {
        let mut c = CueConfig::default();
        c.set_node_label("iterm2:A".into(), "  後端  ");
        c.set_node_label("iterm2:B".into(), "   ");
        assert_eq!(c.nodes["iterm2:A"].label.as_deref(), Some("後端"));
        assert!(!c.nodes.contains_key("iterm2:B"));
    }

    #[test]
    fn blank_label_clears_but_keeps_last_known_state() {
        let mut c = sample_config();
        c.set_node_label("iterm2:ABC-123".into(), "");
        let meta = &c.nodes["iterm2:ABC-123"];
        assert_eq!(meta.label, None);
        assert_eq!(meta.last_tty.as_deref(), Some("ttys003"));
    }

    #[test]
    fn label_is_trimmed_and_validated() {
        assert_eq!(normalize_label("  Q3 財報精讀 "), Ok("Q3 財報精讀".into()));
        assert_eq!(normalize_label("   "), Ok(String::new()));
        assert_eq!(normalize_label(&"字".repeat(LABEL_MAX_CHARS)).map(|l| l.chars().count()), Ok(LABEL_MAX_CHARS));
        assert!(matches!(normalize_label(&"字".repeat(LABEL_MAX_CHARS + 1)), Err(CueError::InvalidLabel(_))));
        for bad in ["前\n端", "a\tb", "x\u{1b}]0;title\u{7}", "a\u{7f}b"] {
            assert!(matches!(normalize_label(bad), Err(CueError::InvalidLabel(_))), "{bad:?}");
        }
    }

    #[test]
    fn new_workspace_id_is_unique() {
        let mut c = CueConfig::default();
        for _ in 0..50 {
            let id = c.new_workspace_id();
            assert!(id.starts_with("ws-"));
            c.workspaces.push(Workspace::new(id, PathBuf::from("/p")));
        }
        let mut ids: Vec<_> = c.workspaces.iter().map(|w| w.id.clone()).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), 50);
    }

    #[test]
    fn theme_prefs_default_when_missing_or_malformed() {
        let mut c = CueConfig::default();
        assert_eq!(c.theme_prefs(), ThemePrefs::default());
        assert_eq!(c.theme_prefs().dark_theme, "roast");

        c.preferences.insert("theme".into(), json!("blueprint"));
        c.preferences.insert("followSystem".into(), json!("yes"));
        c.preferences.insert("lightTheme".into(), json!("../evil"));
        c.preferences.insert("darkTheme".into(), json!(42));
        c.preferences.insert("firstRunCardShown".into(), json!(true));
        let prefs = c.theme_prefs();
        assert_eq!(prefs.theme, "blueprint");
        assert!(!prefs.follow_system, "型別不符回到預設");
        assert_eq!(prefs.light_theme, "paper", "格式不合法回到預設");
        assert_eq!(prefs.dark_theme, "roast");
        assert!(prefs.first_run_card_shown);
    }

    #[test]
    fn forget_theme_resets_only_slots_pointing_to_it() {
        let mut c = CueConfig::default();
        assert!(!c.forget_theme("custom-1"), "沒有指向它的欄位時不變動");

        c.preferences.insert("theme".into(), json!("custom-1"));
        c.preferences.insert("lightTheme".into(), json!("custom-1"));
        c.preferences.insert("darkTheme".into(), json!("dracula"));
        assert!(c.forget_theme("custom-1"));
        let prefs = c.theme_prefs();
        assert_eq!(prefs.theme, "paper");
        assert_eq!(prefs.light_theme, "paper");
        assert_eq!(prefs.dark_theme, "dracula", "指向其他主題的欄位不動");
    }

    #[test]
    fn theme_prefs_partial_update() {
        let mut c = CueConfig::default();
        let patch = ThemePrefsPatch { theme: Some("catppuccin-mocha".into()), ..Default::default() };
        assert_eq!(c.update_theme_prefs(patch.clone()), Ok(true));
        assert_eq!(c.update_theme_prefs(patch), Ok(false), "相同值不算變動");
        assert_eq!(c.update_theme_prefs(ThemePrefsPatch::default()), Ok(false));

        let patch =
            ThemePrefsPatch { follow_system: Some(true), dark_theme: Some("tokyo-night".into()), ..Default::default() };
        assert_eq!(c.update_theme_prefs(patch), Ok(true));
        let prefs = c.theme_prefs();
        assert_eq!(prefs.theme, "catppuccin-mocha");
        assert!(prefs.follow_system);
        assert_eq!(prefs.light_theme, "paper");
        assert_eq!(prefs.dark_theme, "tokyo-night");
        assert_eq!(c.preferences["followSystem"], json!(true));
    }

    #[test]
    fn invalid_theme_id_rejects_whole_patch() {
        let mut c = CueConfig::default();
        let too_long = "a".repeat(THEME_ID_MAX_CHARS + 1);
        for bad in ["", "a b", "主題", "x\n", "a/b", too_long.as_str()] {
            let patch =
                ThemePrefsPatch { theme: Some("roast".into()), light_theme: Some(bad.into()), ..Default::default() };
            assert_eq!(c.update_theme_prefs(patch), Err(CueError::InvalidTheme), "{bad:?}");
        }
        assert!(c.preferences.is_empty(), "不合法時不寫入任何欄位");
        assert!(is_valid_theme_id(&"a".repeat(THEME_ID_MAX_CHARS)));
        assert!(is_valid_theme_id("one-dark_2"));
    }

    #[test]
    fn opacity_is_clamped_and_persisted() {
        let mut c = CueConfig::default();
        assert_eq!(c.theme_prefs().opacity, 1.0, "預設完全不透明");

        assert!(c.set_opacity(0.85));
        assert!(!c.set_opacity(0.85), "相同值不算變動");
        assert_eq!(c.theme_prefs().opacity, 0.85);
        assert_eq!(c.preferences["opacity"], json!(0.85));

        assert!(c.set_opacity(0.2));
        assert_eq!(c.preferences["opacity"], json!(OPACITY_MIN), "低於下限時夾回");
        assert!(c.set_opacity(1.5));
        assert_eq!(c.theme_prefs().opacity, OPACITY_MAX);
        assert!(!c.set_opacity(f64::NAN), "非有限數值視為完全不透明");
    }

    #[test]
    fn opacity_falls_back_when_malformed() {
        let mut c = CueConfig::default();
        c.preferences.insert("opacity".into(), json!("half"));
        assert_eq!(c.theme_prefs().opacity, 1.0, "型別不符回到預設");
        c.preferences.insert("opacity".into(), json!(0.1));
        assert_eq!(c.theme_prefs().opacity, OPACITY_MIN, "手動改成過低的值時夾回");
        c.preferences.insert("opacity".into(), json!(3));
        assert_eq!(c.theme_prefs().opacity, OPACITY_MAX);
    }

    #[test]
    fn theme_prefs_patch_rejects_unknown_fields() {
        let ok: ThemePrefsPatch = serde_json::from_value(json!({ "theme": "nord", "followSystem": false })).unwrap();
        assert_eq!(ok.theme.as_deref(), Some("nord"));
        assert_eq!(ok.follow_system, Some(false));
        assert!(serde_json::from_value::<ThemePrefsPatch>(json!({ "themes": "nord" })).is_err());
    }
}
