//! iTerm2 API 中 Cue 用到的訊息，只描述欄位編號與型別；沒有列出的欄位解碼時會略過。
//! 協定格式參考 iTerm2 Python API 公開文件（https://iterm2.com/python-api/）。

use prost::{Message, Oneof};

/// Cue 送出的訊息。
#[derive(Clone, PartialEq, Message)]
pub struct Outgoing {
    #[prost(int64, optional, tag = "1")]
    pub id: Option<i64>,
    #[prost(oneof = "Request", tags = "106, 125, 132")]
    pub request: Option<Request>,
}

#[derive(Clone, PartialEq, Oneof)]
pub enum Request {
    #[prost(message, tag = "106")]
    ListWindows(Empty),
    #[prost(message, tag = "125")]
    ArrangeTabs(ArrangeTabs),
    #[prost(message, tag = "132")]
    Call(Call),
}

/// iTerm2 送來的訊息；`id` 與請求相同。
#[derive(Clone, PartialEq, Message)]
pub struct Incoming {
    #[prost(int64, optional, tag = "1")]
    pub id: Option<i64>,
    #[prost(oneof = "Response", tags = "2, 106, 125, 132")]
    pub response: Option<Response>,
}

#[derive(Clone, PartialEq, Oneof)]
pub enum Response {
    #[prost(string, tag = "2")]
    Error(String),
    #[prost(message, tag = "106")]
    Windows(WindowList),
    #[prost(message, tag = "125")]
    TabsArranged(TabsArranged),
    #[prost(message, tag = "132")]
    Called(Called),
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
