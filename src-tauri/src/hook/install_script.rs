//! 安裝 `cue-notify`：腳本原文內嵌在程式中，每次啟動都覆寫 `~/.cue/bin/cue-notify`，
//! 讓使用者 Hook 設定指向的永遠是與這個版本的伺服器相符的腳本。

use std::io;
use std::path::Path;

use crate::config;

/// `cue-notify` 腳本原文。
pub const SCRIPT: &str = include_str!("../../resources/cue-notify.sh");

/// 腳本需可執行；所在目錄由原子寫入設為 `0700`。
const SCRIPT_MODE: u32 = 0o755;

/// 寫入 `~/.cue/bin/cue-notify`。失敗只記錄錯誤，其餘功能照常。
pub fn install() {
    let Some(path) = config::hook_script_path() else {
        eprintln!("[cue] 取不到 HOME，不安裝 cue-notify");
        return;
    };
    if let Err(e) = write_script(&path) {
        eprintln!("[cue] 無法寫入 cue-notify {}：{e}", path.display());
    }
}

/// 以原子寫入覆寫腳本：Hook 可能正在執行它，不能讓 CLI 讀到寫到一半的檔案。
pub fn write_script(path: &Path) -> io::Result<()> {
    config::write_atomic_with_mode(path, SCRIPT.as_bytes(), SCRIPT_MODE)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;

    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[test]
    fn writes_executable_script_in_private_dir() {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join(".cue").join("bin");
        let path = bin.join("cue-notify");

        write_script(&path).unwrap();

        assert_eq!(fs::read_to_string(&path).unwrap(), SCRIPT);
        assert_eq!(mode(&path), SCRIPT_MODE);
        assert_eq!(mode(&bin), 0o700);
    }

    #[test]
    fn overwrites_modified_script() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("bin").join("cue-notify");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "#!/bin/bash\necho changed\n").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();

        write_script(&path).unwrap();

        assert_eq!(fs::read_to_string(&path).unwrap(), SCRIPT);
        assert_eq!(mode(&path), SCRIPT_MODE);
        let names: Vec<_> = fs::read_dir(path.parent().unwrap()).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names, vec!["cue-notify"]);
    }

    #[test]
    fn script_silences_output_before_anything_else() {
        let commands: Vec<&str> =
            SCRIPT.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')).collect();
        assert!(SCRIPT.starts_with("#!/bin/bash\n"));
        assert_eq!(commands.first(), Some(&"exec 1>/dev/null"));
        assert!(!commands.iter().any(|c| c.starts_with("set -e")));
        assert!(!commands.iter().any(|c| c.contains("exit 2")));
        assert!(SCRIPT.contains("nc -U -w 1"));
    }
}
