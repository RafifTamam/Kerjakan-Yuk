# Product Requirements Document (PRD)
# Kerjakan Yuk — Aplikasi To-Do List Desktop Windows

**Versi dokumen:** 1.0  
**Tanggal:** 18 Oktober 2026  
**Status:** Spesifikasi berdasarkan keputusan pengguna  
**Platform target:** Windows 11, penggunaan pribadi  
**Teknologi yang disetujui:** Tauri v2, Vanilla TypeScript, Vite, CSS biasa

---

## 1. Ringkasan Produk

**Kerjakan Yuk** adalah aplikasi to-do list desktop yang kecil, ringan, minimalis, dan selalu mudah dipanggil pada Windows 11. Aplikasi dibuat untuk mencatat tugas kuliah maupun kegiatan pribadi tanpa memaksa pengguna berpindah ke aplikasi besar atau melalui banyak langkah.

Aplikasi menggunakan jendela desktop standar Windows dengan ukuran awal 360 × 560 piksel, dapat diubah ukurannya, berada di sudut kanan atas saat pertama kali dibuka, dan selalu berada di atas jendela aplikasi lain. Posisi dan ukuran terakhir disimpan. Tombol X menyembunyikan jendela ke system tray/Notification Area; aplikasi tetap berjalan agar pengingat dapat diproses. Tombol minimalkan Windows tetap berperilaku normal. Aplikasi benar-benar berhenti jika pengguna memilih **Keluar** dari menu ikon system tray.

Fitur utama mencakup penambahan tugas dengan nama dan tenggat opsional, pengurutan berdasarkan tenggat, pengingat H-1 pada pukul 09.00, penundaan pengingat selama satu atau dua jam, daftar History untuk tugas selesai selama tujuh hari, serta ekspor/impor data tugas dalam format JSON. Data disimpan hanya secara lokal. Aplikasi tidak memiliki akun, backend, sinkronisasi cloud, analitik, atau telemetri.

## 2. Masalah yang Ingin Diselesaikan

Pengguna membutuhkan tempat pencatatan tugas yang:

- dapat diakses cepat tanpa membuka aplikasi produktivitas besar;
- tidak mengganggu pekerjaan pada aplikasi lain;
- memberi pengingat berdasarkan tenggat tanggal;
- mudah dipahami sekilas dan tidak dipenuhi fitur yang tidak dibutuhkan;
- tetap ringan, berjalan di latar belakang melalui system tray, dan menyimpan data secara persisten.

## 3. Tujuan Produk

1. Membuat penambahan tugas sesingkat mungkin.
2. Menjaga antarmuka kecil, minimalis, berbahasa Indonesia, dan nyaman digunakan.
3. Membantu pengguna memperhatikan tugas yang mendekati tenggat tanpa sistem prioritas yang rumit.
4. Menjaga data tugas secara lokal dan menyediakan ekspor/impor yang aman.
5. Menjalankan aplikasi otomatis ketika pengguna masuk ke Windows, sambil memungkinkan jendela disembunyikan ke system tray.
6. Memastikan tindakan penting—terutama penyelesaian, penghapusan, dan penggantian data saat impor—memiliki perilaku yang dapat diprediksi.

## 4. Bukan Tujuan (Non-Goals)

Versi pertama tidak mencakup:

- akun pengguna, login, sinkronisasi cloud, server, atau kolaborasi;
- dukungan macOS atau Linux;
- aplikasi mobile atau antarmuka web;
- kategori, proyek, label, subtugas, tugas berulang, prioritas, estimasi durasi, atau pencarian;
- pelacakan kebiasaan, kalender penuh, analitik produktivitas, atau laporan;
- pintasan keyboard global;
- pengingat untuk tugas tanpa tenggat;
- tombol tunda langsung di toast notifikasi Windows. Pengguna akan mengeklik notifikasi untuk membuka aplikasi, lalu menunda dari panel pengingat di dalam aplikasi.

## 5. Pengguna dan Skenario Utama

**Pengguna utama:** satu pengguna pribadi di Windows 11.

Skenario utama:
1. Windows dimulai dan Kerjakan Yuk berjalan otomatis dengan jendela utama terlihat.
2. Pengguna menambahkan nama tugas dan, bila sudah diketahui, memilih tenggat dari kalender kecil.
3. Tugas muncul sebagai kartu dan otomatis diurutkan berdasarkan tenggat.
4. Pada waktu yang ditetapkan, aplikasi memberi pengingat melalui notifikasi bawaan Windows.
5. Jika pengguna mengeklik notifikasi, aplikasi menampilkan jendela dan panel pengingat yang relevan.
6. Pengguna dapat menunda pengingat satu atau dua jam selama penundaan tidak melewati batas tenggat yang berlaku.
7. Setelah tugas selesai, pengguna mengonfirmasi tindakan; tugas dipindah ke History.
8. Tugas di History dapat dipulihkan sebelum dihapus otomatis tujuh hari setelah penyelesaian.
9. Pengguna dapat mengekspor atau mengimpor daftar tugas melalui Pengaturan.

## 6. Platform dan Arsitektur yang Disetujui

### 6.1 Target

- Windows 11, x64 sebagai target distribusi pertama.
- Penggunaan pribadi, tanpa server atau akun.
- Aplikasi dibundel dengan installer Windows `.exe` berbasis NSIS.

### 6.2 Stack

- **Desktop shell:** Tauri v2.
- **Bahasa frontend:** TypeScript.
- **Tooling frontend:** Vite.
- **UI:** Vanilla TypeScript tanpa React, Vue, atau Svelte.
- **Styling:** CSS biasa, tanpa utility CSS framework kecuali benar-benar dibutuhkan dan disetujui.
- **Penyimpanan:** file JSON lokal pada direktori data aplikasi Windows. Plugin Store resmi Tauri dapat digunakan sebagai penyimpanan persisten bila sesuai dengan model data dan kebutuhan ekspor/impor.
- **Startup:** plugin autostart Tauri untuk berjalan saat pengguna masuk ke Windows.
- **Notifikasi:** plugin notifikasi resmi Tauri untuk toast Windows, dengan penanganan klik yang diuji pada aplikasi terpasang.
- **System tray:** API tray Tauri v2.
- **Paket installer:** NSIS `.exe`.

Implementasi harus menggunakan API/plugin Tauri v2 yang kompatibel dan memeriksa dokumentasi versi yang benar. Jangan menyalin pola API Tauri v1 yang sudah usang.

Dokumentasi teknis resmi:
- [Tauri v2 — Autostart](https://v2.tauri.app/plugin/autostart/)
- [Tauri v2 — Notifications](https://v2.tauri.app/plugin/notification/)
- [Tauri v2 — Store](https://v2.tauri.app/plugin/store/)
- [Tauri v2 — System Tray](https://v2.tauri.app/learn/system-tray/)
- [Tauri v2 — Window Configuration](https://v2.tauri.app/reference/config/)
- [Tauri v2 — Windows Installer](https://v2.tauri.app/distribute/windows-installer/)

### 6.3 Prinsip implementasi

- Utamakan dependensi sedikit dan kode yang mudah dirawat.
- Hindari polling intensif; gunakan penjadwalan waktu berikutnya dan pemeriksaan saat startup/resume/perubahan data.
- Jangan menjalankan proses kedua jika aplikasi yang sama masih aktif.
- Semua akses data lokal dan kemampuan plugin harus menggunakan permission/capability Tauri yang sesempit mungkin.
- Jangan menganggap notifikasi berhasil hanya karena pemanggilan fungsi tidak melempar error; cek izin, tangani kegagalan, dan tampilkan status yang bisa dipahami pengguna.

## 7. Navigasi dan Perilaku Jendela

### 7.1 Jendela utama

- Judul aplikasi: **Kerjakan Yuk**.
- Menggunakan bingkai dan title bar standar Windows.
- Ukuran awal: **360 × 560 piksel**.
- Lokasi awal: **kanan atas layar**, dengan jarak aman dari tepi layar dan taskbar.
- Selalu berada di atas aplikasi/jendela lain (*always on top*).
- Dapat diubah ukuran dan posisi oleh pengguna.
- Ukuran serta posisi terakhir disimpan dan dipulihkan saat aplikasi dibuka kembali.
- Jangan memulihkan koordinat yang membuat seluruh jendela berada di luar layar; jika konfigurasi monitor berubah, tempatkan kembali dengan aman.
- Daftar kartu dapat di-scroll jika tidak cukup ruang.
- Jangan memakai jendela transparan khusus atau custom chrome; tampilan bingkai tetap standar Windows.

### 7.2 Tombol dan siklus hidup

- **X (Close):** menyembunyikan jendela ke system tray; tidak menghentikan proses.
- **Minimalkan:** berfungsi normal, masuk ke taskbar Windows.
- **Ikon system tray:** tersedia saat aplikasi hidup di latar belakang. Aktivasi ikon menampilkan kembali jendela aplikasi yang sama, bukan membuat jendela/proses duplikat.
- **Klik kanan ikon tray:** menu minimal berisi **Tampilkan Kerjakan Yuk**, **Pengaturan**, dan **Keluar**.
- **Keluar:** menghentikan aplikasi sepenuhnya. Pengingat tidak diproses ketika aplikasi benar-benar berhenti. Pengingat relevan yang terlewat akan diperiksa ketika aplikasi berikutnya berjalan.
- **Autostart:** aplikasi dikonfigurasi berjalan otomatis saat pengguna masuk ke Windows dan langsung menampilkan jendela utama pada startup biasa.
- Tidak ada pintasan keyboard global.

### 7.3 Single-instance

Jika pengguna menjalankan aplikasi lagi ketika proses pertama masih hidup, aplikasi harus menampilkan/fokuskan jendela yang sudah ada. Jangan membuka jendela kedua atau membuat dua scheduler pengingat.

## 8. Struktur UI dan Desain Visual

### 8.1 Halaman utama

Konten utama harus tetap minimal:
- daftar kartu tugas aktif;
- tombol **Tambah Tugas**;
- satu tombol ikon panah melingkar/sederhana untuk berpindah ke History;
- indikator kecil yang diperlukan pada kartu, bukan panel dashboard tambahan.

Tidak perlu menambah judul besar, statistik, grafik, kalender penuh, kolom pencarian, atau widget lain pada halaman utama.

### 8.2 Kartu tugas

- Kartu memiliki sudut membulat.
- Menampilkan nama tugas, tanggal tenggat bila ada, label relatif, dan kontrol penyelesaian.
- Tugas tanpa tenggat tetap dapat ditambahkan dan tampil setelah tugas bertenggat.
- Ikon edit baru terlihat saat pointer diarahkan ke kartu.
- Tenggat dapat diedit langsung dari daftar melalui kalender kecil yang muncul saat tanggal ditekan.
- Penghapusan dapat dilakukan dari kontrol kartu yang tidak mengacaukan tampilan; konfirmasi diperlukan.
- Checkbox/ikon centang digunakan untuk menandai tugas selesai; tindakan memerlukan konfirmasi.

### 8.3 Form tambah tugas

Tekan **Tambah Tugas** untuk menampilkan form inline di jendela utama—bukan jendela terpisah. Form berisi:
- input nama tugas (wajib);
- pilihan tenggat opsional menggunakan kalender pop-up kecil;
- tombol **Simpan**;
- tombol **Batal**.

Setelah berhasil disimpan, form menutup dan kartu tugas muncul di daftar. Berikan validasi yang jelas bila nama kosong. Jangan memaksa pengguna memilih tenggat.

### 8.4 Edit tugas

- Ikon edit muncul saat pointer diarahkan ke kartu.
- Klik ikon membuat nama tugas dapat diedit pada kartu yang sama.
- Tenggat diedit langsung dari daftar melalui kalender pop-up kecil.
- Pengubahan disimpan hanya ketika pengguna mengonfirmasi/mengakhiri input sesuai affordance yang terlihat; sediakan cara membatalkan edit tanpa mengubah data.
- Ketika tenggat berubah, pengingat lama harus dibatalkan/dihitung ulang.

### 8.5 History

- Dibuka lewat satu tombol ikon sederhana pada jendela utama.
- Kartu menggunakan gaya visual yang konsisten dengan kartu tugas aktif.
- Tampilkan nama tugas, tenggat aslinya bila ada, dan tanggal tugas diselesaikan.
- Tugas terbaru selesai ditampilkan paling atas.
- Sediakan aksi **Pulihkan** untuk mengembalikan tugas ke daftar aktif dengan tenggat aslinya; tanggal penyelesaian dibersihkan saat dipulihkan.
- Tidak ada penghapusan permanen manual dari History.
- Tugas di History dihapus otomatis tujuh hari setelah waktu penyelesaian.
- Jika aplikasi tidak berjalan ketika batas tujuh hari terlewati, pembersihan dilakukan saat aplikasi kembali berjalan, sebelum History ditampilkan.

### 8.6 Pengaturan

Pengaturan harus ringkas dan dapat diakses dari menu ikon system tray. Isinya:
- pilihan tema: **Gelap**, **Terang**, **Ikuti Windows**;
- area **History** untuk mengakses/mengelola tampilan History bila dibutuhkan;
- **Ekspor data**;
- **Impor data**;
- status izin notifikasi dan arahan mengaktifkannya di pengaturan Windows jika notifikasi dimatikan.

Jangan menambahkan banyak preferensi lain tanpa persetujuan pengguna. Ukuran/posisi jendela disimpan otomatis, bukan dijadikan kontrol pengaturan utama.

### 8.7 Tema dan warna

Tema awal harus mengikuti tema Windows.

**Tema gelap**
- Latar utama: `#1E1E2E`.
- Kartu: `#252630`.
- Teks utama: `#E0E0E0`.
- Aksen: `#6C5CE7`.
- Penanda selesai: `#00B894`.

**Tema terang**
- Latar utama: `#F4F5F9`.
- Kartu: `#FFFFFF`.
- Teks utama: `#242436`.
- Aksen: `#6C5CE7`.
- Penanda selesai: `#00B894`, dengan kontras yang memadai.

**Ikuti Windows**
- Mengikuti mode terang/gelap yang dilaporkan sistem dan memperbarui UI ketika preferensi sistem berubah jika memungkinkan.

Simpan pilihan tema pengguna secara lokal. Jangan mengurangi keterbacaan demi konsistensi warna; pastikan warna merah untuk tugas terlambat tetap terlihat baik pada tema gelap maupun terang.

### 8.8 Gerak dan aksesibilitas

- Gunakan transisi singkat, halus, dan ringan untuk form, kartu, pergantian daftar, serta panel pengingat.
- Hindari animasi dekoratif terus-menerus, efek blur berat, animasi partikel, atau efek yang membebani WebView.
- Hormati preferensi sistem untuk mengurangi gerakan bila tersedia.
- Gunakan ukuran teks yang tetap terbaca saat jendela kecil.
- Fokus keyboard harus jelas untuk input, simpan, batal, tombol kartu, kalender, dan dialog konfirmasi.
- Sediakan label/tooltip Bahasa Indonesia untuk ikon yang maknanya tidak jelas.

## 9. Persyaratan Fungsional

Prioritas: **P0 = wajib untuk MVP**, **P1 = tetap bagian versi pertama tetapi bukan alur inti**.

### F-01 — Tambah tugas (P0)
- Pengguna bisa menambahkan tugas dengan nama wajib dan tenggat opsional.
- Pengisian dilakukan dalam form inline di jendela utama.
- Enter boleh menyimpan hanya bila perilakunya tidak mengganggu input kalender; tombol Simpan tetap tersedia.
- Nama kosong ditolak dengan pesan validasi singkat.
- Tugas baru disimpan persisten sebelum UI menganggap proses berhasil.

### F-02 — Urutkan tugas aktif (P0)
Urutan default:
1. Tugas bertenggat yang paling dekat terlebih dahulu.
2. Tanggal tenggat berikutnya menyusul.
3. Jika tenggat dua tugas sama, tugas yang dibuat lebih dahulu berada di atas.
4. Tugas tanpa tenggat selalu berada paling bawah; tugas tanpa tenggat juga mengikuti urutan waktu pembuatan.

### F-03 — Tanggal dan label relatif (P0)
- Format tanggal tampilan mengikuti preferensi Windows/Indonesia; contoh yang diinginkan: **18 Okt 2026**.
- Tambahkan label relatif seperti **Hari ini**, **Besok**, dan **Terlambat** jika relevan.
- Tenggat hanya berupa tanggal, tanpa waktu per tugas.
- Tugas tanpa tenggat tidak memperoleh label terlambat.

### F-04 — Penanda keterlambatan (P0)
- Tugas belum selesai dianggap terlambat setelah tanggal tenggat berlalu, yaitu ketika tanggal lokal sistem sudah melewati tanggal tenggat.
- Keterlambatan ditandai jelas dengan warna merah pada label tanggal dan penanda visual kartu/nama yang cukup terlihat, tanpa membuat teks sulit dibaca.
- Tidak ada pengingat berulang khusus untuk tugas terlambat selain rangkuman pengingat yang memang terlewat sesuai aturan pada bagian 10.

### F-05 — Edit nama dan tenggat (P0)
- Nama dan tanggal tenggat dapat diperbarui.
- Perubahan tenggat segera menghitung ulang jadwal pengingat.
- Jika tugas tidak memiliki tenggat, pengguna dapat menambahkan tenggat kemudian.
- Jika tenggat dihapus, tugas kembali tidak memiliki pengingat.

### F-06 — Tandai selesai (P0)
- Pengguna harus mengonfirmasi sebelum tugas ditandai selesai.
- Setelah dikonfirmasi, tugas pindah dari daftar aktif ke History.
- Catat waktu/tanggal penyelesaian secara lokal.
- Batalkan semua pengingat yang masih terjadwal untuk tugas tersebut.

### F-07 — History dan pemulihan (P0)
- History menampilkan tanggal selesai dan tenggat aslinya bila ada.
- Tugas dapat dipulihkan ke daftar aktif dengan tenggat aslinya.
- Saat dipulihkan, status selesai dan tanggal penyelesaian dihapus; waktu pembuatan awal tetap dipertahankan agar aturan urutan berdasarkan waktu dibuat konsisten.
- Tugas History dihapus otomatis tujuh hari setelah selesai.
- Tidak ada tombol untuk menghapus permanen dari History.

### F-08 — Hapus tugas aktif + Undo (P0)
- Hanya tugas aktif yang dapat dihapus manual.
- Tampilkan dialog konfirmasi sebelum menghapus.
- Setelah dikonfirmasi, tampilkan opsi **Urungkan** selama **5 detik**.
- Jika Undo dipilih dalam 5 detik, pulihkan tugas ke daftar aktif beserta nama, tenggat, dan waktu pembuatan aslinya.
- Setelah jendela 5 detik berakhir, tugas yang dihapus tidak lagi dapat dipulihkan melalui UI.
- Aksi Undo hanya diperlukan untuk penghapusan, bukan edit atau penandaan selesai.

### F-09 — Pengingat H-1 (P0)
- Jadwal standar: pukul **09.00 waktu lokal Windows, sehari kalender sebelum tenggat**.
- Semua tugas aktif dengan tenggat yang memenuhi syarat menjadi kandidat pengingat.
- Tidak ada pengingat untuk tugas tanpa tenggat.
- Jika tugas selesai sebelum pengingat, pengingatnya dibatalkan.
- Jika tenggat diubah, pengingat lama dibatalkan dan aturan jadwal baru diterapkan.

### F-10 — Tenggat ditambahkan/diubah setelah 09.00 H-1 (P0)
- Jika waktu pengingat reguler pukul 09.00 pada H-1 sudah lewat ketika tenggat tugas baru ditambahkan atau diubah, jadwalkan pengingat pengganti **satu jam setelah tugas dibuat/perubahan tenggat disimpan**.
- Aturan ini tidak berarti setiap tugas baru otomatis memperoleh pengingat: aturan ini hanya berlaku untuk tugas yang mempunyai tenggat dan waktu pengingat H-1 regulernya sudah terlewati.
- Pengingat satu jam setelah pembuatan/perubahan hanya berlaku jika masih masuk akal terhadap tenggat yang akan datang; jika waktu tersebut berada setelah tenggat berlalu, tangani sebagai pengingat terlewat tanpa opsi tunda.

### F-11 — Toast notifikasi Windows (P0)
- Gunakan notifikasi bawaan Windows, bukan sistem notifikasi kustom di luar OS.
- Notifikasi menampilkan nama tugas dan informasi tanggal tenggat.
- Untuk rangkuman beberapa pengingat, tampilkan maksimal tiga nama tugas dan, jika lebih banyak, teks seperti **“dan N tugas lainnya”**.
- Klik notifikasi saat toast masih dapat menerima aktivasi harus menampilkan jendela aplikasi dan panel pengingat di dalam aplikasi.
- Bila izin notifikasi tidak tersedia, tunjukkan status dan instruksi singkat di Pengaturan. Jangan menampilkan dialog yang berulang-ulang.
- Toast Windows tidak mempunyai tombol tunda yang dibutuhkan dalam MVP; penundaan dilakukan dari panel aplikasi.

### F-12 — Rangkuman pengingat terlewat (P0)
- Saat proses aplikasi aktif kembali setelah tidur/hibernasi atau setelah aplikasi ditutup lewat Keluar, periksa pengingat yang terlewat.
- Pengingat terlewat yang masih relevan digabung menjadi satu notifikasi rangkuman; tidak membuat satu toast untuk setiap pengingat yang terlewat.
- Tugas yang tenggatnya sudah lewat tetap boleh muncul dalam rangkuman sesuai keputusan pengguna, tetapi tidak menyediakan opsi tunda.
- Satu kumpulan pengingat terlewat hanya ditampilkan sekali, bukan diulang setiap kali jendela dibuka.
- Pengingat reguler yang jatuh tepat bersamaan dengan rangkuman pengingat terlewat tetap dapat muncul sebagai notifikasi terpisah sesuai keputusan pengguna.
- Pemberitahuan yang tidak dapat dikirim ketika proses berhenti tidak dianggap berhasil dikirim; simpan status pengiriman/penanganan agar aplikasi tidak menggandakan notifikasi tanpa sebab.

### F-13 — Panel pengingat dan tunda (P0)
- Klik notifikasi membuka aplikasi dan menampilkan panel pengingat dalam aplikasi.
- Tiap tugas pengingat dapat ditunda **secara terpisah**.
- Tombol **Tunda** membuka pilihan **1 jam** dan **2 jam**.
- Tunda dapat digunakan berulang kali hanya selama waktu pengingat yang dijadwalkan berikutnya masih sebelum batas tenggat tugas.
- Jangan menampilkan opsi tunda pada tugas yang sudah terlambat atau jika penundaan pilihan akan melewati batas tenggat yang digunakan aplikasi.
- Saat waktu tunda tiba, munculkan pengingat lagi dan sediakan pilihan tunda yang sama jika masih memenuhi syarat.
- Jika tugas diselesaikan atau tenggatnya diubah, hapus atau hitung ulang penundaan sebelumnya.

### F-14 — Pemulihan setelah laptop tidur atau proses berhenti (P0)
- Aplikasi memeriksa pengingat yang terlewat saat startup dan ketika sistem kembali aktif setelah tidur/hibernasi, serta saat scheduler menemukan waktunya telah lewat.
- Jika aplikasi benar-benar dihentikan melalui Keluar, pengingat tidak berjalan saat proses mati. Ketika aplikasi dijalankan kembali, periksa dan tangani pengingat yang terlewat dengan satu rangkuman sesuai aturan di atas.
- Gunakan waktu lokal sistem dan tangani perubahan tanggal/zona waktu secara defensif; jangan terus mengandalkan timer yang dipasang sebelum laptop tidur.

### F-15 — System tray, startup, dan single instance (P0)
- Registrasikan autostart untuk menjalankan aplikasi saat pengguna masuk Windows.
- Startup normal membuka jendela utama langsung.
- X menyembunyikan ke system tray dan menjaga scheduler tetap berjalan.
- Mengaktifkan ikon tray menampilkan jendela yang sudah ada.
- Menu klik kanan memiliki **Tampilkan Kerjakan Yuk**, **Pengaturan**, **Keluar**.
- Keluar menghentikan proses sepenuhnya.
- Peluncuran kedua ketika proses masih hidup hanya menampilkan jendela pertama.

### F-16 — Posisi dan ukuran jendela (P0)
- Mulai pada 360 × 560 piksel dan kanan atas pada peluncuran pertama.
- Simpan posisi/ukuran setelah perubahan dengan cara yang tidak menulis ke disk terlalu sering.
- Pulihkan pada startup berikutnya, kecuali koordinat sudah tidak valid.
- Pertahankan ukuran minimum yang memungkinkan teks tugas dibaca; jangan memaksakan ukuran numerik yang belum disetujui bila pengujian visual menunjukkan teks terpotong.

### F-17 — Tema (P0)
- Sediakan tema Gelap, Terang, dan Ikuti Windows.
- Default pertama kali: Ikuti Windows.
- Pilihan pengguna dipertahankan setelah restart.
- Ikuti Windows harus mendeteksi perubahan tema sistem bila API/platform mengizinkan.

### F-18 — Ekspor data (P1)
- Pengguna dapat mengekspor data tugas sebagai file `.json` melalui Pengaturan dan memilih lokasi file.
- Ekspor mencakup tugas aktif dan History beserta field penting yang diperlukan untuk memulihkan data.
- Ekspor hanya data tugas, tidak mencakup pilihan tema, posisi/ukuran jendela, atau status runtime scheduler.
- Gunakan schema version di file ekspor agar format dapat divalidasi di masa mendatang.

### F-19 — Impor data (P1)
- Pengguna memilih file `.json` melalui Pengaturan.
- Validasi seluruh file sebelum mengubah data saat ini.
- Jika file invalid, rusak, atau tidak memenuhi schema, batal tanpa mengubah data apa pun dan tampilkan pesan Bahasa Indonesia yang bisa ditindaklanjuti.
- Jika file valid, tampilkan ringkasan jumlah tugas aktif dan History yang akan dimasukkan, lalu minta konfirmasi terakhir.
- Impor mengganti seluruh data tugas aktif dan History saat ini dengan data dari file. Pengaturan aplikasi tidak diganti.
- Setelah impor sukses, hitung ulang jadwal pengingat dan bersihkan History yang sudah melewati tujuh hari.
- Jangan menambah duplikat melalui penggabungan karena operasi impor memang mengganti seluruh kumpulan data.

### F-20 — Pembersihan History (P0)
- Pembersihan didasarkan pada timestamp penyelesaian, bukan tanggal tenggat.
- Hapus otomatis ketika usia tugas selesai mencapai tujuh hari.
- Jalankan pembersihan saat startup dan sebelum menampilkan History, lalu jadwalkan pemeriksaan berikutnya dengan biaya rendah.

### F-21 — Status notifikasi Windows (P1)
- Pengaturan menampilkan bila notifikasi Windows tidak diizinkan/tidak dapat dipakai.
- Berikan petunjuk singkat untuk mengaktifkan notifikasi di Pengaturan Windows.
- Tidak boleh menganggap pengiriman sukses jika permission/OS menolak notifikasi.

### F-22 — Uninstall (P1)
- Installer `.exe` menggunakan NSIS.
- Proses uninstall menawarkan pilihan yang jelas: **pertahankan data lokal** atau **hapus data lokal**.
- Jangan menghapus data tanpa persetujuan eksplisit pengguna.
- Proses instalasi/pembaruan biasa tidak boleh menghapus data tugas yang sudah ada.

## 10. Spesifikasi Pengingat — Aturan Waktu

Semua waktu mengikuti jam lokal Windows. Tenggat hanya tanggal, bukan waktu.

### 10.1 Jadwal reguler

Untuk tugas aktif dengan tenggat `D`, waktu pengingat reguler adalah pukul **09.00 pada tanggal kalender D − 1 hari**.

Contoh: tenggat Selasa, pengingat reguler Senin pukul 09.00.

### 10.2 Jika H-1 pukul 09.00 sudah terlewati

Jika tenggat baru ditambahkan atau tanggal tenggat diubah setelah waktu pengingat reguler terlewati, buat jadwal alternatif satu jam setelah waktu pembuatan/perubahan disimpan, sepanjang tugas masih relevan terhadap tenggatnya.

### 10.3 Snooze

- Pilihan: 1 jam atau 2 jam.
- Tiap tugas ditunda secara terpisah.
- Bisa diulang selama jadwal berikutnya belum melewati batas tenggat tugas.
- Tugas yang sudah terlambat tidak dapat ditunda.
- Jika pengingat tertunda dijadwalkan keluar melewati batas tenggat, opsi tersebut tidak tersedia untuk pengingat itu.

### 10.4 Pengingat terlewat

- Saat proses aktif lagi, kumpulkan pengingat yang perlu ditangani sejak pemeriksaan terakhir.
- Kirim satu notifikasi rangkuman untuk kumpulan pengingat terlewat.
- Tampilkan paling banyak tiga nama tugas dan jumlah sisanya.
- Klik toast membuka aplikasi dan panel pengingat.
- Untuk pengingat yang tugasnya sudah terlambat, tampilkan tanpa kontrol Tunda.
- Jangan mengirim rangkuman yang sama berulang kali.

### 10.5 Batas teknis Windows

Notifikasi Windows bergantung pada izin OS, status toast, dan dukungan aktivasi versi Tauri/plugin yang digunakan. Integrasikan listener klik notifikasi sebelum mengirim toast dan uji dari installer terpasang. Dokumentasi Tauri mencatat bahwa pada Windows, event klik toast dapat hanya dilaporkan selagi toast masih berada di layar, tidak selalu setelah berpindah ke Action Center. Pengujian harus memastikan perilaku yang tersedia dan mendokumentasikan batas tersebut; jangan mengklaim klik dari Action Center berfungsi bila tidak diverifikasi.

## 11. Model Data

Data runtime dapat disimpan sebagai JSON dalam direktori data aplikasi. File ekspor memiliki schema yang terversi. Contoh struktur konseptual:

```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-10-18T09:00:00.000Z",
  "tasks": [
    {
      "id": "uuid",
      "title": "Menyelesaikan tugas kuliah",
      "dueDate": "2026-10-20",
      "createdAt": "2026-10-18T02:00:00.000Z",
      "completedAt": null,
      "status": "active"
    }
  ]
}
```

Catatan model:
- `id`: ID unik yang stabil.
- `title`: nama tugas non-kosong.
- `dueDate`: string tanggal ISO `YYYY-MM-DD` atau `null` jika tanpa tenggat. Simpan sebagai tanggal kalender, bukan timestamp UTC, agar tidak bergeser karena zona waktu.
- `createdAt`: timestamp ISO untuk urutan pada tanggal tenggat sama.
- `completedAt`: timestamp ISO atau `null`.
- `status`: `active` atau `completed`.
- Jangan menyimpan password, token, atau data personal yang tidak dibutuhkan.
- Pengingat runtime harus diturunkan dari data tugas dan aturan penjadwalan, bukan menjadi sumber kebenaran tunggal yang mudah usang. Bila status tunda perlu persisten saat proses hidup/hibernasi, simpan timestamp pengingat berikutnya per tugas dan validasi ulang saat startup/resume.
- Nama properti internal boleh disesuaikan dengan implementasi, tetapi data ekspor perlu schema konsisten dan terversi.

## 12. Penyimpanan, Konsistensi, dan Pemulihan

- Simpan data setelah tiap operasi penting: tambah, edit, hapus, selesai, pulihkan, impor, dan perubahan jadwal tunda.
- Penulisan harus tahan terhadap kegagalan: jika validasi atau penulisan gagal, pertahankan data lama dan berikan pesan error.
- Hindari perubahan sebagian saat impor; validasi dulu, lalu ganti data dalam satu langkah logis.
- Jangan membiarkan data JSON corrupt membuat aplikasi gagal dibuka tanpa penjelasan. Sediakan pesan error yang jelas dan jangan menimpa file rusak secara diam-diam.
- Simpan pilihan tema serta posisi/ukuran jendela sebagai preferensi terpisah dari ekspor tugas.
- Tidak ada backup otomatis. Ekspor manual adalah cara pengguna membuat salinan data.

## 13. Privasi dan Keamanan

- Fitur inti harus berjalan offline dan tidak memerlukan koneksi internet.
- Tidak ada server, akun, analytics, telemetry, pelacakan perilaku, atau pengiriman tugas ke layanan pihak ketiga.
- Batasi Tauri capabilities/permissions hanya pada kebutuhan UI, penyimpanan, autostart, notification, tray, dan file dialog ekspor/impor.
- Baca file impor sebagai data tidak tepercaya: validasi ukuran yang wajar, tipe data, schema, ID, tanggal, dan status sebelum dipakai.
- Jangan menjalankan isi file impor sebagai kode.
- Tampilkan konfirmasi yang jelas sebelum mengganti kumpulan data.
- Jangan menghapus data pada uninstall tanpa pilihan pengguna.

## 14. Non-Functional Requirements

### NFR-01 — Ringan
- Tidak menggunakan framework UI besar.
- Tidak menggunakan polling yang rapat, animasi berjalan terus-menerus, atau dependensi tidak perlu.
- Scheduler memakai timer/jadwal berikutnya dan pemeriksaan pada startup/resume/perubahan relevan.
- Tidak ada server lokal atau proses backend eksternal yang tidak perlu.

### NFR-02 — Responsif
- Operasi UI umum—buka panel, tambah kartu, menyelesaikan tugas, pindah ke History—terasa langsung pada laptop Windows 11 yang wajar.
- Animasi singkat dan tidak menghalangi input.
- Scroll tetap lancar saat daftar tumbuh menjadi ratusan tugas.

### NFR-03 — Keandalan
- Data bertahan setelah proses ditutup paksa secara normal, restart Windows, dan pembaruan aplikasi.
- Satu kesalahan notifikasi tidak membuat scheduler berhenti untuk semua tugas.
- Penanganan tanggal tidak boleh bergeser satu hari karena konversi zona waktu.
- Scheduler memeriksa ulang status tugas sebelum menampilkan pengingat untuk mencegah tugas yang sudah selesai tetap diingatkan.

### NFR-04 — Bahasa dan aksesibilitas
- Semua teks UI, dialog, pesan error, notifikasi, serta menu menggunakan Bahasa Indonesia.
- Format tanggal/tampilan mengikuti locale Windows, dengan contoh seperti `18 Okt 2026`; label relatif juga ditampilkan.
- Tombol ikon memiliki tooltip/label aksesibel.
- Pastikan fokus keyboard dan kontras cukup pada kedua tema.

### NFR-05 — Kompatibilitas
- Target utama Windows 11.
- Periksa dependency dan konfigurasi build pada Windows yang mendukung toolchain Tauri v2.
- Notifikasi native harus diuji dalam aplikasi terinstal, tidak hanya pada mode dev.

## 15. Penanganan Error dan Edge Cases

Aplikasi harus menangani setidaknya:

1. Nama tugas kosong saat Simpan.
2. Pengguna membatalkan form tambah/edit.
3. Tanggal tenggat dihapus atau diubah setelah scheduler dibuat.
4. Tugas ditandai selesai ketika pengingatnya sudah dijadwalkan.
5. Aplikasi tidur melewati jadwal pengingat lalu kembali aktif.
6. Aplikasi dihentikan dari menu Keluar lalu dibuka kembali.
7. Beberapa pengingat terlewat dalam rentang waktu yang sama.
8. Notifikasi Windows tidak diizinkan atau gagal dikirim.
9. Toast notifikasi sudah hilang sebelum diklik.
10. File impor invalid/corrupt/schema tidak cocok.
11. Impor valid menggantikan semua data setelah konfirmasi.
12. File data utama tidak dapat ditulis atau dibaca.
13. Monitor/posisi layar berubah, membuat posisi jendela terakhir tidak valid.
14. Aplikasi diluncurkan berulang kali sementara proses pertama masih berjalan.
15. Tugas selesai bertahan di History selama tujuh hari dan dibersihkan saat waktunya tiba.
16. Pengguna memilih uninstall dan memilih apakah data lokal dipertahankan atau dihapus.

## 16. Kriteria Penerimaan (Acceptance Criteria)

MVP dianggap memenuhi PRD bila seluruh kriteria P0 berikut lulus.

### Jendela dan tray
- [ ] Saat login Windows, aplikasi memulai otomatis dan jendela utama muncul.
- [ ] Startup pertama menempatkan jendela di kanan atas dengan ukuran awal 360 × 560.
- [ ] Jendela selalu di atas jendela lain.
- [ ] Ukuran/posisi disimpan dan dipulihkan.
- [ ] X menyembunyikan ke system tray tanpa menghentikan scheduler.
- [ ] Minimize bekerja normal ke taskbar.
- [ ] Klik ikon tray menampilkan jendela yang sama.
- [ ] Menu tray berisi Tampilkan Kerjakan Yuk, Pengaturan, dan Keluar.
- [ ] Keluar menghentikan proses, dan peluncuran berikutnya tidak meninggalkan proses duplikat.
- [ ] Menjalankan aplikasi kedua ketika proses pertama aktif menampilkan instance yang ada.

### Tugas dan History
- [ ] Bisa menambahkan nama tugas dengan tenggat atau tanpa tenggat.
- [ ] Daftar otomatis diurutkan berdasarkan tenggat terdekat, lalu waktu pembuatan; tugas tanpa tenggat paling bawah.
- [ ] Tanggal menunjukkan format sesuai Windows dan label relatif yang sesuai.
- [ ] Tugas terlambat ditandai merah mulai tanggal setelah tenggat berlalu.
- [ ] Nama/tenggat bisa diedit.
- [ ] Penyelesaian memerlukan konfirmasi dan memindahkan tugas ke History.
- [ ] History menampilkan tanggal selesai, terbaru di atas, dan memiliki aksi pulihkan.
- [ ] Pulihkan mempertahankan tenggat asli dan menghapus status selesai.
- [ ] History otomatis dibersihkan setelah tujuh hari.
- [ ] Penghapusan tugas aktif memerlukan konfirmasi dan Undo tersedia selama lima detik.

### Pengingat
- [ ] Pengingat reguler dijadwalkan pukul 09.00 pada H-1.
- [ ] Jika waktu H-1 pukul 09.00 telah terlewati saat tenggat baru ditambahkan/diubah, pengingat alternatif dijadwalkan satu jam setelah tindakan.
- [ ] Tugas tanpa tenggat tidak mendapat pengingat.
- [ ] Menyelesaikan tugas membatalkan pengingatnya.
- [ ] Mengubah tenggat menghitung ulang pengingat.
- [ ] Klik toast yang masih aktif menampilkan jendela dan panel pengingat, sesuai dukungan native Windows yang tersedia.
- [ ] Tunda membuka pilihan 1 jam dan 2 jam dan berlaku per tugas.
- [ ] Penundaan berulang hanya tersedia selama belum melewati batas tenggat.
- [ ] Pengingat yang terlewat saat tidur/keluar ditangani setelah aplikasi aktif kembali sebagai satu rangkuman.
- [ ] Rangkuman menunjukkan maksimal tiga nama tugas, lalu jumlah sisanya.
- [ ] Tugas terlambat yang ditampilkan dari pengingat terlewat tidak mempunyai opsi tunda.
- [ ] Jika notifikasi dinonaktifkan, status ditunjukkan di Pengaturan.

### Tema, ekspor/impor, dan data
- [ ] Tema Gelap, Terang, dan Ikuti Windows tersedia; default Ikuti Windows.
- [ ] Pilihan tema bertahan setelah aplikasi dijalankan ulang.
- [ ] Semua data tugas disimpan secara lokal dan bertahan setelah restart.
- [ ] Ekspor menghasilkan JSON ber-schema version, mencakup tugas aktif dan History saja.
- [ ] File impor divalidasi seluruhnya sebelum perubahan data.
- [ ] Impor invalid tidak mengubah data lama.
- [ ] Impor valid menunjukkan ringkasan serta meminta konfirmasi sebelum mengganti data.
- [ ] Pengaturan tidak berubah akibat impor tugas.
- [ ] Uninstall memberi pilihan untuk mempertahankan atau menghapus data lokal.

## 17. Strategi Pengujian

### Unit tests
- Sorting by due date, creation time, dan tugas tanpa tenggat.
- Penentuan status terlambat berdasarkan tanggal lokal.
- Penghitungan jadwal H-1 pukul 09.00.
- Pengingat alternatif satu jam setelah tenggat dibuat/diubah setelah waktu H-1 lewat.
- Snooze 1/2 jam serta pembatasannya di sekitar tenggat.
- Pembatalan pengingat saat tugas selesai atau tenggat dihapus/diubah.
- Kebijakan pemusnahan History setelah tujuh hari.
- Validasi schema impor, termasuk file yang invalid.

### Integration tests
- Persistensi setelah tambah/edit/selesai/pulihkan/hapus.
- Ekspor lalu impor pada profil uji.
- Impor invalid tidak memodifikasi store.
- Satu instance aplikasi.
- Tray Close-vs-Quit lifecycle.
- Startup dan resume scheduler.

### Manual acceptance tests pada Windows 11
- Autostart lewat login pengguna.
- Penempatan jendela kanan atas, always-on-top, resize, persistensi posisi/ukuran.
- System tray dan menu klik kanan.
- Native toast pada installer `.exe` terpasang dan izin notifikasi Windows aktif/nonaktif.
- Aktivasi toast dengan mengekliknya saat masih tampil.
- Penanganan setelah sleep/resume serta setelah Keluar dan dibuka kembali.
- Pengujian tanggal lintas pergantian hari, tugas due-today, overdue, dan tanpa tenggat.
- Uninstall dengan kedua pilihan data.

## 18. Distribusi dan Pengembangan

- Proyek harus dapat dijalankan dengan perintah development yang dijelaskan dalam README.
- Buat skrip untuk menjalankan frontend dan Tauri dalam mode dev, memeriksa TypeScript, menjalankan unit test, dan membangun aplikasi.
- Paket rilis utama: installer Windows `.exe` berbasis NSIS.
- Build/installer tidak boleh menghapus file data pengguna saat upgrade.
- README harus menjelaskan dependensi toolchain Windows yang dibutuhkan, cara dev, cara test, cara build installer, lokasi data lokal, serta perbedaan perilaku dev vs terinstal untuk notifikasi.
- Jangan mengklaim build atau pengujian berhasil bila perintah belum benar-benar dijalankan.

## 19. Definisi Selesai (Definition of Done)

Pengembangan versi pertama selesai bila:

1. Seluruh fitur P0 diimplementasikan dan kriteria penerimaannya diuji.
2. Tidak ada tombol inti yang hanya menjadi dekorasi atau menggunakan placeholder.
3. Data bertahan dan ekspor/impor tervalidasi.
4. Pengingat bekerja untuk jadwal reguler, snooze, sleep/resume, dan startup ulang sesuai aturan yang ditetapkan.
5. Tray, X, minimize, autostart, single-instance, always-on-top, dan persistensi ukuran/posisi diuji pada Windows 11.
6. TypeScript checks, lint jika tersedia, unit tests, dan build produksi dijalankan; semua kegagalan yang tersisa dilaporkan dengan jelas.
7. Installer NSIS `.exe` berhasil dibuat atau, jika tidak bisa dibuat di lingkungan pengembangan, hambatan toolchain dijelaskan beserta perintah yang diperlukan untuk membangun di Windows.
8. README berisi instruksi penggunaan dan pengembangan.
9. Tidak ada koneksi jaringan, telemetri, atau pengiriman data tugas ke pihak ketiga.

---

## 20. Prinsip Implementasi yang Tidak Boleh Dilanggar

1. Jangan menambahkan fitur di luar PRD hanya karena dianggap umum pada aplikasi to-do list.
2. Jangan mengganti keputusan UI/UX atau jadwal pengingat dengan asumsi baru tanpa menjelaskan konflik dan memilih perilaku paling dekat dengan kebutuhan yang tertulis.
3. Jangan menyimpan tenggat berupa timestamp UTC; gunakan nilai tanggal kalender agar tanggal tidak bergeser karena zona waktu.
4. Jangan membuat impor bersifat merge: impor harus mengganti semua data tugas setelah validasi dan konfirmasi.
5. Jangan membuat tombol X menghentikan proses; hanya perintah Keluar yang menghentikan aplikasi.
6. Jangan mengirim data tugas ke internet.
7. Jangan menganggap toast, autostart, tray, atau installer berfungsi hanya berdasarkan keberhasilan build; uji perilaku pada Windows 11.
8. Jika ada kendala nyata pada kemampuan native Windows/Tauri, dokumentasikan temuan, beri fallback minimal yang tidak mengubah tujuan produk, dan jangan mengklaim fungsi selesai jika belum terverifikasi.
