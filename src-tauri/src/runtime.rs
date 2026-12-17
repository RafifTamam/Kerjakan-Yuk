//! Runtime pengingat: keadaan per tugas, pengiriman notifikasi, dan loop
//! penjadwalan berbasis waktu nyata (PRD bagian 10).
//!
//! Catatan desain penting: seluruh penjadwalan berjalan di sisi Rust, bukan di
//! WebView, karena timer WebView di-throttle ketika jendela tersembunyi (aplikasi
//! hanya hidup di tray). Pengulangan memakai prinsip:
//! - bangun pada waktu pengingat terdekat, ATAU
//! - paling lambat setiap 60 detik sebagai jaring pengaman (menutup kasus
//!   sleep/resume sistem dan jam yang berubah).
//!
//! Tauri v2 tidak menyediakan hook "sistem bangun dari sleep", sehingga jaring
//! pengaman 60 detik + pemeriksaan saat jendela difokuskan adalah strategi yang
//! dipakai (dokumentasi jujur: pengingat bisa terlambat hingga 60 detik setelah
//! sistem bangun dari sleep).

use std::collections::{HashMap, HashSet};
use std::time::Duration as StdDuration;

use chrono::{DateTime, Duration, FixedOffset, Local, NaiveDate, SecondsFormat};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

use crate::model::Task;
use crate::scheduler::{self, NotificationTask, ReminderPlan};
use crate::state::{build_snapshot, persist_runtime, AppState};

/// Keadaan pengingat satu tugas (disimpan di scheduler.json).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskReminderState {
    /// Waktu pengingat berikutnya (timestamp ISO), None bila tidak ada.
    #[serde(default)]
    pub next_at: Option<String>,
    /// Waktu tunda yang sedang berjalan (informasi untuk UI/diagnostik).
    #[serde(default)]
    pub snooze_until: Option<String>,
    /// Kapan pengingat terakhir dikirim (pencegah pengiriman ganda).
    #[serde(default)]
    pub delivered_at: Option<String>,
}

/// Seluruh keadaan runtime pengingat. Terpisah dari tasks.json agar skema data
/// tugas tetap persis seperti PRD.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerRuntime {
    #[serde(default)]
    pub task_states: HashMap<String, TaskReminderState>,
    /// Tugas yang pengingatnya sedang tampil di panel dalam aplikasi.
    #[serde(default)]
    pub pending_panel: Vec<String>,
    /// Kesalahan pengiriman notifikasi terakhir (ditampilkan di Pengaturan).
    #[serde(default)]
    pub last_notify_error: Option<String>,
}

fn to_iso<Tz: chrono::TimeZone>(value: &DateTime<Tz>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// Membangunkan scheduler (dipanggil setiap kali data berubah atau jendela
/// mendapatkan fokus).
pub fn wake(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.ready.notify_one();
}

/// Menghitung ulang jadwal pengingat satu tugas. Dipakai saat tugas dibuat,
/// tenggatnya diubah, dipulihkan dari History, atau hasil impor.
pub fn recompute_for_task(state: &mut SchedulerRuntime, task: &Task, now: DateTime<Local>) {
    match scheduler::plan_for_task(task.due(), &now) {
        ReminderPlan::None => {
            state.task_states.remove(&task.id);
        }
        ReminderPlan::At(at) => {
            let entry = state.task_states.entry(task.id.clone()).or_default();
            entry.next_at = Some(to_iso(&at));
            entry.snooze_until = None;
        }
        ReminderPlan::Immediate => {
            let entry = state.task_states.entry(task.id.clone()).or_default();
            entry.next_at = Some(to_iso(&now));
            entry.snooze_until = None;
        }
    }
}

/// Membersihkan seluruh keadaan pengingat sebuah tugas (selesai/dihapus).
pub fn clear_task_state(state: &mut SchedulerRuntime, task_id: &str) {
    state.task_states.remove(task_id);
    state.pending_panel.retain(|id| id != task_id);
}

/// Satu tugas yang pengingatnya jatuh tempo pada putaran ini.
pub struct Delivery {
    pub task_id: String,
    pub title: String,
    pub due: Option<NaiveDate>,
    pub missed: bool,
}

/// Hasil satu putaran pemeriksaan (murni, dapat diuji tanpa Tauri).
pub struct TickOutcome {
    pub deliveries: Vec<Delivery>,
    pub runtime_changed: bool,
}

/// Satu putaran pemeriksaan murni: memangkas keadaan yatim, menjadwalkan
/// tugas yang belum punya rencana, lalu mengumpulkan pengingat yang jatuh
/// tempo dan menandainya sudah dikirim.
///
/// Penjaga penting: tugas yang `next_at`-nya kosong TAPI sudah pernah
/// dikirim (`delivered_at` terisi) TIDAK dijadwalkan ulang. Tanpa penjaga
/// ini, tugas yang tenggatnya sudah lewat akan memicu notifikasi berulang
/// pada setiap tick (fokus jendela / jaring pengaman 60 detik).
pub fn plan_tick(
    tasks: &[Task],
    runtime: &mut SchedulerRuntime,
    now: DateTime<Local>,
) -> TickOutcome {
    let mut runtime_changed = false;

    // Buang keadaan yatim (tugas sudah selesai/dihapus).
    let active_ids: HashSet<String> = tasks
        .iter()
        .filter(|task| task.is_active())
        .map(|task| task.id.clone())
        .collect();
    let before = runtime.task_states.len();
    runtime.task_states.retain(|id, _| active_ids.contains(id));
    runtime_changed |= before != runtime.task_states.len();
    let before_panel = runtime.pending_panel.len();
    runtime.pending_panel.retain(|id| active_ids.contains(id));
    runtime_changed |= before_panel != runtime.pending_panel.len();

    let today = now.date_naive();
    let mut deliveries: Vec<Delivery> = Vec::new();

    for task in tasks.iter().filter(|task| task.is_active()) {
        let Some(due) = task.due() else {
            continue;
        };
        let entry = runtime.task_states.entry(task.id.clone()).or_default();
        if entry.next_at.is_none() && entry.delivered_at.is_none() {
            // Tugas belum punya jadwal dan belum pernah dikirim (state hilang,
            // hasil impor, atau data lama): hitung dari waktu sekarang.
            match scheduler::plan_for_task(Some(due), &now) {
                ReminderPlan::None => {}
                ReminderPlan::At(at) => {
                    entry.next_at = Some(to_iso(&at));
                    runtime_changed = true;
                }
                ReminderPlan::Immediate => {
                    entry.next_at = Some(to_iso(&now));
                    runtime_changed = true;
                }
            }
        }
        let Some(next) = entry
            .next_at
            .as_deref()
            .and_then(|value| DateTime::parse_from_rfc3339(value).ok())
        else {
            continue;
        };
        if next > now + Duration::seconds(1) {
            continue;
        }
        // Terlambat dari jadwal (mis. aplikasi tutup atau sistem tidur)
        // maupun tugas yang tenggatnya sudah terlewat.
        let missed = now.signed_duration_since(next) > Duration::seconds(75) || due < today;
        deliveries.push(Delivery {
            task_id: task.id.clone(),
            title: task.title.clone(),
            due: Some(due),
            missed,
        });
    }

    if !deliveries.is_empty() {
        let delivered_at = to_iso(&now);
        for delivery in &deliveries {
            if let Some(entry) = runtime.task_states.get_mut(&delivery.task_id) {
                entry.next_at = None;
                entry.snooze_until = None;
                entry.delivered_at = Some(delivered_at.clone());
            }
            if !runtime.pending_panel.contains(&delivery.task_id) {
                runtime.pending_panel.push(delivery.task_id.clone());
            }
        }
        runtime_changed = true;
    }

    TickOutcome {
        deliveries,
        runtime_changed,
    }
}

/// Satu putaran pemeriksaan: mengirim semua pengingat yang jatuh tempo.
pub fn process_tick(app: &AppHandle) {
    let state = app.state::<AppState>();
    let now = Local::now();
    let mut snapshot;
    let deliveries: Vec<Delivery>;

    {
        let mut guard = state.lock();
        // Pinjam langsung sebagai &mut AppData agar `tasks` dan `runtime`
        // dapat dipinjam terpisah pada saat yang sama.
        let data = &mut *guard;
        let outcome = plan_tick(&data.tasks, &mut data.runtime, now);
        deliveries = outcome.deliveries;
        if outcome.runtime_changed {
            if let Err(error) = persist_runtime(&state, &data.runtime) {
                eprintln!("Tidak dapat menyimpan keadaan pengingat: {error}");
            }
        }
        snapshot = build_snapshot(data, now);
    }

    if !deliveries.is_empty() {
        let missed = deliveries.iter().any(|delivery| delivery.missed);
        let tasks: Vec<NotificationTask<'_>> = deliveries
            .iter()
            .map(|delivery| NotificationTask {
                title: &delivery.title,
                due: delivery.due,
            })
            .collect();
        let (title, body) = scheduler::compose_reminder_text(missed, &tasks);
        let body_for_log = body.clone();
        match app.notification().builder().title(title).body(body).show() {
            Ok(()) => {
                crate::diag::toast_sent(&body_for_log);
                // Bersihkan kesalahan lama setelah pengiriman berhasil.
                let mut data = state.lock();
                if data.runtime.last_notify_error.is_some() {
                    data.runtime.last_notify_error = None;
                    let _ = persist_runtime(&state, &data.runtime);
                    snapshot = build_snapshot(&data, now);
                }
            }
            Err(error) => {
                crate::diag::toast_failed(&error.to_string());
                // Pengingat tetap ditandai terkirim agar tidak terjadi
                // pengiriman ulang tanpa henti; kesalahan dicatat untuk UI.
                let mut data = state.lock();
                data.runtime.last_notify_error = Some(error.to_string());
                let _ = persist_runtime(&state, &data.runtime);
                snapshot = build_snapshot(&data, now);
            }
        }
    }

    if let Err(error) = app.emit("state-changed", snapshot) {
        eprintln!("Tidak dapat mengirim pembaruan ke UI: {error}");
    }
}

/// Menghitung lama tidur loop: ke pengingat terdekat, maksimum 60 detik.
fn compute_sleep(app: &AppHandle) -> StdDuration {
    let state = app.state::<AppState>();
    let now = Local::now();
    let next = {
        let data = state.lock();
        data.runtime
            .task_states
            .values()
            .filter_map(|entry| entry.next_at.as_deref())
            .filter_map(|value| DateTime::<FixedOffset>::parse_from_rfc3339(value).ok())
            .min()
    };
    let safety = StdDuration::from_secs(60);
    let minimum = StdDuration::from_millis(50);
    match next {
        Some(next) => {
            let remaining = next.signed_duration_since(now);
            if remaining <= Duration::zero() {
                minimum
            } else {
                remaining
                    .to_std()
                    .map(|value| value.clamp(minimum, safety))
                    .unwrap_or(minimum)
            }
        }
        None => safety,
    }
}

/// Loop penjadwalan utama. Menunggu frontend siap sebelum pengiriman pertama
/// (listener klik notifikasi harus terpasang dahulu), lalu berulang memeriksa
/// pengingat yang jatuh tempo.
pub async fn scheduler_loop(app: AppHandle) {
    {
        let state = app.state::<AppState>();
        let notified = state.ready.notified();
        let _ = tokio::time::timeout(StdDuration::from_secs(10), notified).await;
    }

    loop {
        process_tick(&app);
        let sleep_for = compute_sleep(&app);
        let state = app.state::<AppState>();
        let notified = state.ready.notified();
        tokio::select! {
            _ = notified => {}
            _ = tokio::time::sleep(sleep_for) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::TaskStatus;

    /// Tanggal kalender relatif terhadap hari ini (0 = hari ini).
    fn due_in_days(days: i64) -> String {
        (Local::now().date_naive() + Duration::days(days)).to_string()
    }

    fn task(id: &str, due: Option<String>) -> Task {
        Task {
            id: id.into(),
            title: format!("Tugas {id}"),
            due_date: due,
            created_at: "2026-10-18T02:00:00.000Z".into(),
            completed_at: None,
            status: TaskStatus::Active,
        }
    }

    #[test]
    fn pengingat_terkirim_tidak_dikirim_ulang_pada_tick_berikutnya() {
        let now = Local::now();
        let tasks = vec![task("a", Some(due_in_days(-1)))];
        let mut runtime = SchedulerRuntime::default();

        let first = plan_tick(&tasks, &mut runtime, now);
        assert_eq!(first.deliveries.len(), 1);
        assert!(first.deliveries[0].missed);
        assert!(runtime.task_states["a"].delivered_at.is_some());
        assert!(runtime.pending_panel.contains(&"a".to_string()));

        // Regresi: dulu `next_at` yang kosong dianggap "belum dijadwalkan"
        // sehingga tugas terlambat memicu toast berulang tiap tick.
        let second = plan_tick(&tasks, &mut runtime, now + Duration::seconds(60));
        assert!(second.deliveries.is_empty());
    }

    #[test]
    fn tugas_terlambat_tanpa_keadaan_runtime_memicu_satu_pengingat() {
        let now = Local::now();
        let tasks = vec![task("a", Some(due_in_days(-3)))];
        let mut runtime = SchedulerRuntime::default();

        let outcome = plan_tick(&tasks, &mut runtime, now);
        assert_eq!(outcome.deliveries.len(), 1);
        assert!(outcome.deliveries[0].missed);
        assert!(runtime.task_states["a"].delivered_at.is_some());
    }

    #[test]
    fn tugas_masa_depan_dijadwalkan_tapi_belum_dikirim() {
        let now = Local::now();
        let tasks = vec![task("a", Some(due_in_days(10)))];
        let mut runtime = SchedulerRuntime::default();

        let outcome = plan_tick(&tasks, &mut runtime, now);
        assert!(outcome.deliveries.is_empty());
        assert!(runtime.task_states["a"].next_at.is_some());
    }

    #[test]
    fn tugas_selesai_tidak_dijadwalkan_dan_keadaannya_dipangkas() {
        let now = Local::now();
        let mut completed = task("a", Some(due_in_days(-1)));
        completed.status = TaskStatus::Completed;
        completed.completed_at = Some("2026-10-18T03:00:00.000Z".into());
        let tasks = vec![completed];

        let mut runtime = SchedulerRuntime::default();
        runtime
            .task_states
            .insert("a".into(), TaskReminderState::default());
        runtime.pending_panel.push("a".into());

        let outcome = plan_tick(&tasks, &mut runtime, now);
        assert!(outcome.deliveries.is_empty());
        assert!(runtime.task_states.is_empty());
        assert!(runtime.pending_panel.is_empty());
        assert!(outcome.runtime_changed);
    }

    #[test]
    fn pengingat_yang_ditunda_menunggu_waktunya() {
        let now = Local::now();
        let tasks = vec![task("a", Some(due_in_days(2)))];
        let mut runtime = SchedulerRuntime::default();
        let target = now + Duration::hours(1);
        runtime.task_states.insert(
            "a".into(),
            TaskReminderState {
                next_at: Some(to_iso(&target)),
                snooze_until: Some(to_iso(&target)),
                delivered_at: Some(to_iso(&now)),
            },
        );

        // Sebelum waktu tunda: tidak ada pengiriman.
        let outcome = plan_tick(&tasks, &mut runtime, now);
        assert!(outcome.deliveries.is_empty());

        // Setelah waktu tunda lewat: terkirim sekali (bukan dua kali).
        let outcome = plan_tick(&tasks, &mut runtime, target + Duration::seconds(5));
        assert_eq!(outcome.deliveries.len(), 1);
        let outcome = plan_tick(&tasks, &mut runtime, target + Duration::minutes(5));
        assert!(outcome.deliveries.is_empty());
    }
}
