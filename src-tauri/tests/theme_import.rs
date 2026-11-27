use std::path::{Path, PathBuf};

use cue_lib::theme_import::{
    native_to_srgb, p3_to_srgb, parse_itermcolors, to_srgb, ColorSpace, Hex, ImportError, MAX_FILE_BYTES,
};
use plist::{Dictionary, Value};
use tempfile::TempDir;

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures").join(name)
}

/// 讀入 fixture、交給 `edit` 修改後寫到暫存目錄，回傳新檔路徑。
fn edited_fixture(dir: &TempDir, name: &str, edit: impl FnOnce(&mut Dictionary)) -> PathBuf {
    let mut value = Value::from_file(fixture(name)).expect("fixture 應可解析");
    edit(value.as_dictionary_mut().expect("最上層應為字典"));
    let path = dir.path().join(name);
    value.to_file_xml(&path).expect("應可寫入暫存檔");
    path
}

fn color_mut<'a>(dict: &'a mut Dictionary, key: &str) -> &'a mut Dictionary {
    dict.get_mut(key).and_then(Value::as_dictionary_mut).expect("顏色鍵應存在")
}

fn assert_close(actual: [f64; 3], expected: [f64; 3], tolerance: f64) {
    for (a, e) in actual.iter().zip(expected) {
        assert!((a - e).abs() <= tolerance, "實際 {actual:?}，預期 {expected:?}");
    }
}

fn hexes(values: &[&str]) -> Vec<Hex> {
    values.iter().map(|v| Hex::try_from(v.to_string()).unwrap()).collect()
}

#[test]
fn srgb_values_are_kept_as_is() {
    let palette = parse_itermcolors(&fixture("srgb.itermcolors")).unwrap();
    assert_eq!(palette.background.as_str(), "#282a36");
    assert_eq!(palette.foreground.as_str(), "#f8f8f2");
    let expected = hexes(&[
        "#21222c", "#ff5555", "#50fa7b", "#f1fa8c", "#bd93f9", "#ff79c6", "#8be9fd", "#f8f8f2", "#6272a4", "#ff6e6e",
        "#69ff94", "#ffffa5", "#d6acff", "#ff92df", "#a4ffff", "#ffffff",
    ]);
    assert_eq!(palette.ansi.to_vec(), expected);
}

#[test]
fn p3_pure_red_lands_on_srgb_gamut_edge() {
    let math = p3_to_srgb([1.0, 0.0, 0.0]);
    assert_close(math, [1.0, 0.0, 0.0], 1e-9);
    let native = native_to_srgb(ColorSpace::DisplayP3, [1.0, 0.0, 0.0]).expect("系統應能轉換 P3");
    assert_close(native, [1.0, 0.0, 0.0], 0.02);

    let palette = parse_itermcolors(&fixture("p3.itermcolors")).unwrap();
    assert_eq!(palette.ansi[1].as_str(), "#ff0000");
}

#[test]
fn p3_native_conversion_matches_math_version() {
    let samples = [[0.5, 0.5, 0.5], [0.9, 0.2, 0.1], [0.1, 0.6, 0.3], [0.2, 0.3, 0.8], [1.0, 1.0, 1.0], [0.0, 0.0, 0.0]];
    for rgb in samples {
        let native = native_to_srgb(ColorSpace::DisplayP3, rgb).expect("系統應能轉換 P3");
        assert_close(native, p3_to_srgb(rgb), 0.01);
    }
}

#[test]
fn p3_file_is_converted_not_copied() {
    let palette = parse_itermcolors(&fixture("p3.itermcolors")).unwrap();
    // 灰階在兩個空間相同；P3 的中間飽和色轉成 sRGB 後會不同。
    assert_eq!(palette.background.as_str(), "#1c1c1c");
    assert_eq!(palette.ansi[7].as_str(), "#ffffff");
    assert_ne!(palette.ansi[9].as_str(), "#ff8080");
}

#[test]
fn missing_color_space_is_treated_as_calibrated() {
    let dir = TempDir::new().unwrap();
    let path = edited_fixture(&dir, "srgb.itermcolors", |dict| {
        color_mut(dict, "Ansi 1 Color").remove("Color Space");
    });
    let palette = parse_itermcolors(&path).unwrap();
    let rgb = [1.0, 85.0 / 255.0, 85.0 / 255.0];
    let calibrated = to_srgb(ColorSpace::Calibrated, rgb).unwrap();
    assert_eq!(palette.ansi[1], Hex::from_unit_rgb(calibrated));
    assert_ne!(palette.ansi[1].as_str(), "#ff5555");
}

#[test]
fn integer_components_are_accepted() {
    let dir = TempDir::new().unwrap();
    let path = edited_fixture(&dir, "srgb.itermcolors", |dict| {
        color_mut(dict, "Ansi 15 Color").insert("Red Component".into(), Value::Integer(1.into()));
    });
    assert_eq!(parse_itermcolors(&path).unwrap().ansi[15].as_str(), "#ffffff");
}

#[test]
fn rejects_file_over_one_megabyte() {
    let dir = TempDir::new().unwrap();
    let path = dir.path().join("huge.itermcolors");
    std::fs::write(&path, vec![b' '; MAX_FILE_BYTES as usize + 1]).unwrap();
    assert_eq!(parse_itermcolors(&path), Err(ImportError::TooLarge));
}

#[test]
fn rejects_component_out_of_range() {
    let dir = TempDir::new().unwrap();
    let path = edited_fixture(&dir, "srgb.itermcolors", |dict| {
        color_mut(dict, "Foreground Color").insert("Green Component".into(), Value::Real(1.5));
    });
    let err = parse_itermcolors(&path).unwrap_err();
    assert_eq!(err, ImportError::ComponentOutOfRange("Foreground Color".into(), "Green Component"));
    assert_eq!(err.to_string(), "「Foreground Color」的「Green Component」必須介於 0 到 1");
}

#[test]
fn rejects_missing_ansi_color() {
    let dir = TempDir::new().unwrap();
    let path = edited_fixture(&dir, "srgb.itermcolors", |dict| {
        dict.remove("Ansi 5 Color");
    });
    let err = parse_itermcolors(&path).unwrap_err();
    assert_eq!(err, ImportError::MissingColor("Ansi 5 Color".into()));
    assert_eq!(err.to_string(), "配色檔缺少「Ansi 5 Color」");
}

#[test]
fn rejects_non_numeric_component() {
    let dir = TempDir::new().unwrap();
    let path = edited_fixture(&dir, "srgb.itermcolors", |dict| {
        color_mut(dict, "Background Color").insert("Blue Component".into(), Value::String("0.5".into()));
    });
    assert_eq!(
        parse_itermcolors(&path),
        Err(ImportError::InvalidComponent("Background Color".into(), "Blue Component"))
    );
}

#[test]
fn rejects_non_plist_and_directory() {
    let dir = TempDir::new().unwrap();
    let path = dir.path().join("broken.itermcolors");
    std::fs::write(&path, "not a plist").unwrap();
    assert_eq!(parse_itermcolors(&path), Err(ImportError::NotPlist));
    assert_eq!(parse_itermcolors(dir.path()), Err(ImportError::NotAFile));
}

#[test]
fn hex_rejects_malformed_values() {
    assert!(Hex::try_from("#ABCDEF".to_string()).is_ok_and(|h| h.as_str() == "#abcdef"));
    for bad in ["abcdef", "#abc", "#abcdeg", "#abcdef0", ""] {
        assert!(Hex::try_from(bad.to_string()).is_err(), "{bad}");
    }
}
