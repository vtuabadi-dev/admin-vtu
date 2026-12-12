# ADR-0036 — Registrasi Baru pada Peninjauan Invoice

**Status** — Disetujui Product Owner

## Konteks

**Evidence Used**

- E-001 — `POST /api/register` menyimpan formulir sebagai `DRAFT` dengan `leadStatus: BARU` sebelum mencoba mengirim email konfirmasi.
- E-002 — `POST /api/register/payment-proof` membuat baris pembayaran dan mengubah registrasi menjadi `PENDING_REVIEW`. Tabel Peninjauan membaca baris pembayaran dari repository.
- E-003 — `RealtimeProvider` sudah memetakan perubahan `registration_requests` ke event `registration_groups`, yang didengarkan oleh tabel. PR #11 menambahkan pengecekan cadangan setiap 15 detik.

## Keputusan yang diusulkan

1. Setelah formulir berhasil disimpan, tampilkan registrasi pada Peninjauan Invoice dengan status **Menunggu invoice**. Hasil pengiriman email tidak menentukan visibilitas.
2. Gunakan event perubahan database melalui jalur realtime yang sudah ada untuk memuat ulang antrean. Pertahankan pengecekan berkala PR #11 sebagai cadangan.
3. Registrasi yang menunggu invoice tidak otomatis dianggap sudah mengirim pembayaran. Pertahankan aturan verifikasi DP dan pastikan satu registrasi tidak tampil dua kali setelah masuk tahap peninjauan pembayaran.

## Kriteria penerimaan

- Registrasi tampil tanpa refresh manual setelah tersimpan, termasuk jika email gagal dikirim.
- Admin dapat menindaklanjuti penerbitan invoice dari registrasi baru, sementara tindakan verifikasi DP hanya tersedia saat syarat pembayaran yang berlaku sudah terpenuhi.
- Pembaruan realtime dan pengecekan berkala menghasilkan antrean yang konsisten saat pendaftar melanjutkan ke tahap pembayaran.

## Evidence Summary

- Evidence Collected — E-001, E-002, E-003
- Evidence Tier — Tier 1 (inspeksi kode)
- Confidence Level — CONFIRMED untuk alur yang ada
- Decision Gate — Product Owner menyetujui perubahan aturan masuk antrean
- Implementation Recommendation — Proceed Coding
