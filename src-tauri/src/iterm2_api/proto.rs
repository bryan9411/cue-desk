//! iTerm2 API 中 Cue 用到的訊息，只描述欄位編號與型別；沒有列出的欄位解碼時會略過。
//! 協定格式參考 iTerm2 Python API 公開文件（https://iterm2.com/python-api/）。

use prost::{Enumeration, Message, Oneof};

/// Cue 送出的訊息。
#[derive(Clone, PartialEq, Message)]
pub struct Outgoing {
    #[prost(int64, optional, tag = "1")]
    pub id: Option<i64>,
    #[prost(oneof = "Request", tags = "103, 106, 125, 132")]
    pub request: Option<Request>,
}

#[derive(Clone, PartialEq, Oneof)]
pub enum Request {
    #[prost(message, tag = "103")]
    Subscribe(Subscribe),
    #[prost(message, tag = "106")]
    ListWindows(Empty),
    #[prost(message, tag = "125")]
    ArrangeTabs(ArrangeTabs),
    #[prost(message, tag = "132")]
    Call(Call),
}

/// iTerm2 送來的訊息；回應的 `id` 與請求相同，主動推送的事件沒有 `id`。
#[derive(Clone, PartialEq, Message)]
pub struct Incoming {
    #[prost(int64, optional, tag = "1")]
    pub id: Option<i64>,
    #[prost(oneof = "Response", tags = "2, 103, 106, 125, 132, 1000")]
    pub response: Option<Response>,
}

#[derive(Clone, PartialEq, Oneof)]
pub enum Response {
    #[prost(string, tag = "2")]
    Error(String),
    #[prost(message, tag = "103")]
    Subscribed(Subscribed),
    #[prost(message, tag = "106")]
    Windows(WindowList),
    #[prost(message, tag = "125")]
    TabsArranged(TabsArranged),
    #[prost(message, tag = "132")]
    Called(Called),
    #[prost(message, tag = "1000")]
    Event(Event),
}

#[derive(Clone, PartialEq, Message)]
pub struct Empty {}

#[derive(Clone, PartialEq, Message)]
pub struct WindowList {
    #[prost(message, repeated, tag = "1")]
    pub windows: Vec<Window>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Window {
    #[prost(message, repeated, tag = "1")]
    pub tabs: Vec<Tab>,
    #[prost(string, optional, tag = "2")]
    pub id: Option<String>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Tab {
    #[prost(string, optional, tag = "2")]
    pub id: Option<String>,
    #[prost(message, optional, tag = "3")]
    pub panes: Option<PaneGroup>,
    /// 放大其中一個窗格時，其他窗格會移到這裡。
    #[prost(message, repeated, tag = "6")]
    pub hidden_panes: Vec<Pane>,
}

/// 分割窗格的樹狀結構。
#[derive(Clone, PartialEq, Message)]
pub struct PaneGroup {
    #[prost(message, repeated, tag = "2")]
    pub children: Vec<PaneSlot>,
}

#[derive(Clone, PartialEq, Message)]
pub struct PaneSlot {
    #[prost(oneof = "PaneOrGroup", tags = "1, 2")]
    pub content: Option<PaneOrGroup>,
}

#[derive(Clone, PartialEq, Oneof)]
pub enum PaneOrGroup {
    #[prost(message, tag = "1")]
    Pane(Pane),
    #[prost(message, tag = "2")]
    Group(PaneGroup),
}

#[derive(Clone, PartialEq, Message)]
pub struct Pane {
    /// 與 AppleScript 的 `unique ID` 相同。
    #[prost(string, optional, tag = "1")]
    pub unique_id: Option<String>,
}

/// 指定視窗的分頁順序；分頁可來自其他視窗，被搬空的視窗會自動關閉。
#[derive(Clone, PartialEq, Message)]
pub struct ArrangeTabs {
    #[prost(message, repeated, tag = "3")]
    pub windows: Vec<WindowTabs>,
}

#[derive(Clone, PartialEq, Message)]
pub struct WindowTabs {
    #[prost(string, optional, tag = "1")]
    pub window_id: Option<String>,
    #[prost(string, repeated, tag = "2")]
    pub tab_ids: Vec<String>,
}

#[derive(Clone, PartialEq, Message)]
pub struct TabsArranged {
    /// 0 為成功。
    #[prost(int32, optional, tag = "4")]
    pub status: Option<i32>,
}

/// 呼叫 iTerm2 內建函式。
#[derive(Clone, PartialEq, Message)]
pub struct Call {
    /// 函式作用的分頁。
    #[prost(message, optional, tag = "1")]
    pub tab: Option<TabScope>,
    #[prost(string, optional, tag = "5")]
    pub function: Option<String>,
}

#[derive(Clone, PartialEq, Message)]
pub struct TabScope {
    #[prost(string, optional, tag = "1")]
    pub tab_id: Option<String>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Called {
    #[prost(message, optional, tag = "2")]
    pub success: Option<Empty>,
}

/// 訂閱或取消訂閱一種事件；對所有工作階段生效。
#[derive(Clone, PartialEq, Message)]
pub struct Subscribe {
    #[prost(bool, optional, tag = "2")]
    pub enable: Option<bool>,
    #[prost(enumeration = "EventKind", optional, tag = "3")]
    pub kind: Option<i32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enumeration)]
#[repr(i32)]
pub enum EventKind {
    SessionOpened = 6,
    SessionClosed = 7,
    LayoutChanged = 8,
}

#[derive(Clone, PartialEq, Message)]
pub struct Subscribed {
    /// 0 為成功，4 為先前已訂閱。
    #[prost(int32, optional, tag = "1")]
    pub status: Option<i32>,
}

/// 推送的事件；只有發生的那一種有值。
#[derive(Clone, PartialEq, Message)]
pub struct Event {
    #[prost(message, optional, tag = "6")]
    pub opened: Option<SessionRef>,
    #[prost(message, optional, tag = "7")]
    pub closed: Option<SessionRef>,
    #[prost(message, optional, tag = "8")]
    pub layout: Option<Layout>,
}

#[derive(Clone, PartialEq, Message)]
pub struct SessionRef {
    #[prost(string, optional, tag = "1")]
    pub unique_id: Option<String>,
}

/// 變動後所有視窗的完整版面。
#[derive(Clone, PartialEq, Message)]
pub struct Layout {
    #[prost(message, optional, tag = "1")]
    pub current: Option<WindowList>,
}

/// 欄位編號是與 iTerm2 互通的依據，以手工組出的位元組核對。
#[cfg(test)]
mod tests {
    use super::*;

    /// 編碼結果與 `bytes` 相同，且解碼後還原。
    fn assert_request(id: i64, request: Request, bytes: &[u8]) {
        let message = Outgoing { id: Some(id), request: Some(request) };
        assert_eq!(message.encode_to_vec(), bytes);
        assert_eq!(Outgoing::decode(bytes).unwrap(), message);
    }

    fn assert_response(id: Option<i64>, response: Response, bytes: &[u8]) {
        let message = Incoming { id, response: Some(response) };
        assert_eq!(Incoming::decode(bytes).unwrap(), message);
        assert_eq!(message.encode_to_vec(), bytes);
    }

    fn window(id: &str) -> Window {
        Window { tabs: Vec::new(), id: Some(id.into()) }
    }

    #[test]
    fn requests_match_wire_format() {
        // 外框編號 << 3 | 2：103 → BA 06、106 → D2 06、125 → EA 07、132 → A2 08
        for (kind, number) in
            [(EventKind::SessionOpened, 6), (EventKind::SessionClosed, 7), (EventKind::LayoutChanged, 8)]
        {
            let subscribe = Subscribe { enable: Some(true), kind: Some(kind.into()) };
            assert_request(1, Request::Subscribe(subscribe), &[8, 1, 0xBA, 6, 4, 0x10, 1, 0x18, number]);
        }
        assert_request(2, Request::ListWindows(Empty {}), b"\x08\x02\xD2\x06\x00");

        let tabs = WindowTabs { window_id: Some("w".into()), tab_ids: vec!["t".into()] };
        let arrange = Request::ArrangeTabs(ArrangeTabs { windows: vec![tabs] });
        assert_request(7, arrange, b"\x08\x07\xEA\x07\x08\x1A\x06\x0A\x01w\x12\x01t");

        let call = Call { tab: Some(TabScope { tab_id: Some("t".into()) }), function: Some("f".into()) };
        assert_request(3, Request::Call(call), b"\x08\x03\xA2\x08\x08\x0A\x03\x0A\x01t\x2A\x01f");
    }

    #[test]
    fn responses_match_wire_format() {
        assert_response(Some(1), Response::Error("e".into()), b"\x08\x01\x12\x01e");
        let subscribed = Response::Subscribed(Subscribed { status: Some(4) });
        assert_response(Some(1), subscribed, b"\x08\x01\xBA\x06\x02\x08\x04");
        let arranged = Response::TabsArranged(TabsArranged { status: Some(2) });
        assert_response(Some(1), arranged, b"\x08\x01\xEA\x07\x02\x20\x02");
        let called = Response::Called(Called { success: Some(Empty {}) });
        assert_response(Some(1), called, b"\x08\x01\xA2\x08\x02\x12\x00");
    }

    #[test]
    fn window_list_matches_wire_format() {
        let pane = |id: &str| Pane { unique_id: Some(id.into()) };
        let nested = PaneGroup { children: vec![PaneSlot { content: Some(PaneOrGroup::Pane(pane("b"))) }] };
        let panes = PaneGroup {
            children: vec![
                PaneSlot { content: Some(PaneOrGroup::Pane(pane("a"))) },
                PaneSlot { content: Some(PaneOrGroup::Group(nested)) },
            ],
        };
        let tab = Tab { id: Some("t".into()), panes: Some(panes), hidden_panes: vec![pane("c")] };
        let list = WindowList { windows: vec![Window { tabs: vec![tab], id: Some("w".into()) }] };
        let bytes = [
            &b"\x08\x01\xD2\x06\x23\x0A\x21"[..],
            b"\x0A\x1C\x12\x01t",
            b"\x1A\x12\x12\x05\x0A\x03\x0A\x01a\x12\x09\x12\x07\x12\x05\x0A\x03\x0A\x01b",
            b"\x32\x03\x0A\x01c",
            b"\x12\x01w",
        ]
        .concat();
        assert_response(Some(1), Response::Windows(list), &bytes);
    }

    #[test]
    fn events_have_no_id() {
        // 1000 << 3 | 2 = 8002 → C2 3E
        let session = || Some(SessionRef { unique_id: Some("s".into()) });
        let opened = Event { opened: session(), ..Default::default() };
        assert_response(None, Response::Event(opened), b"\xC2\x3E\x05\x32\x03\x0A\x01s");
        let closed = Event { closed: session(), ..Default::default() };
        assert_response(None, Response::Event(closed), b"\xC2\x3E\x05\x3A\x03\x0A\x01s");

        let layout = Layout { current: Some(WindowList { windows: vec![window("w")] }) };
        let changed = Event { layout: Some(layout), ..Default::default() };
        assert_response(None, Response::Event(changed), b"\xC2\x3E\x09\x42\x07\x0A\x05\x0A\x03\x12\x01w");
    }

    #[test]
    fn unknown_fields_are_skipped() {
        // 視窗內含沒有列出的欄位 4。
        let reply = Incoming::decode(&b"\x08\x07\xD2\x06\x07\x0A\x05\x12\x01w\x20\x03"[..]).unwrap();
        assert_eq!(reply.id, Some(7));
        assert_eq!(reply.response, Some(Response::Windows(WindowList { windows: vec![window("w")] })));
    }
}
