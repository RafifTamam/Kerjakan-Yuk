// Titik masuk service worker MV3. Logika runtime (storage, alarm,
// notifikasi, badge) ditambahkan pada commit berikutnya.
chrome.runtime.onInstalled.addListener(() => {
  console.info('Kerjakan Yuk: ekstensi terpasang.');
});
