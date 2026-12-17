//! Keadaan aplikasi di memori dan penyusunan snapshot untuk UI.
//!
//! `AppData` adalah satu-satunya salinan yang dianggap benar saat aplikasi
//! berjalan; setiap perubahan selalu ditulis dahulu ke berkas (atomik, dengan
//! validasi) sebelum dianggap berhasil, sehingga memori dan berkas tidak
//! pernah berbeda keadaan.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, MutexGuard};

use chrono::{DateTime, Local};
use serde::Serialize;
use tokio::sync::Notify;

use crate::model::Task;
use crate::prefs::{self, Prefs, ThemePreference};
use crate::runtime::SchedulerRuntime;
use crate::scheduler;
use crate::store::{self, TasksFile, SCHEMA_VERSION};

/// Masalah data yang perlu ditindaklanjuti pengguna (mis. tasks.json rusak).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataProblem {
    pub kind: String,
    pub message: String,
    pub file_path: String,
}

pub struct AppData {
    pub tasks: Vec<Task>,
    pub runtime: SchedulerRuntime,
    pub prefs: Prefs,
    pub data_problem: Option<DataProblem>,
}

pub struct AppState {
    pub data: Mutex<AppData>,
    pub data_dir: PathBuf,
    /// Sinyal untuk membangunkan scheduler (perubahan data, fokus jendela,
    /// frontend siap).
    pub ready: Notify,
    /// True ketika pengguna memilih "Keluar"; menutup jendela dengan X tidak.
    pub quitting: AtomicBool,
}

impl AppState {
    pub fn new(data_dir: PathBuf) -> Self {
        let data = load_app_data(&data_dir);
        Self {
            data: Mutex::new(data),
            data_dir,
            ready: Notify::new(),
            quitting: AtomicBool::new(false),
        }
    }

    pub fn lock(&self) -> MutexGuard<'_, AppData> {
        self.data
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn tasks_path(&self) -> PathBuf {
        store::tasks_file_path(&self.data_dir)
    }

    pub fn runtime_path(&self) -> PathBuf {
        self.data_dir.join("scheduler.json")
    }

    pub fn prefs_path(&self) -> PathBuf {
        self.data_dir.join("prefs.json")
    }
}

/// Memuat seluruh keadaan awal dari disk.
///
/// Berkas tugas yang rusak TIDAK PERNAH ditimpa: kegagalan pembacaan hanya
/// menghasilkan `data_problem` dan daftar kosong di memori. Pengguna yang
/// memutuskan kapan berkas rusak dicadangkan (lihat perintah
/// `resolve_data_problem`).
pub fn load_app_data(dir: &Path) -> AppData {
    let tasks_path = store::tasks_file_path(dir);
    let (tasks, data_problem) = match store::read_optional::<TasksFile>(&tasks_path) {
        Ok(None) => (Vec::new(), None),
        Ok(Some(file)) => {
            if file.schema_version != SCHEMA_VERSION {
                (
                    Vec::new(),
                    Some(DataProblem {
                        kind: "read-failed".into(),
                        message: format!(
                            "Versi data {} tidak dikenal (diharapkan {}).",
                            file.schema_version, SCHEMA_VERSION
                        ),
                        file_path: tasks_path.display().to_string(),
                    }),
                )
            } else {
                match store::validate_tasks(&file.tasks) {
                    Ok(()) => (file.tasks, None),
                    Err(error) => (
                        Vec::new(),
                        Some(DataProblem {
                            kind: "tasks-corrupt".into(),
                            message: error.to_string(),
                            file_path: tasks_path.display().to_string(),
                        }),
                    ),
                }
            }
        }
        Err(error) => (
            Vec::new(),
            Some(DataProblem {
                kind: "tasks-corrupt".into(),
                message: error.to_string(),
                file_path: tasks_path.display().to_string(),
            }),
        ),
    };

    let runtime = store::read_optional::<SchedulerRuntime>(&dir.join("scheduler.json"))
        .ok()
        .flatten()
        .unwrap_or_default();

    AppData {
        tasks,
        runtime,
        prefs: prefs::load(dir),
        data_problem,
    }
}

/// Menyimpan daftar tugas dan keadaan runtime scheduler secara atomik.
///
/// Urutan penulisan: scheduler.json dahulu, baru tasks.json. Bila penulisan
/// kedua gagal, memori tetap memakai data lama dan entri runtime yatim
/// (untuk tugas yang tidak ada) akan diabaikan saat dimuat berikutnya.
pub fn persist_tasks_and_runtime(
    state: &AppState,
    data: &mut AppData,
    tasks: Vec<Task>,
    runtime: SchedulerRuntime,
) -> Result<(), String> {
    store::validate_tasks(&tasks).map_err(|error| error.to_string())?;
    store::write_atomic(&state.runtime_path(), &runtime).map_err(|error| error.to_string())?;
    let file = TasksFile {
        schema_version: SCHEMA_VERSION,
        tasks,
    };
    store::write_atomic(&state.tasks_path(), &file).map_err(|error| error.to_string())?;
    data.tasks = file.tasks;
    data.runtime = runtime;
    Ok(())
}

/// Menyimpan hanya keadaan runtime (dipakai scheduler saat mengirim pengingat).
pub fn persist_runtime(state: &AppState, runtime: &SchedulerRuntime) -> Result<(), String> {
    store::write_atomic(&state.runtime_path(), runtime).map_err(|error| error.to_string())
}

pub fn persist_prefs(state: &AppState, data: &mut AppData, new_prefs: Prefs) -> Result<(), String> {
    store::write_atomic(&state.prefs_path(), &new_prefs).map_err(|error| error.to_string())?;
    data.prefs = new_prefs;
    Ok(())
}

/// Satu item panel pengingat di dalam aplikasi.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderItem {
    pub task_id: String,
    pub title: String,
    pub due_date: Option<String>,
    pub overdue: bool,
    pub snooze_options: Vec<i64>,
}

/// Cuplikan keadaan yang dikirim ke UI.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub active_tasks: Vec<Task>,
    pub history_tasks: Vec<Task>,
    pub pending_reminders: Vec<ReminderItem>,
    pub theme: ThemePreference,
    pub data_problem: Option<DataProblem>,
    pub last_notify_error: Option<String>,
}

pub fn build_snapshot(data: &AppData, now: DateTime<Local>) -> AppSnapshot {
    let active_tasks: Vec<Task> = data
        .tasks
        .iter()
        .filter(|task| task.is_active())
        .cloned()
        .collect();
    let history_tasks: Vec<Task> = data
        .tasks
        .iter()
        .filter(|task| !task.is_active())
        .cloned()
        .collect();

    let today = now.date_naive();
    let pending_reminders = data
        .runtime
        .pending_panel
        .iter()
        .filter_map(|task_id| {
            let task = data
                .tasks
                .iter()
                .find(|task| &task.id == task_id && task.is_active())?;
            let due = task.due();
            let overdue = due.map(|due| due < today).unwrap_or(false);
            let snooze_options = if overdue {
                Vec::new()
            } else {
                scheduler::snooze_options(due, &now)
            };
            Some(ReminderItem {
                task_id: task.id.clone(),
                title: task.title.clone(),
                due_date: task.due_date.clone(),
                overdue,
                snooze_options,
            })
        })
        .collect();

    AppSnapshot {
        active_tasks,
        history_tasks,
        pending_reminders,
        theme: data.prefs.theme,
        data_problem: data.data_problem.clone(),
        last_notify_error: data.runtime.last_notify_error.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{now_rfc3339, TaskStatus};
    use crate::store::ExportFile;
    use chrono::Duration;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "kerjakan-yuk-state-{name}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_task(id: &str, due: Option<&str>) -> Task {
        Task {
            id: id.into(),
            title: format!("Tugas {id}"),
            due_date: due.map(str::to_string),
            created_at: "2026-10-18T02:00:00.000Z".into(),
            completed_at: None,
            status: TaskStatus::Active,
        }
    }

    fn persist(state: &AppState, tasks: Vec<Task>) {
        let mut data = state.lock();
        let runtime = data.runtime.clone();
        persist_tasks_and_runtime(state, &mut data, tasks, runtime).unwrap();
    }

    #[test]
    fn folder_kosong_memberi_keadaan_awal_bersih() {
        let dir = temp_dir("kosong");
        let data = load_app_data(&dir);
        assert!(data.tasks.is_empty());
        assert!(data.runtime.task_states.is_empty());
        assert!(data.data_problem.is_none());
        assert_eq!(data.prefs.theme, ThemePreference::System);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn tugas_rusak_dilaporkan_dan_berkas_tidak_ditimpa() {
        let dir = temp_dir("rusak");
        let path = store::tasks_file_path(&dir);
        std::fs::write(&path, "ini bukan json").unwrap();

        let data = load_app_data(&dir);
        assert!(data.tasks.is_empty());
        let problem = data.data_problem.expect("harus ada laporan masalah data");
        assert_eq!(problem.kind, "tasks-corrupt");

        // Berkas asli tidak boleh berubah sama sekali.
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "ini bukan json");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn alur_tambah_ubah_selesai_pulihkan_hapus_bertahan_di_disk() {
        let dir = temp_dir("alur");
        let state = AppState::new(dir.clone());

        // Tambah.
        persist(&state, vec![sample_task("a", Some("2026-10-20"))]);
        assert_eq!(load_app_data(&dir).tasks.len(), 1);

        // Ubah nama.
        {
            let mut tasks = load_app_data(&dir).tasks;
            tasks[0].title = "Nama baru".into();
            persist(&state, tasks);
        }
        let loaded = load_app_data(&dir);
        assert_eq!(loaded.tasks[0].title, "Nama baru");

        // Selesai.
        {
            let mut tasks = loaded.tasks;
            tasks[0].status = TaskStatus::Completed;
            tasks[0].completed_at = Some("2026-10-19T03:00:00.000Z".into());
            persist(&state, tasks);
        }
        let loaded = load_app_data(&dir);
        assert_eq!(loaded.tasks[0].status, TaskStatus::Completed);
        assert!(loaded.tasks[0].completed_at.is_some());

        // Pulihkan: status selesai dan waktu penyelesaian dibersihkan,
        // waktu pembuatan awal dipertahankan (PRD F-07).
        {
            let mut tasks = loaded.tasks;
            tasks[0].status = TaskStatus::Active;
            tasks[0].completed_at = None;
            persist(&state, tasks);
        }
        let loaded = load_app_data(&dir);
        assert_eq!(loaded.tasks[0].status, TaskStatus::Active);
        assert!(loaded.tasks[0].completed_at.is_none());
        assert_eq!(loaded.tasks[0].created_at, "2026-10-18T02:00:00.000Z");

        // Hapus.
        persist(&state, Vec::new());
        assert!(load_app_data(&dir).tasks.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ekspor_lalu_impor_kembali_sama_persis() {
        let tasks = vec![
            sample_task("a", Some("2026-10-20")),
            {
                let mut done = sample_task("b", None);
                done.status = TaskStatus::Completed;
                done.completed_at = Some("2026-10-18T08:00:00.000Z".into());
                done
            },
        ];
        let file = ExportFile {
            schema_version: SCHEMA_VERSION,
            exported_at: now_rfc3339(),
            tasks: tasks.clone(),
        };
        let json = serde_json::to_string_pretty(&file).unwrap();

        // Ekspor hanya memuat data tugas (tanpa preferensi/runtime).
        assert!(!json.contains("theme"));
        assert!(!json.contains("scheduler"));

        let imported = store::parse_import(&json).unwrap();
        assert_eq!(imported, tasks);
    }

    #[test]
    fn impor_invalid_tidak_mengubah_data_lama() {
        let dir = temp_dir("impor-invalid");
        let state = AppState::new(dir.clone());
        persist(&state, vec![sample_task("a", None)]);

        let invalid = r#"{ "schemaVersion": 1, "tasks": [ { "id": "b", "title": "", "createdAt": "bukan", "status": "active" } ] }"#;
        assert!(store::parse_import(invalid).is_err());

        let data = state.lock();
        assert_eq!(data.tasks.len(), 1);
        assert_eq!(data.tasks[0].id, "a");
        drop(data);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn snapshot_menandai_terlambat_dan_menyaring_opsi_tunda() {
        let dir = temp_dir("snapshot");
        let mut data = load_app_data(&dir);
        let today = Local::now().date_naive();
        let past = (today - Duration::days(1)).to_string();
        let future = (today + Duration::days(30)).to_string();

        let mut late = sample_task("late", None);
        late.due_date = Some(past);
        let mut soon = sample_task("soon", None);
        soon.due_date = Some(future);
        data.tasks = vec![late, soon];
        data.runtime.pending_panel = vec!["late".into(), "soon".into()];

        let snapshot = build_snapshot(&data, Local::now());
        assert_eq!(snapshot.pending_reminders.len(), 2);
        let late_item = snapshot
            .pending_reminders
            .iter()
            .find(|item| item.task_id == "late")
            .unwrap();
        let soon_item = snapshot
            .pending_reminders
            .iter()
            .find(|item| item.task_id == "soon")
            .unwrap();
        assert!(late_item.overdue);
        assert!(late_item.snooze_options.is_empty());
        assert!(!soon_item.overdue);
        assert_eq!(soon_item.snooze_options, vec![1, 2]);
    }

    #[test]
    fn penulisan_gagal_mempertahankan_data_lama() {
        let dir = temp_dir("gagal");
        let state = AppState::new(dir.clone());
        persist(&state, vec![sample_task("a", None)]);

        // Judul kosong ditolak validasi → memori dan disk tetap data lama.
        {
            let mut data = state.lock();
            let mut tasks = data.tasks.clone();
            tasks[0].title = "   ".into();
            let runtime = data.runtime.clone();
            let result = persist_tasks_and_runtime(&state, &mut data, tasks, runtime);
            assert!(result.is_err());
        }
        let data = state.lock();
        assert_eq!(data.tasks[0].title, "Tugas a");
        drop(data);
        assert_eq!(load_app_data(&dir).tasks[0].title, "Tugas a");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn preferensi_rusak_dicadangkan_tanpa_ditimpa() {
        let dir = temp_dir("prefs-rusak");
        let path = dir.join("prefs.json");
        std::fs::write(&path, "{ rusak").unwrap();

        let data = load_app_data(&dir);
        assert_eq!(data.prefs.theme, ThemePreference::System);
        let backups: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("prefs.corrupt-")
            })
            .collect();
        assert_eq!(backups.len(), 1, "berkas preferensi rusak harus dicadangkan");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
