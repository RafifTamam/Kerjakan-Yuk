//! Kebijakan pembersihan History (PRD F-20).
//!
//! Pembersihan didasarkan pada timestamp penyelesaian, bukan tanggal tenggat.

use chrono::{DateTime, Duration, TimeZone};
use crate::model::{parse_timestamp, Task};

pub const HISTORY_RETENTION_DAYS: i64 = 7;

/// Menghapus tugas selesai yang usianya sudah mencapai tujuh hari.
/// Mengembalikan jumlah tugas yang dihapus. Tugas aktif tidak pernah disentuh.
pub fn purge_old_history<Tz: TimeZone>(tasks: &mut Vec<Task>, now: DateTime<Tz>) -> usize {
    // Timestamp bersifat absolut; samakan zona waktu agar perbandingan jarak
    // waktu tidak bergantung pada zona proses.
    let now_fixed = now.fixed_offset();
    let before = tasks.len();
    tasks.retain(|task| {
        if task.is_active() {
            return true;
        }
        match task.completed_at.as_deref().and_then(parse_timestamp) {
            // Simpan bila belum mencapai tujuh hari.
            Some(completed_at) => {
                now_fixed.signed_duration_since(completed_at) < Duration::days(HISTORY_RETENTION_DAYS)
            }
            // Data tidak lazim: jangan hapus apa pun yang tidak dapat dipastikan usianya.
            None => true,
        }
    });
    before - tasks.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::TaskStatus;
    use chrono::FixedOffset;

    fn completed_task(id: &str, completed_at: &str) -> Task {
        Task {
            id: id.into(),
            title: "Selesai".into(),
            due_date: None,
            created_at: "2026-10-01T00:00:00.000Z".into(),
            completed_at: Some(completed_at.into()),
            status: TaskStatus::Completed,
        }
    }

    fn active_task(id: &str) -> Task {
        Task {
            id: id.into(),
            title: "Aktif".into(),
            due_date: None,
            created_at: "2026-10-01T00:00:00.000Z".into(),
            completed_at: None,
            status: TaskStatus::Active,
        }
    }

    fn now() -> DateTime<FixedOffset> {
        DateTime::parse_from_rfc3339("2026-10-18T12:00:00.000+07:00").expect("valid")
    }

    #[test]
    fn history_lebih_muda_dari_tujuh_hari_dipertahankan() {
        let mut tasks = vec![completed_task("a", "2026-10-12T12:00:01.000+07:00")]; // 6 hari
        assert_eq!(purge_old_history(&mut tasks, now()), 0);
        assert_eq!(tasks.len(), 1);
    }

    #[test]
    fn history_tepat_tujuh_hari_dihapus() {
        let mut tasks = vec![completed_task("a", "2026-10-11T12:00:00.000+07:00")]; // tepat 7 hari
        assert_eq!(purge_old_history(&mut tasks, now()), 1);
        assert!(tasks.is_empty());
    }

    #[test]
    fn history_lebih_tua_dari_tujuh_hari_dihapus() {
        let mut tasks = vec![completed_task("a", "2026-10-01T00:00:00.000+07:00")];
        assert_eq!(purge_old_history(&mut tasks, now()), 1);
    }

    #[test]
    fn tugas_aktif_tidak_pernah_dihapus() {
        let mut tasks = vec![
            active_task("aktif-lama"),
            completed_task("lama", "2026-09-01T00:00:00.000+07:00"),
            completed_task("baru", "2026-10-17T00:00:00.000+07:00"),
        ];
        assert_eq!(purge_old_history(&mut tasks, now()), 1);
        let ids: Vec<&str> = tasks.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, vec!["aktif-lama", "baru"]);
    }

    #[test]
    fn pembersihan_berbasis_timestamp_penyelesaian_bukan_tenggat() {
        let mut task = completed_task("a", "2026-10-17T00:00:00.000+07:00");
        task.due_date = Some("2020-01-01".into()); // tenggat sangat lama
        let mut tasks = vec![task];
        // Baru selesai kemarin → tetap disimpan walau tenggatnya lama.
        assert_eq!(purge_old_history(&mut tasks, now()), 0);
    }
}
