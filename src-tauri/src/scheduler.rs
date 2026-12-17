//! Aturan penjadwalan pengingat (PRD bagian 10).
//!
//! Semua fungsi di modul ini murni: waktu "sekarang" selalu diteruskan sebagai
//! parameter sehingga perilaku dapat diuji secara deterministik dengan offset
//! waktu tetap, dan logika yang sama persis dipakai di produksi dengan tz lokal.

use chrono::{DateTime, Duration, LocalResult, NaiveDate, TimeZone};

use crate::model::format_date_id;

/// Jam pengingat reguler: 09.00 pada H-1 (PRD 10.1).
pub const REGULAR_HOUR: u32 = 9;
/// Jeda pengingat alternatif setelah tenggat ditambah/diubah (PRD F-10).
pub const ALT_DELAY_HOURS: i64 = 1;
/// Pilihan tunda dalam jam (PRD 10.3).
pub const SNOOZE_HOURS: [i64; 2] = [1, 2];
/// Maksimum nama tugas yang ditampilkan di teks rangkuman (PRD F-11/10.4).
pub const SUMMARY_MAX_NAMES: usize = 3;

/// Rencana pengingat untuk sebuah tugas.
#[derive(Debug, Clone, PartialEq)]
pub enum ReminderPlan<Tz: TimeZone> {
    /// Tanpa tenggat: tidak ada pengingat.
    None,
    /// Pengingat dijadwalkan pada waktu tertentu.
    At(DateTime<Tz>),
    /// Sudah terlambat menurut aturan: kirim segera tanpa opsi tunda.
    Immediate,
}

fn resolve_local<Tz: TimeZone>(result: LocalResult<DateTime<Tz>>) -> Option<DateTime<Tz>> {
    match result {
        LocalResult::Single(value) => Some(value),
        // Kasus ambigu (perubahan DST): pilih kemunculan pertama.
        LocalResult::Ambiguous(first, _) => Some(first),
        LocalResult::None => None,
    }
}

/// Awal hari (00:00) pada zona waktu tertentu.
pub fn start_of_day<Tz: TimeZone>(date: NaiveDate, tz: &Tz) -> Option<DateTime<Tz>> {
    resolve_local(date.and_hms_opt(0, 0, 0)?.and_local_timezone(tz.clone()))
}

/// Pengingat reguler: pukul 09.00 pada tanggal D-1 (PRD 10.1).
pub fn regular_reminder_at<Tz: TimeZone>(due: NaiveDate, tz: &Tz) -> Option<DateTime<Tz>> {
    let previous_day = due.pred_opt()?;
    let naive = previous_day.and_hms_opt(REGULAR_HOUR, 0, 0)?;
    resolve_local(naive.and_local_timezone(tz.clone()))
}

/// Batas tenggat eksklusif: awal hari setelah tanggal tenggat.
///
/// Tunda dan pengingat alternatif hanya boleh jatuh SEBELUM batas ini.
pub fn deadline_exclusive<Tz: TimeZone>(due: NaiveDate, tz: &Tz) -> Option<DateTime<Tz>> {
    start_of_day(due.succ_opt()?, tz)
}

/// Menentukan rencana pengingat saat tugas dibuat atau tenggatnya diubah.
///
/// - Tanpa tenggat → tidak ada pengingat.
/// - Sebelum 09.00 H-1 → pengingat reguler.
/// - Setelah 09.00 H-1 terlewati → satu jam setelah perubahan,
///   selama masih sebelum batas tenggat (PRD F-10).
/// - Jika tidak lagi masuk akal → kirim segera tanpa opsi tunda.
pub fn plan_for_task<Tz: TimeZone>(due: Option<NaiveDate>, changed_at: &DateTime<Tz>) -> ReminderPlan<Tz> {
    let Some(due) = due else {
        return ReminderPlan::None;
    };
    let tz = changed_at.timezone();
    if let Some(regular) = regular_reminder_at(due, &tz) {
        if *changed_at < regular {
            return ReminderPlan::At(regular);
        }
    }
    let alternative = changed_at.clone() + Duration::hours(ALT_DELAY_HOURS);
    match deadline_exclusive(due, &tz) {
        Some(deadline) if alternative < deadline => ReminderPlan::At(alternative),
        _ => ReminderPlan::Immediate,
    }
}

/// True bila penundaan `hours` jam dari `now` masih sebelum batas tenggat.
/// Tugas yang sudah terlambat otomatis tidak memenuhi syarat (PRD 10.3).
pub fn can_snooze<Tz: TimeZone>(due: NaiveDate, now: &DateTime<Tz>, hours: i64) -> bool {
    match deadline_exclusive(due, &now.timezone()) {
        Some(deadline) => now.clone() + Duration::hours(hours) < deadline,
        None => false,
    }
}

/// Pilihan tunda yang tersedia untuk sebuah tugas pada waktu tertentu.
pub fn snooze_options<Tz: TimeZone>(due: Option<NaiveDate>, now: &DateTime<Tz>) -> Vec<i64> {
    let Some(due) = due else {
        return Vec::new();
    };
    SNOOZE_HOURS
        .iter()
        .copied()
        .filter(|hours| can_snooze(due, now, *hours))
        .collect()
}

/// Merangkum nama tugas: "A", "A dan B", "A, B, dan C",
/// atau "A, B, C, dan N tugas lainnya" (PRD F-11).
pub fn summarize_titles(titles: &[String], max: usize) -> String {
    let shown: Vec<&str> = titles.iter().take(max).map(|title| title.as_str()).collect();
    let remaining = titles.len().saturating_sub(shown.len());
    let mut parts: Vec<String> = shown.iter().map(|title| (*title).to_string()).collect();
    if remaining > 0 {
        parts.push(format!("{remaining} tugas lainnya"));
    }
    match parts.len() {
        0 => String::new(),
        1 => parts[0].clone(),
        2 => format!("{} dan {}", parts[0], parts[1]),
        _ => {
            let last = parts.pop().expect("tidak kosong");
            // Gaya bahasa Indonesia: "A, B, dan C".
            format!("{}, dan {}", parts.join(", "), last)
        }
    }
}

/// Satu tugas yang ikut dalam teks notifikasi.
pub struct NotificationTask<'a> {
    pub title: &'a str,
    pub due: Option<NaiveDate>,
}

/// Menyusun judul dan isi notifikasi. Selalu memuat nama tugas dan (bila ada)
/// informasi tanggal tenggat (PRD F-11).
pub fn compose_reminder_text(missed: bool, tasks: &[NotificationTask<'_>]) -> (String, String) {
    let titles: Vec<String> = tasks.iter().map(|task| task.title.to_string()).collect();
    let summary = summarize_titles(&titles, SUMMARY_MAX_NAMES);
    let title = if missed {
        "Pengingat terlewat".to_string()
    } else {
        "Pengingat Kerjakan Yuk".to_string()
    };
    let due_part = if tasks.len() == 1 {
        tasks[0]
            .due
            .map(|due| format!(" Tenggat {}.", format_date_id(due)))
            .unwrap_or_default()
    } else {
        tasks
            .iter()
            .filter_map(|task| task.due)
            .min()
            .map(|due| format!(" Tenggat terdekat {}.", format_date_id(due)))
            .unwrap_or_default()
    };
    (title, format!("{summary}.{due_part}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::FixedOffset;

    const HOUR: i64 = 3600;

    fn tz() -> FixedOffset {
        FixedOffset::east_opt(7 * HOUR as i32).expect("offset valid")
    }

    fn date(year: i32, month: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(year, month, day).expect("tanggal valid")
    }

    fn dt(year: i32, month: u32, day: u32, hour: u32, minute: u32) -> DateTime<FixedOffset> {
        tz().with_ymd_and_hms(year, month, day, hour, minute, 0)
            .single()
            .expect("waktu valid")
    }

    #[test]
    fn pengingat_reguler_jatuh_pada_pukul_sembilan_h_minus_satu() {
        // Tenggat Selasa 20 Oktober 2026 → pengingat Senin 19 Oktober 09.00.
        let due = date(2026, 10, 20);
        assert_eq!(regular_reminder_at(due, &tz()), Some(dt(2026, 10, 19, 9, 0)));
    }

    #[test]
    fn batas_tenggat_adalah_awal_hari_berikutnya() {
        let due = date(2026, 10, 20);
        assert_eq!(deadline_exclusive(due, &tz()), Some(dt(2026, 10, 21, 0, 0)));
    }

    #[test]
    fn tugas_dibuat_jauh_sebelum_hari_h_mengikuti_jadwal_reguler() {
        let due = Some(date(2026, 10, 25));
        let created = dt(2026, 10, 18, 14, 0);
        assert_eq!(
            plan_for_task(due, &created),
            ReminderPlan::At(dt(2026, 10, 24, 9, 0))
        );
    }

    #[test]
    fn tugas_tanpa_tenggat_tidak_pernah_dijadwalkan() {
        let created = dt(2026, 10, 18, 14, 0);
        assert_eq!(plan_for_task(None, &created), ReminderPlan::None);
        assert!(snooze_options(None, &created).is_empty());
    }

    #[test]
    fn tenggat_baru_setelah_pukul_sembilan_h_minus_satu_mendapat_jeda_satu_jam() {
        // Tenggat 20 Oktober, pengingat reguler 19 Oktober 09.00 sudah lewat.
        let due = Some(date(2026, 10, 20));
        let changed = dt(2026, 10, 19, 10, 30);
        assert_eq!(
            plan_for_task(due, &changed),
            ReminderPlan::At(dt(2026, 10, 19, 11, 30))
        );
    }

    #[test]
    fn jeda_satu_jam_tetap_berlaku_sampai_menjelang_tengah_malam() {
        let due = Some(date(2026, 10, 20));
        let changed = dt(2026, 10, 19, 23, 30);
        assert_eq!(
            plan_for_task(due, &changed),
            ReminderPlan::At(dt(2026, 10, 20, 0, 30))
        );
    }

    #[test]
    fn jeda_yang_melewati_batas_tenggat_menjadi_pengingat_terlambat() {
        // Tenggat 20 Oktober; perubahan 20 Oktober 23.30 → +1 jam melewati batas.
        let due = Some(date(2026, 10, 20));
        let changed = dt(2026, 10, 20, 23, 30);
        assert_eq!(plan_for_task(due, &changed), ReminderPlan::Immediate);
    }

    #[test]
    fn tenggat_yang_sudah_terlewat_langsung_terlambat() {
        let due = Some(date(2026, 10, 18));
        let changed = dt(2026, 10, 20, 8, 0);
        assert_eq!(plan_for_task(due, &changed), ReminderPlan::Immediate);
    }

    #[test]
    fn perubahan_tenggat_pada_hari_h_awal_pagi_masih_memakai_jeda_satu_jam() {
        // Tenggat besok 09.00; diubah hari ini pukul 09.00 juga (tepat waktu) → alternatif.
        let due = Some(date(2026, 10, 19));
        let changed = dt(2026, 10, 18, 9, 0);
        assert_eq!(
            plan_for_task(due, &changed),
            ReminderPlan::At(dt(2026, 10, 18, 10, 0))
        );
    }

    #[test]
    fn tunda_satu_dan_dua_jam_tersedia_saat_masih_pagi() {
        let due = date(2026, 10, 20);
        let now = dt(2026, 10, 19, 10, 0);
        assert!(can_snooze(due, &now, 1));
        assert!(can_snooze(due, &now, 2));
        assert_eq!(snooze_options(Some(due), &now), vec![1, 2]);
    }

    #[test]
    fn tunda_dua_jam_gugur_lebih_dulu_daripada_satu_jam() {
        // Batas tenggat 21 Oktober 00.00. Pada 20 Oktober 22.30: +1 jam (23.30)
        // masih di hari tenggat, +2 jam (21 Oktober 00.30) melewati batas.
        let due = date(2026, 10, 20);
        let now = dt(2026, 10, 20, 22, 30);
        assert!(can_snooze(due, &now, 1));
        assert!(!can_snooze(due, &now, 2));
        assert_eq!(snooze_options(Some(due), &now), vec![1]);
    }

    #[test]
    fn tugas_terlambat_tidak_bisa_ditunda_sama_sekali() {
        let due = date(2026, 10, 18);
        let now = dt(2026, 10, 19, 8, 0);
        assert!(!can_snooze(due, &now, 1));
        assert!(!can_snooze(due, &now, 2));
        assert!(snooze_options(Some(due), &now).is_empty());
    }

    #[test]
    fn tunda_valid_sampai_tepat_sebelum_batas() {
        let due = date(2026, 10, 20);
        // Batas 21 Oktober 00.00; +1 jam dari 22.59 = 23.59 → masih boleh.
        let now = dt(2026, 10, 20, 22, 59);
        assert!(can_snooze(due, &now, 1));
        // +1 jam dari 23.00 = 00.00 (tepat batas, eksklusif) → tidak boleh.
        let now = dt(2026, 10, 20, 23, 0);
        assert!(!can_snooze(due, &now, 1));
    }

    #[test]
    fn rangkuman_nama_maksimal_tiga_dengan_sisa() {
        let names = |values: &[&str]| values.iter().map(|v| v.to_string()).collect::<Vec<_>>();
        assert_eq!(summarize_titles(&names(&["A"]), 3), "A");
        assert_eq!(summarize_titles(&names(&["A", "B"]), 3), "A dan B");
        assert_eq!(summarize_titles(&names(&["A", "B", "C"]), 3), "A, B, dan C");
        assert_eq!(
            summarize_titles(&names(&["A", "B", "C", "D", "E"]), 3),
            "A, B, C, dan 2 tugas lainnya"
        );
        assert_eq!(summarize_titles(&names(&["A", "B", "C", "D"]), 3), "A, B, C, dan 1 tugas lainnya");
    }

    #[test]
    fn teks_notifikasi_memuat_nama_dan_tanggal_tenggat() {
        let tasks = [NotificationTask {
            title: "Tugas kuliah",
            due: Some(date(2026, 10, 20)),
        }];
        let (title, body) = compose_reminder_text(false, &tasks);
        assert_eq!(title, "Pengingat Kerjakan Yuk");
        assert!(body.contains("Tugas kuliah"));
        assert!(body.contains("20 Okt 2026"));

        let (title, body) = compose_reminder_text(true, &tasks);
        assert_eq!(title, "Pengingat terlewat");
        assert!(body.contains("Tugas kuliah"));
    }

    #[test]
    fn teks_notifikasi_beberapa_tugas_memakai_tenggat_terdekat() {
        let tasks = [
            NotificationTask {
                title: "A",
                due: Some(date(2026, 10, 22)),
            },
            NotificationTask {
                title: "B",
                due: Some(date(2026, 10, 21)),
            },
            NotificationTask {
                title: "C",
                due: None,
            },
        ];
        let (_, body) = compose_reminder_text(false, &tasks);
        assert!(body.contains("21 Okt 2026"));
        assert!(body.contains("A, B, dan C"));
    }
}
