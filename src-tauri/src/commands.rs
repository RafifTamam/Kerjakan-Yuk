//! Seluruh perintah IPC yang dipanggil UI.
//!
//! Prinsip: setiap perintah memvalidasi masukannya, menulis ke disk secara
//! atomik SEBELUM menyatakan berhasil, lalu mengembalikan snapshot baru ke UI.
//! Tidak ada perintah yang membaca berkas impor dua kali dengan cara berbeda —
//! validasi lengkap terjadi sebelum data apa pun diubah (PRD F-19).

use std::path::PathBuf;

use chrono::{Local, SecondsFormat};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

use crate::history::purge_old_history as purge_expired_history;
use crate::model::{now_rfc3339, parse_calendar_date, Task, TaskStatus, MAX_TITLE_LENGTH};
use crate::prefs::ThemePreference;
use crate::runtime::{self, SchedulerRuntime};
use crate::scheduler;
use crate::state::{
    build_snapshot, persist_prefs, persist_tasks_and_runtime, AppSnapshot, AppState,
};
use crate::store::{self, ExportFile, SCHEMA_VERSION};

/// Ringkasan berkas impor yang sudah tervalidasi penuh (belum diterapkan).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub active_count: usize,
    pub history_count: usize,
}

fn snapshot_now(state: &AppState) -> AppSnapshot {
    let now = Local::now();
    let data = state.lock();
    build_snapshot(&data, now)
}

fn emit_snapshot(app: &AppHandle, state: &AppState) -> AppSnapshot {
    let snapshot = snapshot_now(state);
    let _ = app.emit("state-changed", snapshot.clone());
    snapshot
}

fn validate_title(title: &str) -> Result<String, String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err("Nama tugas tidak boleh kosong.".into());
    }
    if trimmed.chars().count() > MAX_TITLE_LENGTH {
        return Err(format!("Nama tugas maksimal {MAX_TITLE_LENGTH} karakter."));
    }
    Ok(trimmed.to_string())
}

fn validate_due_date(due_date: &Option<String>) -> Result<(), String> {
    if let Some(value) = due_date {
        if parse_calendar_date(value).is_none() {
            return Err("Format tenggat tidak valid (diharapkan YYYY-MM-DD).".into());
        }
    }
    Ok(())
}

fn ensure_no_data_problem(data: &crate::state::AppData, action: &str) -> Result<(), String> {
    if data.data_problem.is_some() {
        return Err(format!(
            "Data tugas sedang bermasalah sehingga {action} tidak dapat dilakukan. Selesaikan masalah data terlebih dahulu."
        ));
    }
    Ok(())
}

/// Membaca dan memvalidasi berkas impor tanpa mengubah apa pun.
fn load_import_tasks(path: &str) -> Result<Vec<Task>, String> {
    let target = PathBuf::from(path);
    let metadata = std::fs::metadata(&target)
        .map_err(|_| "Berkas impor tidak ditemukan atau tidak dapat dibaca.".to_string())?;
    if metadata.len() > store::MAX_IMPORT_BYTES {
        return Err("Berkas impor terlalu besar (maksimum 8 MB).".into());
    }
    let content = std::fs::read_to_string(&target)
        .map_err(|_| "Berkas impor tidak dapat dibaca sebagai teks UTF-8.".to_string())?;
    store::parse_import(&content)
}

// ---------- Pembacaan ----------

#[tauri::command]
pub fn get_snapshot(state: State<'_, AppState>) -> AppSnapshot {
    snapshot_now(&state)
}

/// Membersihkan History yang sudah mencapai tujuh hari tanpa menulis ulang
/// `tasks.json` bila tidak ada tugas yang benar-benar terhapus (PRD F-20).
fn purge_history_if_needed(
    state: &AppState,
    data: &mut crate::state::AppData,
) -> Result<usize, String> {
    if data.data_problem.is_some() {
        return Ok(0);
    }
    let now = Local::now();
    let mut tasks = data.tasks.clone();
    let removed = purge_expired_history(&mut tasks, now);
    if removed == 0 {
        return Ok(0);
    }
    let runtime_state = data.runtime.clone();
    persist_tasks_and_runtime(state, data, tasks, runtime_state)?;
    Ok(removed)
}

/// Dipanggil sebelum tampilan History ditampilkan agar sesi yang sudah
/// berjalan lama tetap membersihkan item kedaluwarsa (PRD F-20).
#[tauri::command]
pub fn purge_old_history(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppSnapshot, String> {
    {
        let mut data = state.lock();
        purge_history_if_needed(&state, &mut data)?;
    }
    Ok(emit_snapshot(&app, &state))
}

// ---------- Mutasi tugas ----------

#[tauri::command]
pub fn add_task(
    app: AppHandle,
    state: State<'_, AppState>,
    title: String,
    due_date: Option<String>,
) -> Result<AppSnapshot, String> {
    let title = validate_title(&title)?;
    validate_due_date(&due_date)?;

    let mut data = state.lock();
    ensure_no_data_problem(&data, "menambah tugas")?;

    let now = Local::now();
    let task = Task {
        id: Uuid::new_v4().to_string(),
        title,
        due_date,
        created_at: now_rfc3339(),
        completed_at: None,
        status: TaskStatus::Active,
    };

    let mut tasks = data.tasks.clone();
    tasks.push(task.clone());
    let mut runtime_state = data.runtime.clone();
    runtime::recompute_for_task(&mut runtime_state, &task, now);
    persist_tasks_and_runtime(&state, &mut data, tasks, runtime_state)?;
    drop(data);

    runtime::wake(&app);
    Ok(emit_snapshot(&app, &state))
}

#[tauri::command]
pub fn update_task(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    title: String,
    due_date: Option<String>,
) -> Result<AppSnapshot, String> {
    let title = validate_title(&title)?;
    validate_due_date(&due_date)?;

    let mut data = state.lock();
    ensure_no_data_problem(&data, "mengubah tugas")?;

    let Some(index) = data.tasks.iter().position(|task| task.id == id) else {
        return Err("Tugas tidak ditemukan.".into());
    };
    if !data.tasks[index].is_active() {
        return Err("Tugas yang sudah selesai tidak dapat diubah dari daftar aktif.".into());
    }

    let now = Local::now();
    let previous_due = data.tasks[index].due_date.clone();
    let mut tasks = data.tasks.clone();
    tasks[index].title = title;
    tasks[index].due_date = due_date;
    let due_changed = tasks[index].due_date != previous_due;

    let mut runtime_state = data.runtime.clone();
    if due_changed {
        // Tenggat berubah: pengingat lama dibatalkan dan dihitung ulang dari
        // waktu tindakan ini (PRD F-10). Item di panel ikut ditutup karena
        // jadwalnya sudah tidak berlaku.
        runtime_state.pending_panel.retain(|task_id| task_id != &id);
        runtime::recompute_for_task(&mut runtime_state, &tasks[index], now);
    }

    persist_tasks_and_runtime(&state, &mut data, tasks, runtime_state)?;
    drop(data);

    runtime::wake(&app);
    Ok(emit_snapshot(&app, &state))
}

#[tauri::command]
pub fn complete_task(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<AppSnapshot, String> {
    let mut data = state.lock();
    ensure_no_data_problem(&data, "menyelesaikan tugas")?;

    let Some(index) = data.tasks.iter().position(|task| task.id == id) else {
        return Err("Tugas tidak ditemukan.".into());
    };
    if !data.tasks[index].is_active() {
        return Err("Tugas ini sudah selesai.".into());
    }

    let now = Local::now();
    let mut tasks = data.tasks.clone();
    tasks[index].status = TaskStatus::Completed;
    tasks[index].completed_at =
        Some(now.to_rfc3339_opts(SecondsFormat::Millis, true));

    // Menyelesaikan tugas membatalkan seluruh pengingatnya (PRD bagian 10).
    let mut runtime_state = data.runtime.clone();
    runtime::clear_task_state(&mut runtime_state, &id);

    // Pembersihan History yang sudah berusia tujuh hari.
    purge_expired_history(&mut tasks, now);

    persist_tasks_and_runtime(&state, &mut data, tasks, runtime_state)?;
    drop(data);

    runtime::wake(&app);
    Ok(emit_snapshot(&app, &state))
}

#[tauri::command]
pub fn restore_task(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<AppSnapshot, String> {
    let mut data = state.lock();
    ensure_no_data_problem(&data, "memulihkan tugas")?;

    let Some(index) = data.tasks.iter().position(|task| task.id == id) else {
        return Err("Tugas tidak ditemukan.".into());
    };
    if data.tasks[index].is_active() {
        return Err("Tugas ini sudah berada di daftar aktif.".into());
    }

    let now = Local::now();
    let mut tasks = data.tasks.clone();
    tasks[index].status = TaskStatus::Active;
    tasks[index].completed_at = None;
    // Waktu pembuatan awal dipertahankan (PRD F-07).
    let task = tasks[index].clone();

    // Jadwal pengingat dihitung ulang dari waktu pemulihan (PRD F-07).
    let mut runtime_state = data.runtime.clone();
    runtime::recompute_for_task(&mut runtime_state, &task, now);

    persist_tasks_and_runtime(&state, &mut data, tasks, runtime_state)?;
    drop(data);

    runtime::wake(&app);
    Ok(emit_snapshot(&app, &state))
}

#[tauri::command]
pub fn delete_task(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<AppSnapshot, String> {
    let mut data = state.lock();
    ensure_no_data_problem(&data, "menghapus tugas")?;

    let Some(index) = data.tasks.iter().position(|task| task.id == id) else {
        return Err("Tugas tidak ditemukan.".into());
    };
    if !data.tasks[index].is_active() {
        return Err("Tugas History tidak dapat dihapus.".into());
    }

    let mut tasks = data.tasks.clone();
    tasks.remove(index);
    let mut runtime_state = data.runtime.clone();
    runtime::clear_task_state(&mut runtime_state, &id);

    persist_tasks_and_runtime(&state, &mut data, tasks, runtime_state)?;
    drop(data);

    runtime::wake(&app);
    Ok(emit_snapshot(&app, &state))
}

/// Mengembalikan tugas yang baru dihapus (jendela Undo 5 detik, PRD F-08).
#[tauri::command]
pub fn undo_delete(
    app: AppHandle,
    state: State<'_, AppState>,
    task: Task,
) -> Result<AppSnapshot, String> {
    task.validate().map_err(|reason| format!("Data tugas tidak valid: {reason}"))?;

    let mut data = state.lock();
    ensure_no_data_problem(&data, "mengurungkan penghapusan")?;
    if data.tasks.iter().any(|existing| existing.id == task.id) {
        return Err("Tugas ini sudah ada di daftar.".into());
    }

    let now = Local::now();
    let restored = Task {
        status: TaskStatus::Active,
        completed_at: None,
        ..task
    };

    let mut tasks = data.tasks.clone();
    tasks.push(restored.clone());
    let mut runtime_state = data.runtime.clone();
    runtime::recompute_for_task(&mut runtime_state, &restored, now);

    persist_tasks_and_runtime(&state, &mut data, tasks, runtime_state)?;
    drop(data);

    runtime::wake(&app);
    Ok(emit_snapshot(&app, &state))
}

// ---------- Pengingat ----------

#[tauri::command]
pub fn snooze_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    hours: i64,
) -> Result<AppSnapshot, String> {
    if !scheduler::SNOOZE_HOURS.contains(&hours) {
        return Err("Pilihan tunda tidak dikenal.".into());
    }

    let mut data = state.lock();
    ensure_no_data_problem(&data, "menunda pengingat")?;

    let Some(task) = data
        .tasks
        .iter()
        .find(|task| task.id == task_id && task.is_active())
        .cloned()
    else {
        return Err("Tugas tidak ditemukan.".into());
    };
    let Some(due) = task.due() else {
        return Err("Tugas tanpa tenggat tidak memiliki pengingat untuk ditunda.".into());
    };

    let now = Local::now();
    if !scheduler::can_snooze(due, &now, hours) {
        return Err("Waktu tunda akan melewati tenggat tugas, jadi tidak tersedia.".into());
    }

    let target = now + chrono::Duration::hours(hours);
    let mut runtime_state = data.runtime.clone();
    {
        let entry = runtime_state.task_states.entry(task_id.clone()).or_default();
        entry.next_at = Some(target.to_rfc3339_opts(SecondsFormat::Millis, true));
        entry.snooze_until = Some(target.to_rfc3339_opts(SecondsFormat::Millis, true));
    }
    runtime_state.pending_panel.retain(|id| id != &task_id);

    let tasks = data.tasks.clone();
    persist_tasks_and_runtime(&state, &mut data, tasks, runtime_state)?;
    drop(data);

    runtime::wake(&app);
    Ok(emit_snapshot(&app, &state))
}

// ---------- Preferensi ----------

#[tauri::command]
pub fn set_theme(
    app: AppHandle,
    state: State<'_, AppState>,
    theme: String,
) -> Result<AppSnapshot, String> {
    let preference = match theme.as_str() {
        "system" => ThemePreference::System,
        "light" => ThemePreference::Light,
        "dark" => ThemePreference::Dark,
        _ => return Err("Pilihan tema tidak dikenal.".into()),
    };

    let mut data = state.lock();
    let mut new_prefs = data.prefs.clone();
    if new_prefs.theme == preference {
        drop(data);
        return Ok(emit_snapshot(&app, &state));
    }
    new_prefs.theme = preference;
    persist_prefs(&state, &mut data, new_prefs)?;
    drop(data);
    Ok(emit_snapshot(&app, &state))
}

// ---------- Ekspor / impor ----------

#[tauri::command]
pub fn export_tasks(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let data = state.lock();
    ensure_no_data_problem(&data, "ekspor")?;

    let file = ExportFile {
        schema_version: SCHEMA_VERSION,
        exported_at: now_rfc3339(),
        tasks: data.tasks.clone(),
    };
    store::validate_tasks(&file.tasks).map_err(|error| error.to_string())?;

    let target = PathBuf::from(&path);
    let target = if target.extension().is_none() {
        target.with_extension("json")
    } else {
        target
    };
    store::write_atomic(&target, &file).map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn preview_import(path: String) -> Result<ImportPreview, String> {
    let tasks = load_import_tasks(&path)?;
    Ok(ImportPreview {
        active_count: tasks.iter().filter(|task| task.is_active()).count(),
        history_count: tasks.iter().filter(|task| !task.is_active()).count(),
    })
}

#[tauri::command]
pub fn apply_import(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<AppSnapshot, String> {
    // Validasi penuh sebelum menyentuh data apa pun. Penggantian bersifat
    // total (tanpa penggabungan) dan tidak menyentuh preferensi (PRD F-19).
    let mut imported = load_import_tasks(&path)?;

    let mut data = state.lock();
    ensure_no_data_problem(&data, "impor")?;

    let now = Local::now();
    purge_expired_history(&mut imported, now);

    let mut runtime_state = SchedulerRuntime::default();
    for task in imported.iter().filter(|task| task.is_active()) {
        runtime::recompute_for_task(&mut runtime_state, task, now);
    }

    persist_tasks_and_runtime(&state, &mut data, imported, runtime_state)?;
    drop(data);

    runtime::wake(&app);
    Ok(emit_snapshot(&app, &state))
}

// ---------- Pemulihan data ----------

/// Mencadangkan berkas tugas yang rusak (rename) lalu memulai dengan daftar
/// kosong. Hanya dijalankan setelah pengguna menyetujui secara eksplisit.
#[tauri::command]
pub fn resolve_data_problem(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppSnapshot, String> {
    let mut data = state.lock();
    let Some(problem) = data.data_problem.clone() else {
        drop(data);
        return Ok(emit_snapshot(&app, &state));
    };

    let source = PathBuf::from(&problem.file_path);
    if source.exists() {
        let parent = source
            .parent()
            .ok_or_else(|| "Folder data tidak ditemukan.".to_string())?;
        let backup = parent.join(format!("tasks.corrupt-{}.json", store::timestamp_compact()));
        std::fs::rename(&source, &backup)
            .map_err(|error| format!("Gagal mencadangkan berkas rusak: {error}"))?;
    }

    let tasks = Vec::new();
    let runtime_state = SchedulerRuntime::default();
    persist_tasks_and_runtime(&state, &mut data, tasks, runtime_state)?;
    data.data_problem = None;
    drop(data);

    Ok(emit_snapshot(&app, &state))
}

#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn open_data_folder(state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.data_dir.clone();
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("Folder data tidak dapat dibuat: {error}"))?;
    std::process::Command::new("explorer.exe")
        .arg(&dir)
        .spawn()
        .map_err(|error| format!("Folder data tidak dapat dibuka: {error}"))?;
    Ok(())
}

/// Dipanggil frontend setelah listener aktivasi notifikasi terpasang;
/// scheduler baru boleh mengirim toast setelah ini.
#[tauri::command]
pub fn frontend_ready(state: State<'_, AppState>) {
    state.ready.notify_one();
}

/// Menyediakan path folder data untuk debugging/diagnostik (dipakai uji manual).
#[tauri::command]
pub fn data_dir_path(state: State<'_, AppState>) -> String {
    state.data_dir.display().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "kerjakan-yuk-commands-{name}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn valid_task(id: &str, status: TaskStatus, completed_at: Option<String>) -> Task {
        Task {
            id: id.into(),
            title: "Tugas uji".into(),
            due_date: None,
            created_at: "2026-10-01T00:00:00.000Z".into(),
            completed_at,
            status,
        }
    }

    fn timestamp_days_ago(days: i64) -> String {
        (Local::now() - Duration::days(days)).to_rfc3339_opts(SecondsFormat::Millis, true)
    }

    #[test]
    fn pembersihan_history_tidak_menulis_ulang_tanpa_item_kedaluwarsa() {
        let dir = temp_dir("tanpa-kedaluwarsa");
        let tasks = vec![
            valid_task("aktif", TaskStatus::Active, None),
            valid_task("baru", TaskStatus::Completed, Some(timestamp_days_ago(1))),
        ];
        let raw = serde_json::to_string(&serde_json::json!({
            "schemaVersion": SCHEMA_VERSION,
            "tasks": tasks,
        }))
        .unwrap();
        let path = store::tasks_file_path(&dir);
        std::fs::write(&path, &raw).unwrap();

        let state = AppState::new(dir.clone());
        {
            let mut data = state.lock();
            assert_eq!(purge_history_if_needed(&state, &mut data).unwrap(), 0);
            assert_eq!(data.tasks.len(), 2);
        }
        assert_eq!(std::fs::read_to_string(&path).unwrap(), raw);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pembersihan_history_menghapus_item_kedaluwarsa_dari_penyimpanan() {
        let dir = temp_dir("ada-kedaluwarsa");
        let tasks = vec![
            valid_task("aktif", TaskStatus::Active, None),
            valid_task("lama", TaskStatus::Completed, Some(timestamp_days_ago(8))),
        ];
        let raw = serde_json::to_string(&serde_json::json!({
            "schemaVersion": SCHEMA_VERSION,
            "tasks": tasks,
        }))
        .unwrap();
        std::fs::write(store::tasks_file_path(&dir), raw).unwrap();

        let state = AppState::new(dir.clone());
        {
            let mut data = state.lock();
            assert_eq!(purge_history_if_needed(&state, &mut data).unwrap(), 1);
            assert_eq!(data.tasks.len(), 1);
            assert_eq!(data.tasks[0].id, "aktif");
        }
        let saved = crate::state::load_app_data(&dir);
        assert_eq!(saved.tasks.len(), 1);
        assert_eq!(saved.tasks[0].id, "aktif");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
