//! Model data tugas dan validasinya (PRD bagian 11).

use chrono::{DateTime, Datelike, FixedOffset, NaiveDate, SecondsFormat};
use serde::{Deserialize, Serialize};

pub const MAX_TITLE_LENGTH: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TaskStatus {
    Active,
    Completed,
}

/// Satu tugas. Bentuk field persis mengikuti model data PRD: `dueDate` adalah
/// tanggal kalender "YYYY-MM-DD" (bukan timestamp UTC), sedangkan `createdAt`
/// dan `completedAt` adalah timestamp ISO (instan).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub due_date: Option<String>,
    pub created_at: String,
    #[serde(default)]
    pub completed_at: Option<String>,
    pub status: TaskStatus,
}

impl Task {
    pub fn is_active(&self) -> bool {
        matches!(self.status, TaskStatus::Active)
    }

    /// Tanggal tenggat yang sudah diparse dan divalidasi.
    pub fn due(&self) -> Option<NaiveDate> {
        self.due_date.as_deref().and_then(parse_calendar_date)
    }

    /// Validasi penuh satu tugas. Pesan kesalahan berbahasa Indonesia.
    pub fn validate(&self) -> Result<(), String> {
        if self.id.trim().is_empty() {
            return Err("ID tugas kosong.".into());
        }
        if self.id.len() > 64 {
            return Err("ID tugas terlalu panjang.".into());
        }
        let title = self.title.trim();
        if title.is_empty() {
            return Err("nama tugas tidak boleh kosong.".into());
        }
        if title.chars().count() > MAX_TITLE_LENGTH {
            return Err(format!("nama tugas melebihi {MAX_TITLE_LENGTH} karakter."));
        }
        if let Some(due) = &self.due_date {
            if parse_calendar_date(due).is_none() {
                return Err(format!("tanggal tenggat tidak valid: {due}."));
            }
        }
        if parse_timestamp(&self.created_at).is_none() {
            return Err("waktu pembuatan tidak valid.".into());
        }
        match (&self.status, &self.completed_at) {
            (TaskStatus::Active, None) => {}
            (TaskStatus::Active, Some(_)) => {
                return Err("tugas aktif tidak boleh memiliki waktu selesai.".into());
            }
            (TaskStatus::Completed, None) => {
                return Err("tugas selesai harus memiliki waktu penyelesaian.".into());
            }
            (TaskStatus::Completed, Some(completed_at)) => {
                if parse_timestamp(completed_at).is_none() {
                    return Err("waktu penyelesaian tidak valid.".into());
                }
            }
        }
        Ok(())
    }
}

/// Mengurai tanggal kalender "YYYY-MM-DD" secara ketat (format dan nilai).
pub fn parse_calendar_date(value: &str) -> Option<NaiveDate> {
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    for (index, byte) in bytes.iter().enumerate() {
        if index == 4 || index == 7 {
            continue;
        }
        if !byte.is_ascii_digit() {
            return None;
        }
    }
    let year: i32 = value[0..4].parse().ok()?;
    let month: u32 = value[5..7].parse().ok()?;
    let day: u32 = value[8..10].parse().ok()?;
    NaiveDate::from_ymd_opt(year, month, day)
}

/// Mengurai timestamp ISO 8601 (RFC 3339) menjadi instan dengan offset.
pub fn parse_timestamp(value: &str) -> Option<DateTime<FixedOffset>> {
    DateTime::parse_from_rfc3339(value).ok()
}

/// Waktu sekarang sebagai timestamp ISO UTC dengan milidetik.
pub fn now_rfc3339() -> String {
    chrono::Local::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

const MONTHS_SHORT_ID: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

/// Tanggal berbahasa Indonesia, mis. "18 Okt 2026".
pub fn format_date_id(date: NaiveDate) -> String {
    format!(
        "{} {} {}",
        date.day(),
        MONTHS_SHORT_ID[(date.month() - 1) as usize],
        date.year()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn task() -> Task {
        Task {
            id: "abc".into(),
            title: "Tugas uji".into(),
            due_date: Some("2026-10-20".into()),
            created_at: "2026-10-18T02:00:00.000Z".into(),
            completed_at: None,
            status: TaskStatus::Active,
        }
    }

    #[test]
    fn tanggal_kalender_valid_diterima() {
        assert_eq!(parse_calendar_date("2026-10-18"), NaiveDate::from_ymd_opt(2026, 10, 18));
        assert_eq!(parse_calendar_date("2028-02-29"), NaiveDate::from_ymd_opt(2028, 2, 29));
    }

    #[test]
    fn tanggal_kalender_tidak_valid_ditolak() {
        for value in [
            "2026-1-8",
            "18-10-2026",
            "2026/10/18",
            "2026-02-29",
            "2026-04-31",
            "2026-13-01",
            "2026-00-01",
            "2026-01-00",
            "",
        ] {
            assert!(parse_calendar_date(value).is_none(), "seharusnya ditolak: {value}");
        }
    }

    #[test]
    fn timestamp_iso_diterima_dan_ditolak_dengan_tepat() {
        assert!(parse_timestamp("2026-10-18T02:00:00.000Z").is_some());
        assert!(parse_timestamp("2026-10-18T05:00:00+07:00").is_some());
        assert!(parse_timestamp("2026-10-18").is_none());
        assert!(parse_timestamp("bukan-timestamp").is_none());
    }

    #[test]
    fn validasi_tugas_lengkap() {
        assert!(task().validate().is_ok());
    }

    #[test]
    fn validasi_menolak_judul_kosong_dan_terlalu_panjang() {
        let mut t = task();
        t.title = "   ".into();
        assert!(t.validate().is_err());

        let mut t = task();
        t.title = "a".repeat(MAX_TITLE_LENGTH + 1);
        assert!(t.validate().is_err());
    }

    #[test]
    fn validasi_judul_emoji_memakai_jumlah_karakter_unicode() {
        let mut t = task();
        t.title = "😀".repeat(MAX_TITLE_LENGTH);
        assert!(t.validate().is_ok());
        t.title = format!(" {} ", "😀".repeat(MAX_TITLE_LENGTH));
        assert!(t.validate().is_ok());
        t.title = "😀".repeat(MAX_TITLE_LENGTH + 1);
        assert!(t.validate().is_err());
    }

    #[test]
    fn validasi_menolak_tenggat_tidak_valid() {
        let mut t = task();
        t.due_date = Some("2026-02-30".into());
        assert!(t.validate().is_err());
    }

    #[test]
    fn validasi_menolak_ketidaksesuaian_status_dan_penyelesaian() {
        let mut aktif_dengan_selesai = task();
        aktif_dengan_selesai.completed_at = Some("2026-10-18T03:00:00.000Z".into());
        assert!(aktif_dengan_selesai.validate().is_err());

        let mut selesai_tanpa_waktu = task();
        selesai_tanpa_waktu.status = TaskStatus::Completed;
        selesai_tanpa_waktu.completed_at = None;
        assert!(selesai_tanpa_waktu.validate().is_err());

        let mut selesai_valid = task();
        selesai_valid.status = TaskStatus::Completed;
        selesai_valid.completed_at = Some("2026-10-18T03:00:00.000Z".into());
        assert!(selesai_valid.validate().is_ok());
    }

    #[test]
    fn format_tanggal_bahasa_indonesia() {
        let date = NaiveDate::from_ymd_opt(2026, 10, 18).unwrap();
        assert_eq!(format_date_id(date), "18 Okt 2026");
        let date = NaiveDate::from_ymd_opt(2026, 1, 5).unwrap();
        assert_eq!(format_date_id(date), "5 Jan 2026");
    }
}
