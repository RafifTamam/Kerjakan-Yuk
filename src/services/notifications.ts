// Integrasi notifikasi dari sisi webview.
//
// Pengiriman toast dan penanganan klik toast dilakukan penuh oleh backend
// Rust (lihat handler `on_action` di lib.rs). Tugas frontend di sini hanya
// menyediakan status izin notifikasi untuk halaman Pengaturan.

export type NotificationPermissionStatus = 'granted' | 'denied' | 'unknown';

export async function getNotificationPermissionStatus(): Promise<NotificationPermissionStatus> {
  try {
    const { isPermissionGranted } = await import('@tauri-apps/plugin-notification');
    const granted = await isPermissionGranted();
    return granted ? 'granted' : 'denied';
  } catch {
    return 'unknown';
  }
}

/** Meminta izin notifikasi (dipakai dari tombol di Pengaturan). */
export async function requestNotificationPermission(): Promise<NotificationPermissionStatus> {
  try {
    const { requestPermission } = await import('@tauri-apps/plugin-notification');
    const result = await requestPermission();
    return result === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unknown';
  }
}
