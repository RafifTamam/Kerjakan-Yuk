//! Penempatan jendela dan penyimpanan posisi/ukuran (PRD bagian 7 & F-21).
//!
//! Jendela dibuat dalam keadaan tersembunyi (visible: false pada konfigurasi),
//! diposisikan di sini, baru ditampilkan. Posisi/ukuran disimpan dengan jeda
//! (debounce) agar menyeret jendela tidak menulis berkas berkali-kali.

use std::time::Duration as StdDuration;

use serde::Serialize;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent};

use crate::prefs::{Prefs, WindowBounds};
use crate::state::{persist_prefs, AppState};

/// Persegi sederhana (koordinat fisik) agar logika visibilitas dapat diuji
/// tanpa Tauri.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct RectI {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// Luas irisan minimum yang dianggap "masih terlihat" (80x40 piksel).
pub const MIN_VISIBLE_AREA: i64 = 80 * 40;

pub fn intersection_area(a: RectI, b: RectI) -> i64 {
    let left = a.x.max(b.x);
    let top = a.y.max(b.y);
    let right = (a.x + a.width).min(b.x + b.width);
    let bottom = (a.y + a.height).min(b.y + b.height);
    let width = (right - left).max(0) as i64;
    let height = (bottom - top).max(0) as i64;
    width * height
}

/// True bila jendela masih cukup terlihat pada salah satu monitor.
pub fn is_visible_on_any(window: RectI, monitors: &[RectI]) -> bool {
    monitors
        .iter()
        .any(|monitor| intersection_area(window, *monitor) >= MIN_VISIBLE_AREA)
}

fn work_areas(window: &WebviewWindow) -> Vec<RectI> {
    window
        .available_monitors()
        .map(|monitors| {
            monitors
                .iter()
                .map(|monitor| {
                    let area = monitor.work_area();
                    RectI {
                        x: area.position.x,
                        y: area.position.y,
                        width: area.size.width as i32,
                        height: area.size.height as i32,
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Mengembalikan jendela ke posisi tersimpan (bila masih masuk akal), atau
/// menempatkannya di kanan atas monitor utama.
pub fn restore_and_show(window: &WebviewWindow, prefs: &Prefs) -> tauri::Result<()> {
    let target = prefs
        .window
        .filter(|bounds| bounds.is_sane())
        .filter(|bounds| {
            let areas = work_areas(window);
            if areas.is_empty() {
                // Tidak dapat memeriksa (jarang terjadi): tetap pakai asalkan wajar.
                return true;
            }
            let candidate = RectI {
                x: bounds.x,
                y: bounds.y,
                width: bounds.width as i32,
                height: bounds.height as i32,
            };
            is_visible_on_any(candidate, &areas)
        });

    match target {
        Some(bounds) => {
            // `bounds` memuat ukuran DALAM (klien) + posisi LUAR jendela:
            // `set_size` Tauri menulis ukuran dalam (tauri-runtime-wry:
            // WindowMessage::SetSize -> set_inner_size) dan `set_position`
            // menulis posisi luar (set_outer_position), sehingga siklus
            // simpan -> pulih menghasilkan geometri yang sama persis.
            let _ = window.set_size(PhysicalSize::new(bounds.width, bounds.height));
            let _ = window.set_position(PhysicalPosition::new(bounds.x, bounds.y));
        }
        None => place_top_right(window)?,
    }

    window.show()?;
    window.set_focus()?;
    Ok(())
}

/// Menempatkan jendela di sudut kanan atas area kerja monitor utama.
pub fn place_top_right(window: &WebviewWindow) -> tauri::Result<()> {
    let Some(monitor) = window.primary_monitor()? else {
        return Ok(());
    };
    let area = monitor.work_area();
    let margin = (16.0 * monitor.scale_factor()).round() as i32;
    let size = window.outer_size()?;
    let x = area.position.x + area.size.width as i32 - size.width as i32 - margin;
    let y = area.position.y + margin;
    window.set_position(PhysicalPosition::new(x.max(area.position.x), y))?;
    Ok(())
}

fn current_bounds(window: &WebviewWindow) -> Option<WindowBounds> {
    let position = window.outer_position().ok()?;
    // Ukuran DALAM (klien), bukan outer: pada pemulihan `set_size` menulis
    // ukuran klien (tauri-runtime-wry: WindowMessage::SetSize ->
    // set_inner_size). Menyimpan outer akan membuat jendela bertambah tebal
    // bingkai pada setiap siklus pulih -> simpan.
    let size = window.inner_size().ok()?;
    let bounds = WindowBounds {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    };
    bounds.is_sane().then_some(bounds)
}

fn save_bounds(app: &AppHandle, bounds: WindowBounds) {
    let state = app.state::<AppState>();
    let mut data = state.lock();
    let mut new_prefs = data.prefs.clone();
    new_prefs.window = Some(bounds);
    if let Err(error) = persist_prefs(&state, &mut data, new_prefs) {
        eprintln!("Tidak dapat menyimpan posisi jendela: {error}");
    }
}

/// Menyimpan posisi/ukuran jendela saat ini tanpa debounce (dipakai saat keluar).
pub fn flush_bounds(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if let Some(bounds) = current_bounds(&window) {
            save_bounds(app, bounds);
        }
    }
}

/// Mendaftarkan penyimpan posisi/ukuran dengan debounce 400 ms.
pub fn spawn_bounds_saver(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let (sender, mut receiver) = tokio::sync::mpsc::channel::<WindowBounds>(8);
    let window_for_events = window.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
            if let Some(bounds) = current_bounds(&window_for_events) {
                let _ = sender.try_send(bounds);
            }
        }
    });

    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(first) = receiver.recv().await {
            let mut latest = first;
            // Gabungkan perubahan yang datang beruntun (menyeret/mengubah ukuran).
            loop {
                match tokio::time::timeout(StdDuration::from_millis(400), receiver.recv()).await {
                    Ok(Some(next)) => latest = next,
                    _ => break,
                }
            }
            save_bounds(&app, latest);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: i32, y: i32, width: i32, height: i32) -> RectI {
        RectI {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn irisan_dihitung_dengan_benar() {
        assert_eq!(
            intersection_area(rect(0, 0, 100, 100), rect(50, 50, 100, 100)),
            50 * 50
        );
        assert_eq!(
            intersection_area(rect(0, 0, 100, 100), rect(200, 200, 100, 100)),
            0
        );
        assert_eq!(
            intersection_area(rect(0, 0, 100, 100), rect(0, 0, 100, 100)),
            100 * 100
        );
    }

    #[test]
    fn jendela_sepenuhnya_di_luar_monitor_tidak_dianggap_terlihat() {
        let monitors = [rect(0, 0, 1920, 1040)];
        assert!(!is_visible_on_any(rect(2500, 0, 360, 560), &monitors));
        assert!(!is_visible_on_any(rect(-500, 0, 360, 560), &monitors));
    }

    #[test]
    fn jendela_sebagian_kecil_terlihat_negatif_konfigurasi_berubah() {
        let monitors = [rect(0, 0, 1920, 1040)];
        // Hanya 20x20 piksel yang terlihat → tidak dianggap valid.
        assert!(!is_visible_on_any(rect(-340, -540, 360, 560), &monitors));
    }

    #[test]
    fn jendela_dengan_bagian_wajar_terlihat_dianggap_valid() {
        let monitors = [rect(0, 0, 1920, 1040)];
        assert!(is_visible_on_any(rect(1600, 20, 360, 560), &monitors));
        // Menjorok ke luar kanan tetapi masih tersisa 100x560.
        assert!(is_visible_on_any(rect(1820, 0, 360, 560), &monitors));
    }

    #[test]
    fn monitor_kedua_diperhitungkan() {
        let monitors = [rect(0, 0, 1920, 1040), rect(1920, 0, 1920, 1040)];
        assert!(is_visible_on_any(rect(2400, 100, 360, 560), &monitors));
    }
}
