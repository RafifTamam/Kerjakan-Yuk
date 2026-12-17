//! Titik masuk library Kerjakan Yuk.

mod commands;
mod diag;
mod history;
mod model;
mod prefs;
mod runtime;
mod scheduler;
mod state;
mod store;
mod tray;
mod window;

use std::sync::atomic::Ordering;

use tauri::{Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_notification::NotificationExt;

pub fn run() {
    tauri::Builder::default()
        // Plugin single-instance HARUS didaftarkan pertama (didokumentasikan
        // oleh plugin): menjalankan aplikasi dua kali hanya memunculkan
        // jendela yang sudah ada (PRD bagian 7).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Klik toast ditangani penuh di sisi Rust: handler terdaftar sejak
            // setup, sehingga plugin memakai jalur terlacak dan aksi "tap"
            // dilaporkan ke sini tanpa bergantung pada listener webview
            // (PRD F-11/F-12).
            let notification_app = app.handle().clone();
            app.notification().on_action(move |performed| {
                let action = performed.action_id();
                diag::action_received(action);
                if action == "tap" {
                    tray::show_main_window(&notification_app);
                    let _ = notification_app.emit("open-reminder-panel", ());
                }
            })?;

            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|error| format!("Folder data aplikasi tidak tersedia: {error}"))?;
            std::fs::create_dir_all(&data_dir)?;
            app.manage(state::AppState::new(data_dir));

            // Pembersihan History yang sudah kedaluwarsa saat aplikasi mulai
            // (PRD F-20), dilewati bila data sedang bermasalah.
            purge_history_on_startup(app.handle());

            tray::build_tray(app.handle())?;

            let window = app
                .get_webview_window("main")
                .ok_or("Jendela utama tidak ditemukan")?;
            let prefs = app.state::<state::AppState>().lock().prefs.clone();
            window::restore_and_show(&window, &prefs)?;
            window::spawn_bounds_saver(app.handle());

            init_autostart(app.handle());

            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                runtime::scheduler_loop(handle).await;
            });
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                let state = window.app_handle().state::<state::AppState>();
                if !state.quitting.load(Ordering::SeqCst) {
                    // Tombol X menyembunyikan jendela ke tray; proses tetap
                    // berjalan agar pengingat tidak terlewat (PRD bagian 7).
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            WindowEvent::Focused(true) => {
                // Saat jendela difokuskan, periksa pengingat yang mungkin
                // terlewat selama sistem tidur.
                let state = window.app_handle().state::<state::AppState>();
                state.ready.notify_one();
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::purge_old_history,
            commands::add_task,
            commands::update_task,
            commands::complete_task,
            commands::restore_task,
            commands::delete_task,
            commands::undo_delete,
            commands::snooze_reminder,
            commands::set_theme,
            commands::export_tasks,
            commands::preview_import,
            commands::apply_import,
            commands::resolve_data_problem,
            commands::open_data_folder,
            commands::frontend_ready,
            commands::data_dir_path,
        ])
        .build(tauri::generate_context!())
        .expect("gagal membangun aplikasi Kerjakan Yuk")
        .run(|app, event| {
            if let RunEvent::ExitRequested { .. } = event {
                // Simpan posisi/ukuran terakhir sebelum proses berakhir.
                window::flush_bounds(app);
            }
        });
}

/// Pembersihan History yang sudah berumur tujuh hari saat aplikasi mulai
/// (PRD F-20). Dilewati bila data sedang bermasalah agar berkas rusak tidak
/// pernah ditulis ulang tanpa persetujuan pengguna.
fn purge_history_on_startup(app: &tauri::AppHandle) {
    let state = app.state::<state::AppState>();
    let mut data = state.lock();
    if data.data_problem.is_some() {
        return;
    }
    let now = chrono::Local::now();
    let mut tasks = data.tasks.clone();
    if history::purge_old_history(&mut tasks, now) == 0 {
        return;
    }
    let runtime_state = data.runtime.clone();
    if let Err(error) = state::persist_tasks_and_runtime(&state, &mut data, tasks, runtime_state) {
        eprintln!("Tidak dapat membersihkan History lama: {error}");
    }
}

fn init_autostart(app: &tauri::AppHandle) {
    use tauri_plugin_autostart::ManagerExt;

    let state = app.state::<state::AppState>();
    let initialized = {
        let data = state.lock();
        data.prefs.autostart_initialized
    };

    let manager = app.autolaunch();
    let enabled = manager.is_enabled().unwrap_or(false);

    // Pulihkan entri bila hilang — mis. penghapusan oleh uninstaller (hook NSIS)
    // lalu aplikasi dipasang ulang dengan data lama tetap tersimpan. Penonaktifan
    // lewat Task Manager tidak menghapus nilai Run, jadi tidak dilawan di sini.
    if !enabled {
        if let Err(error) = manager.enable() {
            // Tidak menandai berhasil: akan dicoba lagi pada peluncuran berikutnya.
            eprintln!("Tidak dapat mengaktifkan autostart: {error}");
            return;
        }
    }

    if !initialized {
        let mut data = state.lock();
        let mut new_prefs = data.prefs.clone();
        new_prefs.autostart_initialized = true;
        if let Err(error) = state::persist_prefs(&state, &mut data, new_prefs) {
            eprintln!("Tidak dapat menyimpan preferensi autostart: {error}");
        }
    }
}
