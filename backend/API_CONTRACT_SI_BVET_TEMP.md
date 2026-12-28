# SI-BVET Temporary API Contract

Tanggal: 2026-04-02
Tujuan: acuan sementara komunikasi frontend-backend.

## Base URL

- `http://localhost:8080/api`

## Authentication

- Header untuk endpoint protected:
  - `Authorization: Bearer <JWT_TOKEN>`
- Token didapat dari endpoint login.
- Endpoint auth tambahan:
  - `PATCH /api/auth/change-password` untuk user yang sedang login.
  - `POST /api/auth/forgot-password` untuk meminta link reset password.
  - `POST /api/auth/reset-password/:id/:token?expires=...&signature=...` untuk menyimpan password baru.

## Global Response Pattern

- Sukses umumnya:
  - `{ "message": "..." }`
  - atau object/list entity langsung (contoh submission list, billing object, lhu object)
- Gagal umumnya:
  - `{ "error": "..." }`

## Role Access

- Public: `/auth/*`
- Protected umum: `/profile`, `/dashboard`
- Superadmin only: `/superadmin/*`
- Admin + superadmin: `/admin/*`
- Customer only: `/customer/*`

## Content-Type by Endpoint

- `application/json`: login, profile update, admin/account, test-services, submission create/update manual, feedback, complaint response, billing create/update.
- `application/json`: juga dipakai untuk change-password, forgot-password, dan reset-password.
- `multipart/form-data`: register customer, upload billing proof, upload LHU, create complaint, submit submission bulk upload, and create BIMTEK/Magang application.
- `multipart/form-data`: import sample template customer dengan path parameter `submission_id`.
- `GET` download file: `/customer/submissions/:submission_id/lhu/download`
- Endpoint import sample template customer: `POST /api/customer/submissions/:submission_id/samples/import`.
- Endpoint create submission bulk upload customer: `POST /api/customer/submissions` dengan field form biasa + file template `file`.
- Template Excel yang diunduh customer menghapus kolom tanggal produksi dan tanggal kedaluwarsa yang sudah tidak digunakan, termasuk dari template lama yang diunggah admin.
- `GET /api/customer/submissions/samples/template?test_service_ids=1,2` menghasilkan template berformat rapi dan membatasi dropdown `Jenis Uji` pada layanan pengujian yang dipilih customer. Dropdown tersedia pada template default maupun template lama yang diunggah admin.
- Draft pengajuan sampel customer disimpan per akun melalui `GET /api/customer/submissions/draft`, `PUT /api/customer/submissions/draft` dengan JSON `{"payload":{...}}`, dan dihapus melalui `DELETE /api/customer/submissions/draft`. Draft otomatis dihapus setelah submission berhasil dibuat. Isi dokumen pendukung tidak disimpan; customer perlu memilih ulang file setelah melanjutkan draft.

### Penolakan pengajuan sampel

- `PATCH /api/admin/submissions/:id/reject` hanya dapat dipakai oleh admin/superadmin yang login untuk pengajuan berstatus `pending_verification`.
- Request JSON wajib berisi `{"reason":"<alasan penolakan maksimal 500 karakter>"}`. Alasan disimpan pada field `rejection_reason` pengajuan, ditampilkan pada detail pengajuan pelanggan, dan disertakan pada notifikasi penolakan.
- Alasan kosong atau melebihi 500 karakter ditolak dengan `400 Bad Request`; pengajuan yang tidak ditemukan mengembalikan `404 Not Found`; status yang tidak sesuai mengembalikan `409 Conflict`.

### Penghapusan pengajuan sampel terverifikasi

- `DELETE /api/admin/submissions/:id` hanya dapat dipakai oleh admin/superadmin yang login.
- Request JSON wajib berisi `{"current_password":"<password akun yang login>","reason":"<alasan maksimal 500 karakter>"}`. Password diperiksa ulang terhadap akun aktif dan tidak disimpan di log.
- Password yang salah mengembalikan `403 Forbidden` agar sesi tetap aktif dan UI dapat menampilkan pesan; sesi/akun admin yang sudah tidak valid mengembalikan `401 Unauthorized`.
- Hanya pengajuan berstatus terverifikasi yang dapat dihapus. Status menunggu verifikasi dan status yang tidak dikenal ditolak oleh backend.
- Penghapusan mencakup sampel, jenis uji, LHU, lampiran, dan tagihan beserta berkas terkait. Pengajuan berstatus selesai (`done`, `completed`, `selesai`) tetap dapat dihapus meskipun tagihannya `paid`; status dan nominal tagihan tetap dicatat pada audit log. Untuk status terverifikasi lain yang belum selesai, tagihan `paid` tetap ditolak dengan `409 Conflict` agar jejak finansial tidak hilang.
- Penghapusan dan audit log (aktor, tiket, pelanggan, status, nominal tagihan, serta alasan) disimpan dalam satu transaksi. Hosting harus menggunakan HTTPS untuk melindungi password autentikasi ulang saat transit.
- Jika penghapusan record berhasil tetapi sebagian berkas storage gagal dibersihkan, API mengembalikan sukses dengan peringatan agar administrator menindaklanjuti cleanup.

### Pembersihan pengajuan sampel berpembayaran terverifikasi (khusus superadmin)

- `GET /api/superadmin/submissions/paid?page=1&per_page=20` hanya dapat dipakai superadmin dan mengembalikan pengajuan sampel yang tagihannya berstatus `paid` beserta data pelanggan dan tagihannya.
- `DELETE /api/superadmin/submissions/:id/paid` hanya dapat dipakai superadmin yang login. Role admin, customer, atau superadmin yang tidak valid ditolak dengan `403 Forbidden`.
- Request JSON wajib berisi `{"current_password":"<password akun superadmin yang login>","reason":"<alasan maksimal 500 karakter>"}` dan direautentikasi dengan aturan yang sama seperti penghapusan pengajuan biasa.
- Hanya pengajuan berstatus terverifikasi yang memiliki tagihan `paid` yang dapat dihapus. Pengajuan tanpa tagihan atau tagihan belum lunas ditolak dengan `409 Conflict`; berkas yang masih dipakai data lain juga ditolak `409 Conflict`.
- Penghapusan permanen mencakup sampel, jenis uji, tagihan lunas, bukti pembayaran, LHU, lampiran, dan seluruh berkas terkait. Audit log mencatat aktor, tiket, pelanggan, status, nominal tagihan, status tagihan, serta alasan.
- Jika penghapusan record berhasil tetapi sebagian berkas storage gagal dibersihkan, API mengembalikan sukses dengan `file_cleanup_pending` agar superadmin menindaklanjuti cleanup.

## Pengajuan BIMTEK / Magang

Customer yang sudah login mengirim `POST /api/customer/bimtek-magang` sebagai `multipart/form-data`. Field `identity_document`, `request_letter`, `proposal_document`, dan `consultation_proof` wajib diisi; bukti konsultasi menerima PDF/JPG/JPEG/PNG. Setiap dokumen maksimal 10 MB dan ukuran total request maksimal 42 MB. Bukti konsultasi tersedia bagi admin/superadmin melalui `GET /api/admin/bimtek-magang/:id/documents/consultation-proof`.

## Verifikasi Pengajuan Magang / Penelitian

Pengajuan magang mengumpulkan dan memverifikasi dokumen persyaratan. SI-BVET tidak menerbitkan e-billing atau meminta unggahan bukti pembayaran untuk pengajuan magang. Tarif tetap ditampilkan sebagai informasi dan dihitung dari hari kerja (Senin–Jumat, di luar hari libur nasional/cuti bersama):

- 1–7 hari kerja: Rp200.000
- 8–14 hari kerja: Rp300.000
- 15–30 hari kerja: Rp500.000
- 31–90 hari kerja: Rp1.000.000

Customer dapat menghitung estimasi melalui `GET /api/customer/bimtek-magang/working-days?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD`. Daftar pengajuan customer dan admin/superadmin juga menyertakan `duration_days` dan `estimated_amount` pada pengajuan magang. Setiap pengajuan memiliki `application_no` (nomor pengajuan yang ditampilkan sebagai `#nomor`); nomor terkecil yang tersedia dipakai kembali saat pengajuan dihapus, sehingga jika semua pengajuan dihapus nomor berikutnya kembali mulai dari 1. Admin/petugas dan superadmin memverifikasi dokumen melalui `PATCH /api/admin/bimtek-magang/:id/review`; catatan verifikasi yang diisi admin disimpan dan ditampilkan kepada pemohon. Alur tagihan pengujian sampel tidak berubah.

Tabel dan berkas billing magang lama dipertahankan untuk mendukung migrasi serta pembersihan/audit data historis, bukan untuk menerbitkan tagihan baru.

### Penghapusan pengajuan BIMTEK/Magang oleh admin

- `DELETE /api/admin/bimtek-magang/:id` hanya dapat dipakai oleh admin/superadmin yang login.
- Request JSON wajib berisi `{"current_password":"<password akun yang login>","reason":"<alasan maksimal 500 karakter>"}`. Password diperiksa ulang terhadap hash akun; tidak ada password bersama yang ditanam pada source code atau konfigurasi hosting.
- Penghapusan permanen mencakup catatan tagihan/e-billing serta berkas pengajuan, surat balasan, dan bukti pembayaran. Aksi mencatat aktor, alasan, status dan nominal tagihan ke `ActivityLogs`.
- Password yang salah mengembalikan `403 Forbidden` agar sesi tetap aktif; sesi/akun admin yang sudah tidak valid mengembalikan `401 Unauthorized`.
- Hosting harus melayani endpoint protected melalui HTTPS agar password yang dikirim untuk autentikasi ulang terlindungi saat transit.
- Penghapusan tidak membatalkan transaksi pada kanal pembayaran resmi dan tidak berarti pengembalian dana. Jika berkas masih dipakai record lain, permintaan ditolak.
- Jika penghapusan record berhasil tetapi sebagian berkas storage gagal dibersihkan, API mengembalikan sukses dengan peringatan agar administrator menindaklanjuti cleanup.

## Important Notes (Temporary)

- Endpoint `DELETE /api/superadmin/admin-accounts/:id` sudah ada di route tetapi handler belum mengembalikan response final (implementasi backend belum lengkap).
- Endpoint yang upload file memakai field name wajib:
  - register: `registration_doc`
  - upload proof pembayaran: `proof`
  - upload LHU: `file`
  - complaint attachment (opsional): `attachment`
  - import sample template customer: `file`

## Postman Collection

Gunakan file ini untuk import ke Postman:

- `backend/SI-BVET_TEMP_API_CONTRACT.postman_collection.json`

Collection sudah mencakup seluruh endpoint aktif di `routes.go` beserta contoh body request.

## Postman Examples

- Setiap request sudah dilengkapi contoh response pada tab `Examples`.
- Cakupan minimal:
  - Success response per endpoint.
  - Unauthorized response (`401`) untuk endpoint protected.
  - Bad request response (`400`) untuk endpoint yang validasinya eksplisit (misalnya login/register).
