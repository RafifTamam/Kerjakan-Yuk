//! Penyimpanan JSON lokal: pembacaan, penulisan atomik, validasi, dan impor.
//!
//! Aturan penting (PRD bagian 12 & 13):
//! - Semua penulisan bersifat atomik (tulis berkas sementara, fsync, lalu rename).
//! - Isi yang akan ditulis selalu diverifikasi bisa dibaca kembali sebelum ditulis.
//! - Berkas rusak TIDAK PERNAH ditimpa diam-diam; pemanggil memutuskan kebijakan.
//! - Berkas impor diperlakukan sebagai input tidak tepercaya.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::model::Task;

pub const SCHEMA_VERSION: u32 = 1;
pub const MAX_IMPORT_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("Berkas data tidak dapat dibaca: {0}")]
    Io(String),
    #[error("Berkas data rusak: {0}")]
    Corrupt(String),
    #[error("Data tidak dapat disimpan: {0}")]
    Write(String),
    #[error("{0}")]
    Invalid(String),
}

/// Isi berkas data utama `tasks.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TasksFile {
    pub schema_version: u32,
    #[serde(default)]
    pub tasks: Vec<Task>,
}

/// Isi berkas ekspor (PRD F-18). Hanya data tugas; tanpa preferensi aplikasi.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportFile {
    pub schema_version: u32,
    pub exported_at: String,
    pub tasks: Vec<Task>,
}

pub fn timestamp_compact() -> String {
    chrono::Local::now().format("%Y%m%d-%H%M%S").to_string()
}

pub fn read_optional<T: DeserializeOwned>(path: &Path) -> Result<Option<T>, StoreError> {
    match fs::read_to_string(path) {
        Ok(content) => serde_json::from_str(&content)
            .map(Some)
            .map_err(|error| StoreError::Corrupt(error.to_string())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(StoreError::Io(error.to_string())),
    }
}

/// Menulis JSON secara atomik: berkas sementara + fsync + rename.
pub fn write_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), StoreError> {
    let json = serde_json::to_string_pretty(value).map_err(|error| StoreError::Write(error.to_string()))?;
    // Verifikasi bahwa hasil serialisasi dapat dibaca kembali sebelum ditulis.
    serde_json::from_str::<Value>(&json).map_err(|error| StoreError::Write(error.to_string()))?;

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| StoreError::Write(error.to_string()))?;
    }
    let temp_path = path.with_extension("json.tmp");
    {
        let mut file = fs::File::create(&temp_path).map_err(|error| StoreError::Write(error.to_string()))?;
        file.write_all(json.as_bytes())
            .map_err(|error| StoreError::Write(error.to_string()))?;
        file.sync_all().map_err(|error| StoreError::Write(error.to_string()))?;
    }
    fs::rename(&temp_path, path).map_err(|error| StoreError::Write(error.to_string()))?;
    Ok(())
}

/// Validasi seluruh daftar tugas; menolak ID ganda.
pub fn validate_tasks(tasks: &[Task]) -> Result<(), StoreError> {
    let mut seen_ids = std::collections::HashSet::new();
    for (index, task) in tasks.iter().enumerate() {
        task.validate()
            .map_err(|reason| StoreError::Invalid(format!("Tugas ke-{}: {reason}", index + 1)))?;
        if !seen_ids.insert(task.id.as_str()) {
            return Err(StoreError::Invalid(format!(
                "Tugas ke-{}: ID ganda ({}).",
                index + 1,
                task.id
            )));
        }
    }
    Ok(())
}

/// Pemuat ketat berisi validasi penuh — dipakai oleh tes penyimpanan.
#[cfg(test)]
pub fn load_tasks_file(path: &Path) -> Result<TasksFile, StoreError> {
    let file = read_optional::<TasksFile>(path)?.unwrap_or(TasksFile {
        schema_version: SCHEMA_VERSION,
        tasks: Vec::new(),
    });
    if file.schema_version != SCHEMA_VERSION {
        return Err(StoreError::Invalid(format!(
            "Versi data {} tidak dikenal (diharapkan {}).",
            file.schema_version, SCHEMA_VERSION
        )));
    }
    validate_tasks(&file.tasks)?;
    Ok(file)
}

pub fn tasks_file_path(dir: &Path) -> PathBuf {
    dir.join("tasks.json")
}

/// Mengurai berkas impor sebagai data tidak tepercaya.
///
/// Dilakukan dua tahap: pemeriksaan struktur dengan pesan jelas, lalu
/// deserialisasi ketat dan validasi setiap tugas.
pub fn parse_import(content: &str) -> Result<Vec<Task>, String> {
    let value: Value =
        serde_json::from_str(content).map_err(|_| "Berkas bukan JSON yang valid.".to_string())?;
    let object = value
        .as_object()
        .ok_or_else(|| "Struktur berkas tidak sesuai: akar berkas harus berupa objek JSON.".to_string())?;

    match object.get("schemaVersion") {
        None => return Err("Berkas tidak memiliki schemaVersion.".to_string()),
        Some(Value::Number(number)) => {
            let version = number
                .as_u64()
                .ok_or_else(|| "schemaVersion harus berupa bilangan bulat.".to_string())?;
            if version != SCHEMA_VERSION as u64 {
                return Err(format!(
                    "Versi schema {version} tidak didukung (diharapkan {SCHEMA_VERSION})."
                ));
            }
        }
        Some(_) => return Err("schemaVersion harus berupa angka.".to_string()),
    }

    let tasks_value = object
        .get("tasks")
        .ok_or_else(|| "Berkas tidak memiliki daftar tasks.".to_string())?;
    let array = tasks_value
        .as_array()
        .ok_or_else(|| "Field tasks harus berupa daftar.".to_string())?;

    let mut tasks = Vec::with_capacity(array.len());
    for (index, item) in array.iter().enumerate() {
        let position = index + 1;
        let entry = item
            .as_object()
            .ok_or_else(|| format!("Tugas ke-{position}: bukan objek JSON."))?;
        let task = parse_import_task(entry, position)?;
        tasks.push(task);
    }
    validate_tasks(&tasks).map_err(|error| error.to_string())?;
    Ok(tasks)
}

fn required_string(entry: &Map<String, Value>, key: &str, position: usize) -> Result<String, String> {
    match entry.get(key) {
        Some(Value::String(value)) if !value.trim().is_empty() => Ok(value.clone()),
        Some(Value::String(_)) => Err(format!("Tugas ke-{position}: field {key} tidak boleh kosong.")),
        Some(_) => Err(format!("Tugas ke-{position}: field {key} harus berupa teks.")),
        None => Err(format!("Tugas ke-{position}: field {key} wajib ada.")),
    }
}

fn optional_string(entry: &Map<String, Value>, key: &str, position: usize) -> Result<Option<String>, String> {
    match entry.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(value)) => Ok(Some(value.clone())),
        Some(_) => Err(format!("Tugas ke-{position}: field {key} harus berupa teks atau null.")),
    }
}

fn parse_import_task(entry: &Map<String, Value>, position: usize) -> Result<Task, String> {
    let status_value = required_string(entry, "status", position)?;
    let status = match status_value.as_str() {
        "active" => crate::model::TaskStatus::Active,
        "completed" => crate::model::TaskStatus::Completed,
        other => {
            return Err(format!(
                "Tugas ke-{position}: status \"{other}\" tidak dikenal (harus \"active\" atau \"completed\")."
            ))
        }
    };
    let task = Task {
        id: required_string(entry, "id", position)?,
        title: required_string(entry, "title", position)?,
        due_date: optional_string(entry, "dueDate", position)?,
        created_at: required_string(entry, "createdAt", position)?,
        completed_at: optional_string(entry, "completedAt", position)?,
        status,
    };
    task.validate().map_err(|reason| format!("Tugas ke-{position}: {reason}"))?;
    Ok(task)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Task, TaskStatus};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("kerjakan-yuk-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_task(id: &str, title: &str) -> Task {
        Task {
            id: id.into(),
            title: title.into(),
            due_date: Some("2026-10-20".into()),
            created_at: "2026-10-18T02:00:00.000Z".into(),
            completed_at: None,
            status: TaskStatus::Active,
        }
    }

    #[test]
    fn tulis_dan_baca_ulang_berhasil() {
        let dir = temp_dir("roundtrip");
        let path = tasks_file_path(&dir);
        let file = TasksFile {
            schema_version: SCHEMA_VERSION,
            tasks: vec![sample_task("a", "Belajar")],
        };
        write_atomic(&path, &file).unwrap();
        let loaded = load_tasks_file(&path).unwrap();
        assert_eq!(loaded.tasks.len(), 1);
        assert_eq!(loaded.tasks[0].title, "Belajar");
        // Tidak meninggalkan berkas sementara.
        assert!(!dir.join("tasks.json.tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn berkas_tidak_ada_menghasilkan_default() {
        let dir = temp_dir("missing");
        let file = load_tasks_file(&tasks_file_path(&dir)).unwrap();
        assert!(file.tasks.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn berkas_rusak_tidak_ditimpa() {
        let dir = temp_dir("corrupt");
        let path = tasks_file_path(&dir);
        fs::write(&path, "{ bukan json").unwrap();
        let result = load_tasks_file(&path);
        assert!(matches!(result, Err(StoreError::Corrupt(_))));
        // Isi berkas tetap utuh — tidak ada penulisan ulang.
        assert_eq!(fs::read_to_string(&path).unwrap(), "{ bukan json");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn schema_version_tidak_dikenal_ditolak() {
        let dir = temp_dir("schema");
        let path = tasks_file_path(&dir);
        write_atomic(
            &path,
            &serde_json::json!({ "schemaVersion": 99, "tasks": [] }),
        )
        .unwrap();
        assert!(matches!(load_tasks_file(&path), Err(StoreError::Invalid(_))));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn validasi_menolak_id_ganda() {
        let tasks = vec![sample_task("sama", "A"), sample_task("sama", "B")];
        assert!(matches!(validate_tasks(&tasks), Err(StoreError::Invalid(_))));
    }

    #[test]
    fn impor_valid_terurai() {
        let content = r#"{
            "schemaVersion": 1,
            "exportedAt": "2026-10-18T09:00:00.000Z",
            "tasks": [
                {
                    "id": "satu",
                    "title": "Menyelesaikan tugas kuliah",
                    "dueDate": "2026-10-20",
                    "createdAt": "2026-10-18T02:00:00.000Z",
                    "completedAt": null,
                    "status": "active"
                },
                {
                    "id": "dua",
                    "title": "Sudah selesai",
                    "dueDate": null,
                    "createdAt": "2026-10-17T02:00:00.000Z",
                    "completedAt": "2026-10-17T08:00:00.000Z",
                    "status": "completed"
                }
            ]
        }"#;
        let tasks = parse_import(content).unwrap();
        assert_eq!(tasks.len(), 2);
        assert_eq!(tasks[0].due_date.as_deref(), Some("2026-10-20"));
        assert_eq!(tasks[1].status, TaskStatus::Completed);
    }

    #[test]
    fn impor_invalid_ditolak_dengan_pesan_jelas() {
        let cases = [
            ("bukan json", "JSON"),
            ("{}", "schemaVersion"),
            (r#"{"schemaVersion": 2, "tasks": []}"#, "tidak didukung"),
            (r#"{"schemaVersion": 1}"#, "tasks"),
            (r#"{"schemaVersion": 1, "tasks": {}}"#, "daftar"),
            (
                r#"{"schemaVersion": 1, "tasks": [{"id": "a", "title": "T", "createdAt": "2026-10-18T00:00:00Z", "status": "aktif"}]}"#,
                "status",
            ),
            (
                r#"{"schemaVersion": 1, "tasks": [{"id": "a", "title": "", "createdAt": "2026-10-18T00:00:00Z", "status": "active"}]}"#,
                "kosong",
            ),
            (
                r#"{"schemaVersion": 1, "tasks": [{"id": "a", "title": "T", "dueDate": "2026-02-30", "createdAt": "2026-10-18T00:00:00Z", "status": "active"}]}"#,
                "tenggat",
            ),
            (
                r#"{"schemaVersion": 1, "tasks": [{"id": "a", "title": "T", "dueDate": "2026-10-20", "createdAt": "2026-10-18T00:00:00Z", "completedAt": "2026-10-18T01:00:00Z", "status": "active"}]}"#,
                "selesai",
            ),
            (
                r#"{"schemaVersion": 1, "tasks": [{"id": "a", "title": "T", "createdAt": "bukan", "status": "active"}]}"#,
                "pembuatan",
            ),
            (
                r#"{"schemaVersion": 1, "tasks": [{"id": "a", "title": "A", "createdAt": "2026-10-18T00:00:00Z", "status": "active"}, {"id": "a", "title": "B", "createdAt": "2026-10-18T00:00:00Z", "status": "active"}]}"#,
                "ganda",
            ),
        ];
        for (content, expected) in cases {
            let result = parse_import(content);
            assert!(result.is_err(), "seharusnya ditolak: {content}");
            let message = result.err().unwrap_or_default().to_lowercase();
            assert!(
                message.contains(&expected.to_lowercase()),
                "pesan \"{message}\" tidak memuat \"{expected}\" untuk kasus {content}"
            );
        }
    }
}
