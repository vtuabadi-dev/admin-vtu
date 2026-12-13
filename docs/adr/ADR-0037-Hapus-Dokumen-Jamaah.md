# ADR-0037 — Hapus Dokumen Jamaah

**Status** — Disetujui Product Owner

## Evidence Used

- E-001 — Halaman `/admin/dokumen` menampilkan aksi mata pada setiap slot unggahan. API unggah menyimpan referensi file pada `DokumenItem.fileUrl`.
- E-002 — Matriks izin `dokumen:delete` saat ini mengizinkan `super_admin` dan `admin_operasional`. `admin_dokumen` dan `admin_manifest` dapat mengunggah tetapi tidak memiliki izin hapus.
- E-003 — Unggahan paspor dan halaman endorsement memakai jenis `paspor` yang sama. Unggahan halaman kedua dapat menimpa referensi halaman pertama pada record dokumen.

## Keputusan yang diusulkan

- Tambah tombol hapus di sebelah tombol mata untuk slot yang berisi dokumen. Minta konfirmasi dengan nama jamaah dan jenis dokumen.
- Gunakan izin `dokumen:create` yang sama dengan endpoint unggah. Semua pengguna yang dapat menginput dokumen dapat menghapus unggahan.
- Pindahkan file terpilih ke Sampah Google Drive. Gunakan referensi yang tersimpan di server dan periksa apakah file masih dipakai dokumen lain sebelum memindahkannya. Selesaikan pengosongan slot setelah penanganan file berhasil. Pertahankan data profil Jamaah yang sudah tersimpan.
- Untuk paspor dengan endorsement, simpan kedua file dengan referensi terpisah. Nama paspor bersumber dari halaman endorsement dan data lainnya tetap berasal dari halaman utama.
- Aksi hapus pada kolom Paspor mengosongkan kolom dan memindahkan kedua file yang masih terhubung ke Sampah Google Drive. File lama yang sudah kehilangan referensi perlu identifikasi tersendiri sebelum dihapus.
- Catat aksi penghapusan dan tampilkan kegagalan penyimpanan dengan jelas agar operator dapat mencoba ulang.

## Evidence Summary

- Evidence Collected — E-001, E-002, E-003
- Evidence Tier — Tier 1 (inspeksi kode)
- Confidence Level — CONFIRMED untuk perilaku yang ada
- Decision Gate — Disetujui Product Owner
- Implementation Recommendation — Proceed Coding
