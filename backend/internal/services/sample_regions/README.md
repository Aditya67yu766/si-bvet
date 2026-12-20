# Data wilayah template sampel

Snapshot nasional (38 provinsi, 514 kabupaten/kota, 7.285 kecamatan dan 83.762 desa/kelurahan), dari [cahyadsn/wilayah](https://github.com/cahyadsn/wilayah/tree/9234574b241218d2f6063bfa3893da9e5239d8d3), berdasarkan Kepmendagri No. 300.2.2-2138 Tahun 2025. Data disertakan berdasarkan lisensi MIT (`LICENSE`). Awalan `Kabupaten` disembunyikan pada label, sedangkan `Kota` (termasuk `Kota Administrasi`) tetap ditampilkan untuk membedakan kabupaten dan kota yang namanya sama; `Kabupaten Administrasi Kepulauan Seribu` dipertahankan utuh.

`python generate.py` menghasilkan ulang `regions.tsv.gz` dari revisi yang dipatok. Untuk memperbarui snapshot, verifikasi sumber dan jumlah wilayah, ubah revisi serta jumlah yang diperiksa, lalu jalankan tes template. File ini dibundel lewat `go:embed`; build dan runtime tidak perlu mengunduh data wilayah.
