//! Preferensi aplikasi (tema, posisi/ukuran jendela, status autostart).
//!
//! Disimpan terpisah dari data tugas sehingga ekspor/impor tidak menyentuhnya
//! (PRD F-18 & bagian 12).

use serde::{Deserialize, Serialize};
use std::path::Path;

use crate::store;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemePreference {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl WindowBounds {
    /// Batas kewajaran ukuran; koordinat negatif tetap boleh (monitor kiri atas).
    pub fn is_sane(&self) -> bool {
        self.width >= 200
            && self.width <= 20_000
            && self.height >= 200
            && self.height <= 20_000
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prefs {
    #[serde(default)]
    pub theme: ThemePreference,
    #[serde(default)]
    pub window: Option<WindowBounds>,
    #[serde(default)]
    pub autostart_initialized: bool,
}

/// Memuat preferensi. Berkas rusak atau nilai tidak wajar dicadangkan
/// (rename) lalu diganti default — preferensi bukan data pengguna utama, dan
/// berkas lama tidak pernah ditimpa diam-diam.
pub fn load(dir: &Path) -> Prefs {
    let path = dir.join("prefs.json");
    match store::read_optional::<Prefs>(&path) {
        Ok(Some(prefs)) if prefs.window.map(|b| b.is_sane()).unwrap_or(true) => prefs,
        Ok(None) => Prefs::default(),
        Ok(Some(_)) | Err(_) => {
            let backup = dir.join(format!("prefs.corrupt-{}.json", crate::store::timestamp_compact()));
            let _ = std::fs::rename(&path, &backup);
            Prefs::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounds_tidak_wajar_ditolak() {
        assert!(WindowBounds { x: 0, y: 0, width: 360, height: 560 }.is_sane());
        assert!(WindowBounds { x: -1200, y: 30, width: 360, height: 560 }.is_sane());
        assert!(!WindowBounds { x: 0, y: 0, width: 50, height: 560 }.is_sane());
        assert!(!WindowBounds { x: 0, y: 0, width: 360, height: 99_999 }.is_sane());
    }

    #[test]
    fn prefs_default_mengikuti_windows() {
        assert_eq!(Prefs::default().theme, ThemePreference::System);
        assert!(Prefs::default().window.is_none());
    }
}
