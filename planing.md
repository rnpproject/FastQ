# Audit FastQ dan rencana kapasitas

19 Desember 2026 | Web, kasir PWA, dashboard pemilik, Node.js dan jalur PostgreSQL

## Kesimpulan

**Kapasitas di atas 100.000 pengguna aktif harian dengan respons di bawah 100 ms belum terverifikasi.** Uji lokal menunjukkan perbaikan terukur pada penyajian halaman kasir dan pencarian katalog. Risiko utama untuk produksi ada pada frekuensi sinkronisasi, waktu tunggu koneksi database dan agregasi dashboard. Belum ada hasil beban dengan PostgreSQL berisi data representatif, sesi pengguna aktif, jaringan pengguna atau perangkat Android fisik.

Untuk perencanaan saya pakai **120.000 pengguna aktif harian** dan **p95 di bawah 100 ms per endpoint** sebagai asumsi kerja. p95 berarti sedikitnya 95% sampel berada di bawah ambang. Ini masih mengizinkan sebagian respons lebih lambat. Jika sasaran berlaku untuk setiap request, satu sampel 100 ms atau lebih sudah melanggar. Pantau pula p99, maksimum, kegagalan dan timeout. Ukur durasi dari klien mengirim request sampai seluruh badan respons diterima. Ukur terpisah waktu server, waktu halaman siap dipakai, serta waktu dari sentuhan sampai frame berikutnya.

## Hasil yang sudah diukur

Windows, Node.js 24.18.1, build produksi lokal, Chrome headless. HTTP melalui loopback, 16 request bersamaan, 80 pemanasan lalu 800 sampel per rute, tanpa TLS, CDN, database atau pembatasan bandwidth. Generator dan server berbagi mesin. Setiap pengujian HTTP membaca seluruh respons dan berhenti jika terjadi HTTP gagal. Angka dari satu putaran per kondisi, bukan jaminan throughput berkelanjutan.

| Rute | p95 awal (ms) | p50 akhir (ms) | p95 akhir (ms) | p99 akhir (ms) | Request/detik akhir |
|---|---:|---:|---:|---:|---:|
| GET /api/health/live | 12,43 | 5,81 | 10,96 | 12,99 | 2.574 |
| GET / | 12,58 | 3,90 | 8,70 | 20,40 | 3.259 |
| GET /pos.html | 99,44 | 35,89 | 57,20 | 92,50 | 404 |

Perbandingan HTTP dilakukan setelah perubahan UI, sebelum dan sesudah optimasi template HTML. p95 halaman kasir turun sekitar 42,5%. p99 beranda naik dari 16,98 ke 20,40 ms. Ulangi beberapa putaran untuk membedakan variasi mesin dari regresi. Rute live hanya memeriksa proses. Rute HTML tidak menjalankan login, transaksi, sinkronisasi atau laporan.

### Katalog kasir

Pada halaman POS lokal, isi katalog dengan 2.000 produk sintetis bernama Kopi 0 sampai Kopi 1999 tanpa gambar atau varian. Tampilkan kontainer katalog dan leluhurnya, ganti kueri antara ko dan kop, ukur renderProductCatalog() sampai pembacaan offsetHeight memakai performance.now(). Buang dua pemanasan, ambil 20 sampel terurut. Gunakan peringkat terdekat untuk p95 dan median dua nilai tengah untuk p50.

| Operasi | Sebelum | Sesudah |
|---|---:|---:|
| Kartu produk untuk kueri yang cocok dengan semua produk | 2.000 | 48 |
| Median render dan layout | 327,25 ms | 9,10 ms |
| p95 render dan layout | 385,40 ms | 10,10 ms |

Cek halaman berikutnya mencapai Kopi 48 dan pencarian SKU1999 menemukan produk terakhir. Pengukuran sintetis ini memaksa layout dan tidak mengukur waktu pengecatan layar, input fisik, gambar, transaksi atau perangkat lambat. Penyaringan masih memeriksa katalog lengkap.

### Cara mengulang pengujian proyek

Jalankan dari direktori proyek dengan Node.js yang sesuai package.json. Benchmark menyalakan server sementara di 127.0.0.1 port 49876 dengan DATABASE_URL kosong, lalu menghentikannya. Pastikan port tersedia.

~~~sh
npm ci
npm test
npm run build
node scripts/bench-local.mjs
~~~

- Seluruh 228 tes lulus, termasuk verifikasi nonce unik per respons, pembaruan template, toleransi kegagalan aset opsional dan pencegahan duplikasi cache. Build, TypeScript, Prettier dan aturan gaya lulus. Pengaturan endOfLine otomatis mengakomodasi checkout Windows CRLF dan LF.
- Pemeriksaan Chrome pada lebar 320, 375, 768 dan 1.366 px mencakup beranda serta layar masuk kasir dan dashboard. Lebar dokumen sesuai viewport. Setelah koreksi tinggi navigasi seluler, tampilan 375 px diperiksa kembali. Tombol tampilkan/sembunyikan kata sandi berfungsi pada kedua formulir.
- Instalasi service worker menghasilkan 51 entri cache. Sesudah jaringan diputus, /pos membuka layar masuk. Login baru saat offline, checkout terautentikasi, pemulihan antrean di perangkat fisik dan printer belum diuji secara menyeluruh.

## Perubahan yang diterapkan

| Bagian | Perubahan dan alasan |
|---|---|
| Beranda (MarketingLanding.tsx, marketing.css, styles/shell) | Memisahkan aksi utama kasir, dashboard dan unduhan. Navigasi bagian tetap tersedia di ponsel. Pratinjau memiliki ukuran intrinsik. Animasi berulang dan lapisan blur dekoratif dikurangi. |
| Masuk kasir dan pemilik | Kartu masuk, hierarki teks, kolom 16 px, tombol utama minimal 46 px dan kontrol visibilitas kata sandi yang konsisten. Memakai ikon lokal 192 px sekitar 24 KB untuk tampilan kecil. File logo lama sekitar 230 KB masih termasuk cache instalasi. |
| app/pos/index.html | Paginasi 48 item, pencarian lintas halaman untuk nama, SKU, barcode dan varian. Filter baru kembali ke awal. Kartu mendukung Enter dan spasi, tombol favorit menyatakan status, tombol hapus pencarian lebih besar. |
| app/pos/runtime.js | Pemeriksaan sesi berkala memakai isAuthenticated() sehingga tidak perlu menyalin produk dan keranjang hanya untuk mengetahui status login. |
| sw.js | Daftar aset tambahan mengecualikan aset inti, lalu referensi HTML diperiksa di cache sebelum diambil kembali. Aset inti tetap wajib tersedia. |
| server/static-files.mjs | Maksimal dua template HTML di memori per proses, divalidasi lewat metadata file. Nonce baru disisipkan per respons dan HTML tetap memakai no-cache. |

## Model beban untuk 120.000 pengguna per hari

Jumlah pengguna harian tidak memberikan jumlah sesi serentak. Asumsi awal memakai satu perangkat per pengguna, satu jam aktif per hari, tersebar di 12 jam operasional. Rata-rata 10.000 perangkat aktif, puncak dua kali rata-rata menghasilkan 20.000 perangkat. Ganti asumsi ini dengan telemetri durasi shift dan jumlah tab aktif. Kasir dengan shift panjang bisa menghasilkan beban jauh lebih besar.

| Perangkat aktif | Sinkronisasi tiap 15 detik | Jika setiap siklus juga memanggil live |
|---:|---:|---:|
| 5.000 | 333 req/detik | 667 req/detik |
| 10.000 | 667 req/detik | 1.333 req/detik |
| 20.000 | 1.333 req/detik | 2.667 req/detik |

Angka ini mengasumsikan jaringan tersedia dan siklus selesai sebelum interval berikutnya. Tambahkan akses dashboard, riwayat, gambar, login dan percobaan ulang. Timer yang mulai bersamaan dapat menciptakan lonjakan lebih tinggi dari rata-rata. Pada 1.333 sinkronisasi/detik, jika satu sinkronisasi menahan koneksi rata-rata 30 ms, kebutuhan rata-rata sekitar 40 koneksi aktif untuk tahap itu saja. Angka 30 ms adalah ilustrasi. Ukur waktu sebenarnya sebelum menentukan jumlah proses dan ukuran pool.

## Prioritas teknis

### P0 — sebelum menyatakan target tercapai

1. **Ukur setiap jalur bisnis.** Di server/index.mjs catat histogram durasi per pola rute, status, waktu antre pool, waktu SQL, jumlah query, ukuran respons dan event loop delay. Pisahkan request gagal dan timeout dari distribusi sukses. Hindari identitas pengguna dan payload transaksi dalam label. Kaitkan metrik sinkronisasi yang sudah ada dengan ukuran batch serta jumlah event tertunda.
2. **Kurangi permintaan berkala.** app/pos/index.html memicu sinkronisasi tiap 15 detik dan penyegaran penjualan saat laporan terbuka. app/pos/runtime.js melakukan probe live jika probe terakhir lebih dari 10 detik. Pada siklus biasa ini dapat menambah satu perjalanan jaringan per sinkronisasi. Uji penggunaan hasil sinkronisasi terakhir sebagai indikator koneksi, sebar waktu mulai perangkat, dan perpanjang interval saat tidak ada aktivitas. Pertahankan pengiriman segera untuk transaksi baru, sinkronisasi manual dan pemulihan koneksi. Ukur keterlambatan stok antarperangkat.
3. **Kendalikan antrean PostgreSQL.** server/index.mjs menetapkan 12 koneksi per proses dan waktu tunggu koneksi hingga 15 detik. server/dashboard-handler.mjs menjalankan delapan query paralel setelah validasi sesi dan akses outlet. Dua dashboard serentak dapat meminta 16 koneksi. Ukur waitingCount, waktu pegang koneksi, CPU dan lock. Hitung anggaran seluruh replika termasuk migrasi serta pemeliharaan. Evaluasi pembatasan paralelisme laporan dan agregasi harian per outlet.
4. **Pisahkan biaya sync kosong dan sync tulis.** server/sync-handler.mjs memvalidasi sesi, memakai transaksi, lock retensi dan savepoint per event. Klien membatasi batch hingga 100 event atau 512 KiB. Bandingkan 0, 1, 10 dan 100 event, bootstrap dan retry. Optimalkan query berulang berdasarkan hasil pengukuran. Pertahankan urutan stok, idempotensi, isolasi outlet dan pemulihan konflik. Waktu respons batch besar harus dilaporkan terpisah walau UI sudah memberi umpan balik lokal.

### P1 — sesudah data beban tersedia

- Tinjau EXPLAIN (ANALYZE, BUFFERS) di staging untuk laporan 1, 30 dan 365 hari, pembayaran, item penjualan dan sinkronisasi berdasarkan kursor. db/schema.sql sudah memiliki sales_outlet_occurred dan sync_events_outlet_cursor. Periksa pemakaian indeks sebelum menambah indeks baru.
- dist/pos.html sekitar 417 KB tanpa kompresi. server/static-files.mjs masih membaca aset non-HTML dari disk dan tidak melakukan kompresi sendiri. Verifikasi Brotli/gzip di proxy, gunakan cache panjang hanya untuk aset dengan hash, dan ukur transfer instalasi pertama. Pisahkan kode laporan serta impor jika profil startup menunjukkan biaya parse tinggi. Pertahankan uji offline setiap kali daftar aset berubah.
- Uji katalog 10.000 dan 50.000 produk dengan varian, foto dan keranjang aktif. Jika pencarian atau interaksi melewati 100 ms, evaluasi indeks pencarian lokal dan pembaruan kartu yang berubah saja. Uji layar pendek dengan keyboard terbuka, rotasi tablet, skala teks besar, pembaca layar dan perangkat Android kelas rendah.

## Uji penerimaan yang masih diperlukan

Gunakan staging dengan topologi aplikasi, jarak ke database dan ukuran data setara produksi. Siapkan akun serta outlet sintetis berbeda, termasuk beberapa outlet ramai. Gunakan generator beban terpisah dengan laju kedatangan tetap. Catat request yang tidak sempat dikirim.

1. Panaskan 5 menit, lalu jalankan tahap 5.000, 10.000 dan 20.000 sesi aktif masing-masing 15 menit. Simulasikan interval 15 detik dengan fase acak. Mulai dengan 90% sync kosong, 9% satu penjualan dan 1% batch 10 event. Tambahkan lalu lintas laporan dan login sesuai log aktual. Ulangi minimal tiga kali.
2. Pertahankan puncak selama 60 menit. Putuskan jaringan 10% klien selama 5 menit lalu sambungkan bersamaan. Jalankan impor 100 event, bootstrap outlet dan dashboard 365 hari saat transaksi tetap berjalan.
3. Laporkan p50, p95, p99, maksimum, throughput, error, timeout, waktu tunggu pool, penggunaan memori dan umur antrean per rute per tahap. Cocokkan jumlah penjualan, stok dan pembayaran sebelum serta sesudah retry.
4. Usulan syarat rilis untuk target ini adalah p95 di bawah 100 ms per rute dan per interaksi utama pada beban puncak, kegagalan teknis di bawah 0,1%, tidak ada transaksi hilang atau ganda, dan antrean kembali stabil setelah pemulihan. Tetap laporkan endpoint lambat termasuk impor, login dan laporan. Bila persyaratan mengikat seluruh respons, gunakan maksimum di bawah 100 ms sebagai syarat tambahan. Luncurkan bertahap dengan pemantauan dan siapkan rollback bila latensi atau integritas data memburuk.

## Pembaruan visual lanjutan

- Kasir memakai kisi produk secara default saat lebar awal minimal 1.024 px dan daftar ringkas di layar lebih kecil. Kedua mode tetap bisa dipilih. Ikon produk memakai latar lembut, jumlah yang dipesan tampil di samping nama, dan keranjang seluler menampilkan total serta tombol Bayar secara terpisah.
- Dashboard mendahulukan penjualan, laba, HPP dan transaksi. Pemilik mengakses pengaturan lewat Kelola toko di header. Pada ponsel, nilai harian muncul di atas grafik agar garis tetap terbaca. Warna batang produk mengikuti warna segmen diagram.
- Pemeriksaan Chrome dengan data sintetis pada 320, 375, 768 dan 1.366 px meliputi kasir, keranjang dan dashboard. Pengujian ulang render katalog pada mode kisi dengan skenario 2.000 produk menghasilkan median 8,65 ms dan p95 10,2 ms. Build dan 228 tes lulus. Ini belum memvalidasi checkout dengan database produksi.
- Pratinjau memakai data contoh yang hanya dimasukkan melalui sesi pengujian browser. Lihat [kasir desktop](docs/preview/pos1366.png), [kasir ponsel](docs/preview/pos375.png), [dashboard desktop](docs/preview/dashboard1366.png) dan [dashboard ponsel](docs/preview/dashboard375.png). Gambar dokumentasi tidak dibundel ke aplikasi.

## Penyesuaian palet seluruh halaman

FastQ kini memakai permukaan putih, latar abu-abu muda, teks gelap, dan aksen biru keabu-abuan. Konfigurasi Tailwind menyatukan warna aksi dan status untuk kasir serta dashboard. Ikon produk menggunakan latar netral. Grafik batang dan diagram donat memakai urutan warna yang sama. Pada Laporan, angka puncak tampil di atas grafik agar garis penjualan mudah dibaca.

Chrome menampilkan keempat nilai ringkasan laporan tanpa luapan horizontal pada lebar 320, 375, 768 dan 1.366 px dengan transaksi contoh. Pemeriksaan tampilan produk, riwayat stok, shift, absen, profil, outlet dan pengguna memakai sesi simulasi pada lebar 375 px. Pratinjau Laporan tersedia untuk [desktop](docs/preview/report1366.png) dan [ponsel](docs/preview/report375.png).

## Palet logo dan perpindahan toko

Warna utama mengikuti logo FastQ dengan biru tua untuk teks, biru untuk aksi dan grafik, serta biru muda untuk latar pilihan. Permukaan utama tetap putih dan abu-abu.

Daftar toko dimuat setelah login atau pemulihan sesi. Klien berbagi permintaan daftar selama 30 detik lalu dapat memperbaruinya di latar belakang saat pemilih dibuka kembali. Setiap perpindahan online memerlukan pemeriksaan sesi dan izin toko yang kini berjalan paralel. Respons sukses menggantikan probe koneksi segera setelah berpindah. Sinkronisasi lama dibatalkan dan riwayat penjualan yang terlambat diabaikan.

Dalam Chrome headless lokal dengan API simulasi dan jeda 80 ms pada POST /api/auth/outlet, 10 perpindahan bolak-balik antara dua toko dengan masing-masing 2.000 produk lokal memerlukan 143–184 ms dari konfirmasi hingga frame setelah nama toko tujuan muncul. Dialog terbuka dalam 2–16 ms. Daftar toko diambil sekali. Waktu ini belum mencakup pengunduhan awal katalog, penyelesaian sinkronisasi latar belakang atau latensi PostgreSQL produksi. Build dan 229 tes lulus.
