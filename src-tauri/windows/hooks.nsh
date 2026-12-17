; Hook installer NSIS untuk Kerjakan Yuk (PRD F-22).
;
; Saat uninstall interaktif, pengguna ditanya apakah data lokal ikut dihapus.
; Data TIDAK PERNAH dihapus tanpa persetujuan eksplisit:
; - uninstall senyap (/S) selalu mempertahankan data;
; - hanya jawaban "Ya" pada kotak dialog yang menghapus data.
; Upgrade/pemasangan ulang tidak menyentuh folder data sama sekali.

!macro NSIS_HOOK_PREUNINSTALL
  ; Entri autostart selalu dihapus: aplikasinya sendiri memang sedang dihapus.
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Kerjakan Yuk"
  ; Mode senyap: jangan hapus data apa pun (tidak ada jawaban eksplisit).
  IfSilent kerjakan_yuk_keep_data
  MessageBox MB_YESNO|MB_ICONQUESTION "Hapus juga data lokal Kerjakan Yuk?$\r$\n$\r$\nYa = hapus daftar tugas, History, dan pengaturan.$\r$\nTidak = pertahankan data Anda untuk instalasi berikutnya." IDNO kerjakan_yuk_keep_data
    RMDir /r "$APPDATA\com.kerjakanyuk.desktop"
  kerjakan_yuk_keep_data:
!macroend
