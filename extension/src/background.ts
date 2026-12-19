// Titik masuk service worker MV3. Seluruh listener didaftarkan secara
// sinkron di top-level sesuai syarat MV3; logika runtime ada di
// core/backgroundController.ts dan di sini hanya melakukan wiring ke API
// chrome.*.
import {
  BackgroundController,
  type ActionAdapter,
  type AlarmAdapter,
  type NotificationAdapter,
  type RuntimeAdapter,
} from './core/backgroundController';
import { ExtensionStorage, type StorageArea } from './core/storage';

const storageArea: StorageArea = {
  get: (keys) => chrome.storage.local.get(keys),
  set: (items) => chrome.storage.local.set(items),
  remove: (keys) => chrome.storage.local.remove(keys),
};

const alarmAdapter: AlarmAdapter = {
  create: (name, info) => chrome.alarms.create(name, { when: info.when }),
  clear: (name) => chrome.alarms.clear(name),
};

const notificationAdapter: NotificationAdapter = {
  create: (id, options) =>
    chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: options.iconUrl,
      title: options.title,
      message: options.message,
    }),
  clear: (id) => chrome.notifications.clear(id),
};

const actionAdapter: ActionAdapter = {
  setBadgeText: (details) => chrome.action.setBadgeText(details),
  setBadgeBackgroundColor: (details) => chrome.action.setBadgeBackgroundColor(details),
  ...(typeof chrome.action.setBadgeTextColor === 'function'
    ? {
        setBadgeTextColor: (details: { color: string }) =>
          chrome.action.setBadgeTextColor(details),
      }
    : {}),
};

const runtimeAdapter: RuntimeAdapter = {
  getURL: (path) => chrome.runtime.getURL(path),
  tryOpenUi: async () => {
    try {
      if (typeof chrome.action.openPopup === 'function') {
        await chrome.action.openPopup();
        return;
      }
    } catch {
      // Browser sering menolak openPopup tanpa gestur pengguna langsung.
    }
    try {
      if (typeof chrome.sidePanel?.open === 'function') {
        const win = await chrome.windows.getLastFocused();
        if (typeof win.id === 'number') {
          await chrome.sidePanel.open({ windowId: win.id });
        }
      }
    } catch {
      // sidePanel.open juga dibatasi gestur pengguna; abaikan dengan aman.
    }
  },
};

const controller = new BackgroundController({
  storage: new ExtensionStorage(storageArea),
  alarms: alarmAdapter,
  notifications: notificationAdapter,
  action: actionAdapter,
  runtime: runtimeAdapter,
});

// ---------- Listener top-level sinkron (syarat MV3) ----------

chrome.runtime.onInstalled.addListener((details) => {
  void controller.onInstalled(details.reason);
});

chrome.runtime.onStartup.addListener(() => {
  void controller.onStartup();
});

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  void controller.handleMessage(message).then(
    (response) => sendResponse(response),
    (error: unknown) => {
      const pesan = error instanceof Error ? error.message : String(error);
      sendResponse({ ok: false, error: pesan });
    },
  );
  // Kembalikan true agar channel balasan tetap terbuka sampai sendResponse
  // dipanggil; handleMessage selalu selesai dengan respons terstruktur.
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  void controller.onAlarm(alarm);
});

chrome.notifications.onClicked.addListener((notificationId) => {
  void controller.onNotificationClicked(notificationId);
});

chrome.notifications.onClosed.addListener((notificationId) => {
  controller.onNotificationClosed(notificationId);
});

console.info('Kerjakan Yuk: service worker siap.');
