//! Unix Domain Socket 伺服器。只監聽本機 socket 檔，不開任何 TCP/UDP Port。
//!
//! 每個連線只讀一行：超過大小上限或 1 秒內沒讀完就丟棄並關閉，
//! 避免卡住的用戶端佔住連線，也讓 Hook 腳本的 1 秒逾時不會因 Cue 而延長。

use std::fs::{self, Permissions};
use std::io;
use std::os::unix::fs::{FileTypeExt, PermissionsExt};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, BufReader};
use tokio::net::UnixListener;
use tokio::time::timeout;

use super::protocol::{self, HookUpdate};

/// 一則訊息（含換行）的大小上限。
pub const MAX_MESSAGE_BYTES: usize = 4096;
/// 讀完一則訊息的時限。
pub const READ_TIMEOUT: Duration = Duration::from_secs(1);

const DIR_MODE: u32 = 0o700;
const SOCKET_MODE: u32 = 0o600;

/// 建立 socket：目錄設為 `0700`，刪除殘留的舊 socket，bind 後立即把 socket 檔設為 `0600`。
/// 需在 tokio runtime 中呼叫。
pub fn bind(path: &Path) -> io::Result<UnixListener> {
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "socket 路徑沒有上層目錄"))?;
    fs::create_dir_all(dir)?;
    fs::set_permissions(dir, Permissions::from_mode(DIR_MODE))?;
    remove_socket_file(path)?;
    let listener = UnixListener::bind(path)?;
    // 目錄已是 0700，bind 到改權限之間的空檔其他使用者也進不來。
    fs::set_permissions(path, Permissions::from_mode(SOCKET_MODE))?;
    Ok(listener)
}

/// 刪除 socket 檔；不存在時視為成功。路徑上是其他種類的檔案時拒絕刪除。
pub fn remove_socket_file(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_socket() => fs::remove_file(path),
        Ok(_) => Err(io::Error::new(io::ErrorKind::AlreadyExists, "路徑上已有非 socket 的檔案")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e),
    }
}

/// 持續接受連線，每則合法訊息呼叫一次 `on_update`。不合法的訊息直接丟棄。
pub async fn serve<F>(listener: UnixListener, on_update: F)
where
    F: Fn(HookUpdate) + Send + Sync + 'static,
{
    let on_update = Arc::new(on_update);
    loop {
        let stream = match listener.accept().await {
            Ok((stream, _)) => stream,
            Err(e) => {
                // 例如檔案描述子暫時用盡；稍等再試，不讓迴圈空轉。
                eprintln!("[cue] Hook 連線接受失敗：{e}");
                tokio::time::sleep(Duration::from_millis(100)).await;
                continue;
            }
        };
        let on_update = Arc::clone(&on_update);
        tokio::spawn(async move {
            if let Some(update) = read_message(stream).await.as_deref().and_then(protocol::parse) {
                on_update(update);
            }
            // 連線在這裡隨 stream 一起關閉，不回應任何內容。
        });
    }
}

/// 讀取一行（含換行不超過 [`MAX_MESSAGE_BYTES`]）。超過上限、逾時、讀取錯誤或沒有內容時回傳 `None`。
/// 用戶端沒送換行就關閉連線時，以已讀到的內容為準。
pub async fn read_message<R: AsyncRead + Unpin>(reader: R) -> Option<Vec<u8>> {
    // 多讀 1 byte 才分得出「剛好在上限」與「超過上限」。
    let mut limited = BufReader::new(reader.take(MAX_MESSAGE_BYTES as u64 + 1));
    let mut line = Vec::with_capacity(256);
    let read = timeout(READ_TIMEOUT, limited.read_until(b'\n', &mut line)).await.ok()?.ok()?;
    if read == 0 || line.len() > MAX_MESSAGE_BYTES {
        return None;
    }
    Some(line)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Status;
    use tokio::io::AsyncWriteExt;
    use tokio::net::UnixStream;
    use tokio::sync::mpsc;

    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[tokio::test]
    async fn reads_one_line() {
        let line = read_message(&b"{\"a\":1}\nignored"[..]).await.unwrap();
        assert_eq!(line, b"{\"a\":1}\n");
    }

    #[tokio::test]
    async fn accepts_message_without_newline_until_eof() {
        assert_eq!(read_message(&b"abc"[..]).await.unwrap(), b"abc");
        assert!(read_message(&b""[..]).await.is_none());
    }

    #[tokio::test]
    async fn message_at_limit_is_accepted_and_over_limit_is_dropped() {
        let mut at_limit = vec![b'x'; MAX_MESSAGE_BYTES - 1];
        at_limit.push(b'\n');
        assert!(read_message(&at_limit[..]).await.is_some());

        let mut over = vec![b'x'; MAX_MESSAGE_BYTES];
        over.push(b'\n');
        assert!(read_message(&over[..]).await.is_none());

        let no_newline = vec![b'x'; MAX_MESSAGE_BYTES * 4];
        assert!(read_message(&no_newline[..]).await.is_none());
    }

    #[tokio::test]
    async fn stalled_client_times_out() {
        let (mut client, server) = UnixStream::pair().unwrap();
        client.write_all(b"{\"tty\":").await.unwrap();
        let started = std::time::Instant::now();
        assert!(read_message(server).await.is_none());
        assert!(started.elapsed() < READ_TIMEOUT + Duration::from_millis(500));
        drop(client);
    }

    #[tokio::test]
    async fn bind_sets_permissions_and_replaces_stale_socket() {
        let dir = tempfile::tempdir().unwrap();
        let run_dir = dir.path().join("run");
        let path = run_dir.join("cue.sock");

        let first = bind(&path).unwrap();
        drop(first);
        // 上一個 listener 留下的 socket 檔仍在，再次 bind 必須先刪掉它。
        assert!(path.exists());
        let _listener = bind(&path).unwrap();

        assert_eq!(mode(&run_dir), DIR_MODE);
        assert_eq!(mode(&path), SOCKET_MODE);

        remove_socket_file(&path).unwrap();
        assert!(!path.exists());
        remove_socket_file(&path).unwrap();
    }

    #[tokio::test]
    async fn refuses_to_remove_regular_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cue.sock");
        fs::write(&path, "keep").unwrap();
        assert!(bind(&path).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "keep");
    }

    #[tokio::test]
    async fn serves_valid_messages_and_drops_invalid_ones() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("run").join("cue.sock");
        let listener = bind(&path).unwrap();
        let (tx, mut rx) = mpsc::unbounded_channel();
        tokio::spawn(serve(listener, move |update| {
            let _ = tx.send(update);
        }));

        for line in [
            &b"{\"tty\":\"ttys001\",\"status\":\"busy\"}\n"[..],
            b"{\"tty\":\"??\",\"status\":\"running\"}\n",
            b"{\"tty\":\"/dev/ttys007\",\"status\":\"waiting\",\"cliSessionId\":\"s1\"}\n",
        ] {
            let mut client = UnixStream::connect(&path).await.unwrap();
            client.write_all(line).await.unwrap();
            client.shutdown().await.unwrap();
        }

        let update = timeout(Duration::from_secs(2), rx.recv()).await.unwrap().unwrap();
        assert_eq!(update.tty, "ttys007");
        assert_eq!(update.status, Status::Waiting);
        assert_eq!(update.extra.cli_session_id.as_deref(), Some("s1"));
        // 兩則不合法的訊息不會送出任何更新。
        assert!(timeout(Duration::from_millis(200), rx.recv()).await.is_err());
    }
}
