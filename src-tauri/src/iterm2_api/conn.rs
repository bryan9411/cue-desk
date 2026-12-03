//! 與 iTerm2 API 的連線：本機 Unix socket 上的 WebSocket，每則訊息是一個二進位 frame。
//!
//! cookie 與 key 只存在記憶體，不得出現在 log 或錯誤訊息；因此連線錯誤一律換成固定文字。

use std::path::PathBuf;

use futures_util::{SinkExt, StreamExt};
use prost::Message as _;
use tokio::net::UnixStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{client_async, WebSocketStream};
use zeroize::Zeroize;

use super::proto::{Incoming, Outgoing, Request, Response};
use crate::error::CueError;
use crate::osascript;
use crate::terminal::scripts;

const DISCONNECTED: CueError = CueError::TabControl("與 iTerm2 的連線中斷");
pub const REFUSED: CueError = CueError::TabControl("iTerm2 拒絕連線");
const NOT_ENABLED: CueError = CueError::TabControl("請在 iTerm2 的 Settings › General › Magic 勾選 Enable Python API");

/// iTerm2 API 的 socket；使用者沒有開啟 Python API 時不存在。
fn socket_path() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    Some(PathBuf::from(home).join("Library/Application Support/iTerm2/private/socket"))
}

/// 連上 socket，尚未驗證身分。
pub async fn connect() -> Result<UnixStream, CueError> {
    let path = socket_path().ok_or(NOT_ENABLED)?;
    UnixStream::connect(path).await.map_err(|_| NOT_ENABLED)
}

/// 單次使用的連線憑證。刻意不實作 `Debug`、`Display`、`Clone` 與序列化。
pub struct Credentials(String);

impl Credentials {
    /// 向 iTerm2 申請。會阻塞；iTerm2 未執行時不啟動它。
    pub fn request() -> Result<Self, CueError> {
        let credentials = Self(osascript::run(scripts::ITERM2_REQUEST_COOKIE, &[])?);
        if credentials.0.is_empty() {
            return Err(CueError::AppNotRunning);
        }
        Ok(credentials)
    }

    fn headers(&self) -> Option<[HeaderValue; 2]> {
        let (cookie, key) = self.0.split_once(' ')?;
        let mut headers = [HeaderValue::from_str(cookie).ok()?, HeaderValue::from_str(key).ok()?];
        headers.iter_mut().for_each(|value| value.set_sensitive(true));
        Some(headers)
    }
}

impl Drop for Credentials {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

pub struct Connection {
    socket: WebSocketStream<UnixStream>,
    last_id: i64,
}

impl Connection {
    pub async fn open(stream: UnixStream, credentials: Credentials) -> Result<Self, CueError> {
        let mut request = "ws://localhost/".into_client_request().map_err(|_| REFUSED)?;
        let [cookie, key] = credentials.headers().ok_or(REFUSED)?;
        let headers = request.headers_mut();
        headers.insert("sec-websocket-protocol", HeaderValue::from_static("api.iterm2.com"));
        headers.insert("origin", HeaderValue::from_static("ws://localhost/"));
        headers.insert(
            "x-iterm2-library-version",
            HeaderValue::from_static(concat!("cue ", env!("CARGO_PKG_VERSION"))),
        );
        headers.insert("x-iterm2-advisory-name", HeaderValue::from_static("Cue"));
        headers.insert("x-iterm2-disable-auth-ui", HeaderValue::from_static("true"));
        headers.insert("x-iterm2-cookie", cookie);
        headers.insert("x-iterm2-key", key);

        let (socket, _) = client_async(request, stream).await.map_err(|_| REFUSED)?;
        Ok(Self { socket, last_id: 0 })
    }

    /// 送出請求並等待對應的回應。
    pub async fn send(&mut self, request: Request) -> Result<Response, CueError> {
        self.last_id += 1;
        let message = Outgoing { id: Some(self.last_id), request: Some(request) };
        let frame = Message::Binary(message.encode_to_vec().into());
        self.socket.send(frame).await.map_err(|_| DISCONNECTED)?;

        while let Some(frame) = self.socket.next().await {
            let Message::Binary(bytes) = frame.map_err(|_| DISCONNECTED)? else { continue };
            let reply = Incoming::decode(bytes).map_err(|_| CueError::TabControl("無法辨識 iTerm2 的回應"))?;
            if reply.id == Some(self.last_id) {
                return reply.response.ok_or(CueError::TabControl("iTerm2 沒有回應內容"));
            }
        }
        Err(DISCONNECTED)
    }

    /// 等待下一個推送的事件；連線中斷時為 `false`。
    pub async fn next_event(&mut self) -> bool {
        while let Some(Ok(frame)) = self.socket.next().await {
            let Message::Binary(bytes) = frame else { continue };
            if Incoming::decode(bytes).is_ok_and(|message| matches!(message.response, Some(Response::Event(_)))) {
                return true;
            }
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credentials_split_on_single_space() {
        let headers = Credentials("abc def".into()).headers().unwrap();
        assert_eq!(headers.each_ref().map(|h| h.to_str().unwrap()), ["abc", "def"]);
        assert!(headers.iter().all(HeaderValue::is_sensitive));
        assert!(Credentials("abc".into()).headers().is_none());
    }

    /// `Credentials` 一旦實作 `Debug` 或 `Display`，下面的 `check` 會有多種解釋而無法編譯。
    #[test]
    fn credentials_cannot_be_formatted() {
        trait NotFormattable<Marker> {
            fn check() {}
        }
        struct HasDebug;
        struct HasDisplay;
        impl<T> NotFormattable<()> for T {}
        impl<T: std::fmt::Debug> NotFormattable<HasDebug> for T {}
        impl<T: std::fmt::Display> NotFormattable<HasDisplay> for T {}
        <Credentials as NotFormattable<_>>::check();
    }
}
