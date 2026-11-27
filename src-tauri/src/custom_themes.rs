//! 「我的主題」：匯入的 `.itermcolors` 轉成 sRGB 配色後，一套存成一個 `~/.cue/themes/<id>.json`。
//!
//! id 一律由程式產生（`custom-` 加毫秒時間戳），前端傳回來的 id 會先驗證格式才組成路徑，
//! 不可能指到 themes 目錄以外的檔案。檔案可能被手動編輯，讀取時壞掉的檔案直接略過。

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::config::{self, is_valid_theme_id};
use crate::error::CueError;
use crate::theme_import::{parse_itermcolors, Palette};

/// 自訂主題清單有變動時送出的事件名稱，內容為完整清單，讓每個視窗都跟著更新。
pub const CUSTOM_THEMES_CHANGED: &str = "custom-themes-changed";

/// 主題名稱的最大字元數（以 Unicode 字元計）。
pub const NAME_MAX_CHARS: usize = 40;

const THEMES_DIR_NAME: &str = "themes";
const ID_PREFIX: &str = "custom-";
const FILE_EXTENSION: &str = "json";
/// 檔名取不出名稱時（例如只有副檔名）使用的名稱。
const FALLBACK_NAME: &str = "匯入的主題";
/// 單一主題檔的大小上限；正常內容不到 1 KB，超過的一律當成壞檔。
const MAX_THEME_FILE_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CustomTheme {
    pub id: String,
    pub name: String,
    pub palette: Palette,
}

/// `~/.cue/themes`；取不到 `HOME` 時回傳 `None`。
pub fn default_themes_dir() -> Option<PathBuf> {
    Some(config::cue_dir()?.join(THEMES_DIR_NAME))
}

/// 自訂主題 id：`custom-` 後接數字。比一般主題 id 嚴格，確保只會對應到 themes 目錄裡的一個檔案。
pub fn is_custom_theme_id(id: &str) -> bool {
    is_valid_theme_id(id)
        && id
            .strip_prefix(ID_PREFIX)
            .is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit()))
}

/// 驗證並整理使用者輸入的主題名稱：去掉前後空白，拒絕空白、過長或含控制字元的名稱。
pub fn normalize_theme_name(name: &str) -> Result<String, CueError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(CueError::InvalidThemeName("名稱不得為空白".into()));
    }
    if name.chars().any(char::is_control) {
        return Err(CueError::InvalidThemeName("不得含有換行或控制字元".into()));
    }
    if name.chars().count() > NAME_MAX_CHARS {
        return Err(CueError::InvalidThemeName(format!("最多 {NAME_MAX_CHARS} 個字元")));
    }
    Ok(name.to_owned())
}

/// 由配色檔檔名（去副檔名）產生預設名稱；控制字元去掉、過長截斷，取不出名稱時用固定名稱。
fn name_from_file(source: &Path) -> String {
    let stem = source.file_stem().map(|s| s.to_string_lossy()).unwrap_or_default();
    let cleaned: String = stem.chars().filter(|c| !c.is_control()).collect();
    let truncated: String = cleaned.trim().chars().take(NAME_MAX_CHARS).collect();
    let name = truncated.trim();
    if name.is_empty() {
        FALLBACK_NAME.to_owned()
    } else {
        name.to_owned()
    }
}

fn storage_error(e: io::Error) -> CueError {
    CueError::ThemeStorage(e.kind().to_string())
}

/// 一個 themes 目錄裡的自訂主題。測試以暫存目錄建立，不碰使用者的 `~/.cue`。
pub struct CustomThemeStore {
    dir: PathBuf,
}

impl CustomThemeStore {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    /// 以 `~/.cue/themes` 建立；取不到 `HOME` 時回傳錯誤。
    pub fn open_default() -> Result<Self, CueError> {
        default_themes_dir()
            .map(Self::new)
            .ok_or_else(|| CueError::ThemeStorage("取不到使用者主目錄".into()))
    }

    /// 所有可讀取的自訂主題，依 id（即建立時間）排序。目錄不存在時為空清單。
    pub fn list(&self) -> Vec<CustomTheme> {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return Vec::new();
        };
        let mut themes: Vec<CustomTheme> = entries
            .flatten()
            .filter_map(|entry| {
                let path = entry.path();
                let is_theme_file = path.extension().is_some_and(|ext| ext == FILE_EXTENSION);
                let id = path.file_stem()?.to_str()?.to_owned();
                if !is_theme_file || !is_custom_theme_id(&id) {
                    return None;
                }
                self.read(&id).ok()
            })
            .collect();
        themes.sort_by(|a, b| a.id.cmp(&b.id));
        themes
    }

    /// 解析配色檔並存成新的自訂主題，名稱取檔名。
    pub fn import(&self, source: &Path) -> Result<CustomTheme, CueError> {
        let palette = parse_itermcolors(source).map_err(|e| CueError::ThemeImportFailed(e.to_string()))?;
        let theme = CustomTheme { id: self.next_id(), name: name_from_file(source), palette };
        self.write(&theme)?;
        Ok(theme)
    }

    pub fn rename(&self, id: &str, name: &str) -> Result<CustomTheme, CueError> {
        let name = normalize_theme_name(name)?;
        let mut theme = self.read(id)?;
        if theme.name != name {
            theme.name = name;
            self.write(&theme)?;
        }
        Ok(theme)
    }

    pub fn delete(&self, id: &str) -> Result<(), CueError> {
        let path = self.path_for(id)?;
        match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Err(CueError::ThemeNotFound),
            Err(e) => Err(storage_error(e)),
        }
    }

    /// id 格式不合法時回傳 [`CueError::InvalidTheme`]，不組出任何路徑。
    fn path_for(&self, id: &str) -> Result<PathBuf, CueError> {
        if !is_custom_theme_id(id) {
            return Err(CueError::InvalidTheme);
        }
        Ok(self.dir.join(format!("{id}.{FILE_EXTENSION}")))
    }

    /// 讀取一套主題。不是一般檔案、過大、內容不合法或內容的 id 與檔名不符時都當成找不到。
    fn read(&self, id: &str) -> Result<CustomTheme, CueError> {
        let path = self.path_for(id)?;
        let metadata = fs::symlink_metadata(&path).map_err(|_| CueError::ThemeNotFound)?;
        if !metadata.is_file() || metadata.len() > MAX_THEME_FILE_BYTES {
            return Err(CueError::ThemeNotFound);
        }
        let bytes = fs::read(&path).map_err(|_| CueError::ThemeNotFound)?;
        let theme: CustomTheme = serde_json::from_slice(&bytes).map_err(|_| CueError::ThemeNotFound)?;
        let valid = theme.id == id && normalize_theme_name(&theme.name).as_deref() == Ok(theme.name.as_str());
        if valid {
            Ok(theme)
        } else {
            Err(CueError::ThemeNotFound)
        }
    }

    fn write(&self, theme: &CustomTheme) -> Result<(), CueError> {
        let path = self.path_for(&theme.id)?;
        let mut json = serde_json::to_vec_pretty(theme).map_err(|e| CueError::ThemeStorage(e.to_string()))?;
        json.push(b'\n');
        config::write_atomic(&path, &json).map_err(storage_error)
    }

    /// 以目前毫秒時間戳產生 id；同一毫秒內已有檔案時往後遞增，確保不覆蓋既有主題。
    fn next_id(&self) -> String {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
        (now..)
            .map(|stamp| format!("{ID_PREFIX}{stamp}"))
            .find(|id| self.path_for(id).is_ok_and(|path| !path.exists()))
            .expect("時間戳遞增一定找得到未使用的 id")
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    fn fixture(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures").join(name)
    }

    fn store() -> (tempfile::TempDir, CustomThemeStore) {
        let root = tempfile::tempdir().unwrap();
        let store = CustomThemeStore::new(root.path().join("themes"));
        (root, store)
    }

    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[test]
    fn imports_lists_renames_and_deletes() {
        let (_root, store) = store();
        assert!(store.list().is_empty(), "目錄不存在時為空清單");

        let theme = store.import(&fixture("p3.itermcolors")).unwrap();
        assert!(is_custom_theme_id(&theme.id));
        assert_eq!(theme.name, "p3", "名稱取檔名去副檔名");
        assert_eq!(store.list(), vec![theme.clone()]);

        let renamed = store.rename(&theme.id, "  我的 P3  ").unwrap();
        assert_eq!(renamed.name, "我的 P3");
        assert_eq!(store.list()[0].name, "我的 P3");

        store.delete(&theme.id).unwrap();
        assert!(store.list().is_empty());
        assert_eq!(store.delete(&theme.id), Err(CueError::ThemeNotFound));
        assert_eq!(store.rename(&theme.id, "x"), Err(CueError::ThemeNotFound));
    }

    #[test]
    fn imports_get_distinct_ids_in_creation_order() {
        let (_root, store) = store();
        let first = store.import(&fixture("srgb.itermcolors")).unwrap();
        let second = store.import(&fixture("srgb.itermcolors")).unwrap();
        assert_ne!(first.id, second.id);
        let ids: Vec<String> = store.list().into_iter().map(|t| t.id).collect();
        assert_eq!(ids, vec![first.id, second.id]);
    }

    #[test]
    fn writes_private_files() {
        let (root, store) = store();
        let theme = store.import(&fixture("srgb.itermcolors")).unwrap();
        let dir = root.path().join("themes");
        assert_eq!(mode(&dir), 0o700);
        assert_eq!(mode(&dir.join(format!("{}.json", theme.id))), 0o600);
    }

    #[test]
    fn rejects_unsafe_ids() {
        let (_root, store) = store();
        for id in ["../config", "custom-../../x", "custom-", "custom-12a", "paper", "", "custom-1/2"] {
            assert!(!is_custom_theme_id(id), "{id:?} 應不合法");
            assert_eq!(store.delete(id), Err(CueError::InvalidTheme), "{id:?}");
            assert_eq!(store.rename(id, "x"), Err(CueError::InvalidTheme), "{id:?}");
        }
        assert!(is_custom_theme_id("custom-1764201234567"));
    }

    #[test]
    fn rejects_invalid_names() {
        let (_root, store) = store();
        let theme = store.import(&fixture("srgb.itermcolors")).unwrap();
        for name in ["", "   ", "a\nb", "a\u{1b}[31m", &"字".repeat(NAME_MAX_CHARS + 1)] {
            assert!(
                matches!(store.rename(&theme.id, name), Err(CueError::InvalidThemeName(_))),
                "{name:?} 應被拒絕"
            );
        }
        assert!(store.rename(&theme.id, &"字".repeat(NAME_MAX_CHARS)).is_ok());
    }

    #[test]
    fn import_failure_reports_reason_and_writes_nothing() {
        let (root, store) = store();
        let bogus = root.path().join("bogus.itermcolors");
        fs::write(&bogus, "not a plist").unwrap();
        assert!(matches!(store.import(&bogus), Err(CueError::ThemeImportFailed(_))));
        assert!(store.list().is_empty());
    }

    #[test]
    fn skips_broken_or_mismatched_files() {
        let (root, store) = store();
        let theme = store.import(&fixture("srgb.itermcolors")).unwrap();
        let dir = root.path().join("themes");
        let original = fs::read_to_string(dir.join(format!("{}.json", theme.id))).unwrap();

        fs::write(dir.join("custom-1.json"), "{ broken").unwrap();
        // 內容的 id 與檔名不符：手動複製檔案時常見，刪除或改名會作用到別的檔案，所以不列出。
        fs::write(dir.join("custom-2.json"), &original).unwrap();
        fs::write(dir.join("custom-3.json"), original.replace(&theme.name, "a\u{7}b").replace(&theme.id, "custom-3"))
            .unwrap();
        fs::write(dir.join("notes.txt"), "x").unwrap();
        fs::write(dir.join("other.json"), &original).unwrap();

        assert_eq!(store.list(), vec![theme]);
    }

    #[test]
    fn default_name_is_cleaned_and_truncated() {
        assert_eq!(name_from_file(Path::new("/tmp/Solarized Dark.itermcolors")), "Solarized Dark");
        assert_eq!(name_from_file(Path::new("/tmp/a\tb.itermcolors")), "ab");
        let long = format!("/tmp/{}.itermcolors", "長".repeat(NAME_MAX_CHARS + 5));
        assert_eq!(name_from_file(Path::new(&long)).chars().count(), NAME_MAX_CHARS);
        assert_eq!(name_from_file(Path::new("/tmp/ .itermcolors")), FALLBACK_NAME);
    }
}
