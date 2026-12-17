import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import type { Task } from '../core/types';
import { onOpenReminderPanel, onOpenSettings, onStateChanged, tauriAdapter } from './tauriAdapter';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

describe('kompatibilitas adapter Tauri', () => {
  it('mempertahankan perintah IPC dan argumen camelCase untuk mutasi dan undo', async () => {
    await tauriAdapter.addTask('Judul', '2026-12-01');
    expect(invoke).toHaveBeenLastCalledWith('add_task', { title: 'Judul', dueDate: '2026-12-01' });
    await tauriAdapter.updateTask('id', 'Baru', null);
    expect(invoke).toHaveBeenLastCalledWith('update_task', { id: 'id', title: 'Baru', dueDate: null });
    const task: Task = { id: 'id', title: 'Judul', dueDate: null,
      createdAt: '2026-11-30T12:00:00Z', completedAt: null, status: 'active' };
    await tauriAdapter.undoDelete(task);
    expect(invoke).toHaveBeenLastCalledWith('undo_delete', { task });
    await tauriAdapter.snoozeReminder('id', 2);
    expect(invoke).toHaveBeenLastCalledWith('snooze_reminder', { taskId: 'id', hours: 2 });
  });

  it('memanggil perintah pembersihan History sebelum tampilan History', async () => {
    await tauriAdapter.purgeOldHistory();
    expect(invoke).toHaveBeenLastCalledWith('purge_old_history');
  });

  it('tetap memakai path dialog native untuk preview, impor, dan ekspor', async () => {
    vi.mocked(open).mockResolvedValue('C:\\data\\tasks.json');
    const selected = await tauriAdapter.selectImportFile();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ multiple: false, directory: false }));
    expect(selected).toBe('C:\\data\\tasks.json');
    if (selected === null) throw new Error('Berkas tidak dipilih.');
    await tauriAdapter.previewImport(selected);
    expect(invoke).toHaveBeenLastCalledWith('preview_import', { path: selected });
    await tauriAdapter.applyImport(selected);
    expect(invoke).toHaveBeenLastCalledWith('apply_import', { path: selected });
    await tauriAdapter.exportTasks('C:\\export.json');
    expect(invoke).toHaveBeenLastCalledWith('export_tasks', { path: 'C:\\export.json' });
  });

  it('mempertahankan nama event scheduler, tray, dan notifikasi', async () => {
    const handler = vi.fn();
    await onStateChanged(handler);
    expect(listen).toHaveBeenLastCalledWith('state-changed', expect.any(Function));
    await onOpenSettings(handler);
    expect(listen).toHaveBeenLastCalledWith('open-settings', handler);
    await onOpenReminderPanel(handler);
    expect(listen).toHaveBeenLastCalledWith('open-reminder-panel', handler);
  });
});
