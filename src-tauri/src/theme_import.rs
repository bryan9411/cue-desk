//! 解析 iTerm2 `.itermcolors` 配色檔，轉成 sRGB 的背景、前景與 16 色 ANSI。
//!
//! 檔案來自使用者，一律視為不可信：先限制大小再解析，缺鍵、型別錯誤或分量超出 0～1 都拒絕。
//! 錯誤訊息只放固定的鍵名，不帶檔案路徑或檔案內容。

use std::fmt;
use std::fs::File;
use std::io::{Cursor, Read};
use std::path::Path;

use objc2::rc::{autoreleasepool, Retained};
use objc2_app_kit::{NSColor, NSColorSpace};
use plist::{Dictionary, Value};
use serde::{Deserialize, Serialize};

/// 配色檔大小上限；正常的 `.itermcolors` 只有幾十 KB。
pub const MAX_FILE_BYTES: u64 = 1024 * 1024;

pub const ANSI_COLOR_COUNT: usize = 16;

const BACKGROUND_KEY: &str = "Background Color";
const FOREGROUND_KEY: &str = "Foreground Color";
const COMPONENT_KEYS: [&str; 3] = ["Red Component", "Green Component", "Blue Component"];
const COLOR_SPACE_KEY: &str = "Color Space";

/// `#rrggbb` 小寫十六進位色碼。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Hex(String);

impl Hex {
    /// 分量為 0～1 的 sRGB 值；超出範圍會先夾限。
    pub fn from_unit_rgb(rgb: [f64; 3]) -> Self {
        let [r, g, b] = rgb.map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8);
        Hex(format!("#{r:02x}{g:02x}{b:02x}"))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for Hex {
    type Error = String;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        let digits = value.strip_prefix('#').unwrap_or("");
        let valid = digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_hexdigit());
        if valid {
            Ok(Hex(value.to_ascii_lowercase()))
        } else {
            Err("色碼必須是 #rrggbb 格式".to_string())
        }
    }
}

impl From<Hex> for String {
    fn from(hex: Hex) -> Self {
        hex.0
    }
}

/// 終端機配色：背景、前景與 16 色 ANSI（0–7 一般色、8–15 亮色），全部是 sRGB。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Palette {
    pub background: Hex,
    pub foreground: Hex,
    pub ansi: [Hex; ANSI_COLOR_COUNT],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ImportError {
    /// 無法讀取檔案，內容為系統錯誤描述。
    Io(String),
    /// 不是一般檔案（例如資料夾）。
    NotAFile,
    /// 超過 [`MAX_FILE_BYTES`]。
    TooLarge,
    /// 不是合法的 plist，或最上層不是字典。
    NotPlist,
    /// 缺少必要的顏色鍵，內容為鍵名。
    MissingColor(String),
    /// 顏色缺少分量或分量不是數字，內容為（顏色鍵名, 分量鍵名）。
    InvalidComponent(String, &'static str),
    /// 分量不在 0～1，內容為（顏色鍵名, 分量鍵名）。
    ComponentOutOfRange(String, &'static str),
    /// 系統無法把顏色轉成 sRGB，內容為顏色鍵名。
    ConversionFailed(String),
}

impl fmt::Display for ImportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ImportError::Io(reason) => write!(f, "無法讀取配色檔：{reason}"),
            ImportError::NotAFile => write!(f, "選取的項目不是檔案"),
            ImportError::TooLarge => write!(f, "配色檔超過 1 MB，不像是 .itermcolors"),
            ImportError::NotPlist => write!(f, "配色檔格式不正確，無法解析為 .itermcolors"),
            ImportError::MissingColor(key) => write!(f, "配色檔缺少「{key}」"),
            ImportError::InvalidComponent(key, component) => {
                write!(f, "「{key}」的「{component}」缺少或不是數字")
            }
            ImportError::ComponentOutOfRange(key, component) => {
                write!(f, "「{key}」的「{component}」必須介於 0 到 1")
            }
            ImportError::ConversionFailed(key) => write!(f, "無法把「{key}」轉換為 sRGB"),
        }
    }
}

impl std::error::Error for ImportError {}

/// 顏色分量所屬的色彩空間。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColorSpace {
    Srgb,
    DisplayP3,
    /// Generic RGB；iTerm2 缺 `Color Space` 鍵時也以此解讀。
    Calibrated,
}

impl ColorSpace {
    /// 未知的值與缺鍵同樣當成 Calibrated，因為 iTerm2 舊版只寫這種。
    fn from_key(value: Option<&str>) -> Self {
        match value {
            Some("sRGB") => ColorSpace::Srgb,
            Some("P3") => ColorSpace::DisplayP3,
            _ => ColorSpace::Calibrated,
        }
    }
}

/// 讀取並解析 `.itermcolors`。Alpha 一律忽略，主題色都是不透明的。
pub fn parse_itermcolors(path: &Path) -> Result<Palette, ImportError> {
    let bytes = read_limited(path)?;
    let value = Value::from_reader(Cursor::new(bytes)).map_err(|_| ImportError::NotPlist)?;
    let dict = value.as_dictionary().ok_or(ImportError::NotPlist)?;

    let background = read_color(dict, BACKGROUND_KEY)?;
    let foreground = read_color(dict, FOREGROUND_KEY)?;
    let mut ansi = Vec::with_capacity(ANSI_COLOR_COUNT);
    for index in 0..ANSI_COLOR_COUNT {
        ansi.push(read_color(dict, &format!("Ansi {index} Color"))?);
    }
    let ansi = ansi.try_into().expect("ANSI 色數量固定為 16");
    Ok(Palette { background, foreground, ansi })
}

/// 最多讀 `MAX_FILE_BYTES + 1` 位元組；不信任事先查到的檔案大小，避免讀取期間檔案被換掉或變大。
fn read_limited(path: &Path) -> Result<Vec<u8>, ImportError> {
    let file = File::open(path).map_err(|e| ImportError::Io(e.kind().to_string()))?;
    let metadata = file.metadata().map_err(|e| ImportError::Io(e.kind().to_string()))?;
    if !metadata.is_file() {
        return Err(ImportError::NotAFile);
    }
    if metadata.len() > MAX_FILE_BYTES {
        return Err(ImportError::TooLarge);
    }
    let mut bytes = Vec::new();
    file.take(MAX_FILE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| ImportError::Io(e.kind().to_string()))?;
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err(ImportError::TooLarge);
    }
    Ok(bytes)
}

fn read_color(dict: &Dictionary, key: &str) -> Result<Hex, ImportError> {
    let color = dict
        .get(key)
        .and_then(Value::as_dictionary)
        .ok_or_else(|| ImportError::MissingColor(key.to_string()))?;

    let mut rgb = [0.0; 3];
    for (slot, component) in rgb.iter_mut().zip(COMPONENT_KEYS) {
        let value = color
            .get(component)
            .and_then(as_number)
            .ok_or_else(|| ImportError::InvalidComponent(key.to_string(), component))?;
        // NaN 也會在這裡被擋下。
        if !(0.0..=1.0).contains(&value) {
            return Err(ImportError::ComponentOutOfRange(key.to_string(), component));
        }
        *slot = value;
    }

    let space = ColorSpace::from_key(color.get(COLOR_SPACE_KEY).and_then(Value::as_string));
    let srgb = to_srgb(space, rgb).ok_or_else(|| ImportError::ConversionFailed(key.to_string()))?;
    Ok(Hex::from_unit_rgb(srgb))
}

/// 有些工具把 0 與 1 寫成 `<integer>`，同樣接受。
fn as_number(value: &Value) -> Option<f64> {
    value
        .as_real()
        .or_else(|| value.as_signed_integer().map(|v| v as f64))
}

/// 轉成 sRGB，優先交給系統的色彩管理；Display P3 在系統轉換失敗時退回純數學換算。
pub fn to_srgb(space: ColorSpace, rgb: [f64; 3]) -> Option<[f64; 3]> {
    if space == ColorSpace::Srgb {
        return Some(rgb);
    }
    native_to_srgb(space, rgb).or_else(|| (space == ColorSpace::DisplayP3).then(|| p3_to_srgb(rgb)))
}

/// 以 `NSColor` 轉換；目標是非延伸的 sRGB，超出色域的值會夾限在 0～1。
pub fn native_to_srgb(space: ColorSpace, rgb: [f64; 3]) -> Option<[f64; 3]> {
    let [r, g, b] = rgb;
    // 在背景執行緒呼叫時沒有外層 autorelease pool，自己包一層避免物件滯留。
    autoreleasepool(|_| {
        let color: Retained<NSColor> = match space {
            ColorSpace::Srgb => NSColor::colorWithSRGBRed_green_blue_alpha(r, g, b, 1.0),
            ColorSpace::DisplayP3 => NSColor::colorWithDisplayP3Red_green_blue_alpha(r, g, b, 1.0),
            ColorSpace::Calibrated => NSColor::colorWithCalibratedRed_green_blue_alpha(r, g, b, 1.0),
        };
        let converted = color.colorUsingColorSpace(&NSColorSpace::sRGBColorSpace())?;
        let out = [converted.redComponent(), converted.greenComponent(), converted.blueComponent()];
        Some(out.map(|v| v.clamp(0.0, 1.0)))
    })
}

/// Display P3 → sRGB 的純數學版本：兩者白點（D65）與轉換曲線相同，只差原色，
/// 所以是「解 gamma → 線性 3×3 矩陣 → 夾限 → 套 gamma」。超出 sRGB 色域的部分直接夾限。
pub fn p3_to_srgb(rgb: [f64; 3]) -> [f64; 3] {
    const P3_TO_SRGB: [[f64; 3]; 3] = [
        [1.224_940_2, -0.224_940_2, 0.0],
        [-0.042_056_9, 1.042_056_9, 0.0],
        [-0.019_637_6, -0.078_636_1, 1.098_273_6],
    ];
    let linear = rgb.map(srgb_decode);
    P3_TO_SRGB.map(|row| {
        let mixed = row[0] * linear[0] + row[1] * linear[1] + row[2] * linear[2];
        srgb_encode(mixed.clamp(0.0, 1.0))
    })
}

fn srgb_decode(v: f64) -> f64 {
    if v <= 0.040_45 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

fn srgb_encode(v: f64) -> f64 {
    if v <= 0.003_130_8 {
        v * 12.92
    } else {
        1.055 * v.powf(1.0 / 2.4) - 0.055
    }
}
