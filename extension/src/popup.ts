import './styles/extension.css';
import { App, type AppOptions } from './ui/app';
import { errorMessage } from './ui/client';

async function init(): Promise<void> {
  const root = document.querySelector<HTMLElement>('#app');
  if (root === null) return;

  const sidePanelAvailable = typeof chrome.sidePanel?.open === 'function';

  // Cache ID jendela saat inisialisasi. chrome.sidePanel.open wajib dipanggil
  // sinkron di dalam gestur klik, jadi ID harus sudah tersedia sebelum klik.
  let windowId: number | null = null;
  if (sidePanelAvailable) {
    try {
      const currentWindow = await chrome.windows.getCurrent();
      if (typeof currentWindow.id === 'number') {
        windowId = currentWindow.id;
      }
    } catch (error) {
      console.warn(`Kerjakan Yuk: gagal membaca jendela aktif: ${errorMessage(error)}`);
    }
  }

  const options: AppOptions = sidePanelAvailable
    ? {
        openSidePanel: () => {
          if (windowId === null) {
            return Promise.resolve('Side Panel belum siap. Coba lagi.');
          }
          let opening: Promise<void>;
          try {
            // Sengaja tanpa await sebelum pemanggilan agar gestur klik tetap aktif.
            opening = chrome.sidePanel.open({ windowId });
          } catch (error) {
            console.warn(`Kerjakan Yuk: gagal membuka Side Panel: ${errorMessage(error)}`);
            return Promise.resolve('Side Panel tidak dapat dibuka. Coba lagi.');
          }
          return opening.then(
            () => {
              window.close();
              return null;
            },
            (error: unknown) => {
              console.warn(`Kerjakan Yuk: gagal membuka Side Panel: ${errorMessage(error)}`);
              return 'Side Panel tidak dapat dibuka. Coba lagi.';
            },
          );
        },
      }
    : {};

  const app = new App(root, options);

  window.addEventListener('pagehide', () => app.dispose(), { once: true });
  await app.start();
}

void init();
