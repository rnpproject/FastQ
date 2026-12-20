<p align="center">
  <img src="assets/branding/fastq-mark.png" alt="Logo FastQ POS" width="180">
</p>

<h1 align="center" style="font-weight: bold;">FastQ POS</h1>

<p align="center">
  Aplikasi kasir offline-first untuk toko ritel dan F&amp;B.
</p>

FastQ mendukung beberapa toko. Pemilik mengatur cabang dan akses pengguna. Hak pengelolaan akun mengikuti peran dan cakupan toko. Super Admin mengelola aplikasi melalui panel terpisah.

## Mulai di sini

| Tujuan | Panduan |
| --- | --- |
| Menjalankan FastQ di komputer sendiri | [Pengembangan lokal](#pengembangan-lokal) |
| Menyiapkan PostgreSQL pertama kali | [Database](#database) |
| Memasang aplikasi di VPS | [Produksi](#produksi) |
| Membuat akun pengelola aplikasi | [Panel pemilik aplikasi](#panel-pemilik-aplikasi) |
| Membuat APK atau AAB | [Android](#android) |
| Mengatasi kendala saat instalasi | [Pemecahan masalah](#pemecahan-masalah) |

## Pengembangan lokal

Gunakan Node.js **22.12.0 atau lebih baru**, npm, dan database pengembangan terpisah. Jalankan perintah dari folder yang berisi `package.json`. Contoh lokal menggunakan PowerShell.

### 1. Siapkan proyek

```powershell
node --version
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Jika belum memiliki database FastQ, ikuti [Database](#database) hingga kedua role siap. Kembali ke langkah berikutnya sebelum menjalankan migrasi.

### 2. Isi konfigurasi

Buka `.env` di direktori proyek. Ganti nilai contoh dari [.env.example](.env.example). Gunakan satu variabel per baris. Variabel yang sudah diatur di terminal dapat mengesampingkan isi file.

| Variabel | Kapan diperlukan | Nilai |
| --- | --- | --- |
| `DATABASE_URL` | API dan `db:status` | URL PostgreSQL untuk role `pos_app_runtime` |
| `POS_SESSION_SECRET` | Login POS | Rahasia acak minimal 32 karakter |
| `PGSSLMODE`, `PGSSLROOTCERT` | Supabase | `verify-full` dan lokasi absolut file CA PEM yang dapat dibaca proses Node. Untuk PostgreSQL lokal tanpa TLS, kosongkan keduanya |
| `POS_API_TOKEN` | Cetak lewat server LAN | Token acak minimal 32 karakter. Kosongkan jika tidak dipakai |
| `POS_TOTP_ENCRYPTION_KEY` | TOTP akun POS | 64 karakter heksadesimal |
| `HOST`, `PORT` | Alamat API lokal | Pertahankan `127.0.0.1` dan `4173` karena proxy Vite mengarah ke alamat ini |
| `VITE_API_BASE_URL` | Build dengan API terpisah | Kosongkan untuk web satu domain. Lihat [Android](#android) untuk APK |
| `PLATFORM_ADMIN_ENABLED` | Panel pengelola | Biarkan `false` sampai [aktivasi](#aktivasi-pertama) selesai |

Untuk membuat satu rahasia acak, jalankan perintah berikut di terminal privat. Ulangi untuk setiap rahasia. Pertahankan nilai yang sudah dipakai instalasi aktif.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### 3. Terapkan migrasi

Jalankan di mesin administrasi dengan kode versi yang akan digunakan dan dependensi terpasang. Siapkan `POS_MIGRATION_DATABASE_URL` di sesi terminal khusus migrasi. Variabel ini sengaja terpisah dari templat server. Gunakan URL pemilik skema dari [Database](#database) untuk database yang sama dengan `DATABASE_URL`.

```powershell
$env:POS_MIGRATION_DATABASE_URL = Read-Host 'URL koneksi migrasi' -MaskInput
try { npm run db:migrate } finally { Remove-Item Env:POS_MIGRATION_DATABASE_URL }
```

Contoh ini menggunakan PowerShell 7.1+. Jika menggunakan Windows PowerShell 5.1, atur variabel tersebut lewat pengelola environment privat, jalankan `npm run db:migrate`, lalu tutup terminal migrasi.

Setelah migrasi berhasil, gunakan koneksi runtime untuk memeriksa database.

```sh
npm run db:status
```

Periksa versi skema pada hasilnya. Versi kode ini menyertakan migrasi hingga **016**. Pemeriksaan runtime menetapkan batas minimum versi 12 sehingga status siap saja belum memastikan tabel panel admin sudah tersedia.

### 4. Jalankan dan periksa aplikasi

```sh
npm run dev:all
```

Buka alamat **Local** yang dicetak Vite, biasanya [http://127.0.0.1:5173](http://127.0.0.1:5173). Pilih **Masuk** untuk membuka `/pos`. Halaman `/dashboard` menampilkan dashboard pemilik. Gunakan akun toko untuk menguji POS.

- `npm run dev:all` menjalankan Vite dan API. `npm run dev` hanya menjalankan frontend.
- Buka [status API](http://127.0.0.1:4173/api/health) untuk memeriksa koneksi database. [Status proses](http://127.0.0.1:4173/api/health/live) hanya memeriksa apakah server berjalan.
- Setelah mengubah `.env`, hentikan proses dengan Ctrl+C lalu jalankan ulang.
- Gunakan `npm test` untuk tes otomatis. `npm run build` memeriksa tipe, format, dan aturan gaya sebelum membuat `dist/`. `npm start` melayani hasil build dan API. Untuk menguji login lokal melalui HTTP gunakan `dev:all` karena mode produksi menggunakan cookie Secure.

## Database

Gunakan database khusus FastQ. Migrator mengatur izin pada seluruh tabel dan sequence di skema `public`. Nama role runtime `pos_app_runtime` digunakan langsung oleh skrip migrasi.

### Database baru

Ambil connection string dari **Supabase Dashboard → Connect** untuk project yang benar.

#### Buat role database

Di **SQL Editor** Supabase, jalankan sekali sebagai role `postgres`. Ganti kedua placeholder password dengan secret yang berbeda dan kuat; jangan commit nilai aslinya.

```sql
CREATE ROLE pos_app_runtime
  WITH LOGIN PASSWORD 'GANTI_PASSWORD_RUNTIME'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

CREATE ROLE pos_admin
  WITH LOGIN PASSWORD 'GANTI_PASSWORD_MIGRASI'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

GRANT CONNECT ON DATABASE postgres TO pos_app_runtime, pos_admin;
GRANT CREATE ON DATABASE postgres TO pos_admin;
CREATE SCHEMA IF NOT EXISTS public;
GRANT USAGE ON SCHEMA public TO pos_app_runtime;
GRANT USAGE, CREATE ON SCHEMA public TO pos_admin;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
```

Jalankan blok tersebut pada database aplikasi sebagai `postgres`. Sesuaikan nama database pada perintah `GRANT` jika bukan `postgres`. Jalankan `CREATE ROLE` hanya jika role belum ada. Jika role sudah ada dan hanya perlu mengganti password, gunakan `ALTER ROLE pos_app_runtime WITH PASSWORD 'PASSWORD_BARU';` atau `ALTER ROLE pos_admin WITH PASSWORD 'PASSWORD_BARU';`. Jangan memberikan membership ke role `postgres`, `service_role`, atau role istimewa Supabase.

`CREATE SCHEMA IF NOT EXISTS` menyiapkan schema `public` bila belum ada tanpa mencoba beralih menjadi `pos_admin`; grant setelahnya memberi role migrasi izin untuk membuat objek di schema itu. `pgcrypto` disiapkan lebih dulu sebagai `postgres` agar migrasi tidak bergantung pada izin role untuk memasang extension. Jangan membuat tabel aplikasi atau `schema_migrations` secara manual di SQL Editor.

### Database yang sudah digunakan

Jika database sudah memiliki tabel FastQ yang dibuat oleh `postgres` (termasuk database yang sebelumnya dimigrasikan melalui SQL Editor), gunakan connection string role `postgres` sebagai `POS_MIGRATION_DATABASE_URL`. `pos_admin` tidak otomatis menjadi pemilik objek lama; grant `CREATE` pada database/schema tidak memberinya hak untuk memberikan grant pada tabel tersebut atau menjalankan `ALTER`/`DROP`. Migrasi harus memakai role pemilik objek. Jangan menambahkan membership ke role istimewa atau mengubah ownership objek Supabase/extension hanya untuk mengatasi error ini.

### Koneksi dan migrasi

Ambil connection string dari **Connect** untuk masing-masing role dan pilih pooler **Session mode** (port `5432`) jika VPS tidak mendukung koneksi IPv6 langsung. Connection string pooler biasanya memakai nama login `nama_role.project_ref`; salin format persis yang ditampilkan dashboard.

Panduan resmi: [Postgres Roles](https://supabase.com/docs/guides/database/postgres/roles) dan [izin migrasi pada database Supabase](https://supabase.com/kb/troubleshooting/resolving-permission-denied-for-database-postgres-during-migrations-78f33a).

- `DATABASE_URL` adalah koneksi runtime role terbatas (`pos_app_runtime`).
- `POS_MIGRATION_DATABASE_URL` hanya digunakan di komputer admin: pakai `pos_admin` untuk schema baru yang objeknya dibuat oleh role itu, atau pemilik objek (biasanya `postgres`) untuk schema yang sudah ada. Jangan pasang URL migrasi ini di VPS atau environment aplikasi.

Gunakan dua URL koneksi ke proyek yang sama. Untuk Supabase, atur `PGSSLMODE=verify-full` dan `PGSSLROOTCERT` pada mesin administrasi serta server sesuai lokasi sertifikat masing-masing. Enkode karakter khusus pada kata sandi di URL. Jangan simpan kredensial di Git.

Lanjutkan ke [konfigurasi](#2-isi-konfigurasi) dan [migrasi](#3-terapkan-migrasi). Migrator membuat tabel awal dari `db/schema.sql`, lalu menerapkan file bernomor di `db/migrations/`.

## Produksi

Sebelum memasang server, jalankan [migrasi](#3-terapkan-migrasi) dari mesin administrasi. Siapkan [konfigurasi runtime](#2-isi-konfigurasi) di VPS.

### Instalasi di VPS

Pasang Node.js 22.12 atau lebih baru dan Git. Buat direktori deployment milik user khusus aplikasi, lalu:

```sh
git clone <URL-REPOSITORY> /opt/fastq-pos
cd /opt/fastq-pos
npm ci
npm run build
npm prune --omit=dev
```

Build menjalankan pemeriksaan TypeScript dan format, membuat `public/` dari aset aplikasi, lalu membuat frontend production pada `dist/`. Setelah build selesai, runtime Node hanya memerlukan dependency produksi. Jangan menghapus `public/` atau `dist/` setelah build.

Simpan environment di `/etc/fastq-pos/fastq-pos.env` dengan pemilik root dan mode `0600`. `.env.example` mencantumkan variabel aplikasi; isi `DATABASE_URL` dengan runtime role, serta isi `POS_SESSION_SECRET` serta token terpisah `POS_API_TOKEN` jika menggunakan printer LAN. Tambahkan `POS_TOTP_ENCRYPTION_KEY` (64 karakter hex) hanya jika TOTP digunakan. Dalam mode produksi, POS menggunakan cookie Secure dan mempercayai header proxy. Panel Super Admin memiliki pengaturan proxy tersendiri. Jangan sertakan `POS_MIGRATION_DATABASE_URL` pada server aplikasi.

Contoh `/etc/systemd/system/fastq-pos.service` (sesuaikan user dan path):

```ini
[Unit]
Description=FastQ POS
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=fastq-pos
Group=fastq-pos
WorkingDirectory=/opt/fastq-pos
EnvironmentFile=/etc/fastq-pos/fastq-pos.env
Environment=HOST=127.0.0.1
Environment=PORT=4173
ExecStart=/usr/bin/node /opt/fastq-pos/server/index.mjs
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true

[Install]
WantedBy=multi-user.target
```

Aktifkan dengan `sudo systemctl daemon-reload && sudo systemctl enable --now fastq-pos`. Node mendengarkan `127.0.0.1:4173`; jangan buka port itu ke internet.

Contoh konfigurasi Nginx di server HTTPS:

```nginx
client_max_body_size 21m;
location / {
    proxy_pass http://127.0.0.1:4173;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Gunakan sertifikat HTTPS valid dan buka hanya SSH, HTTP, dan HTTPS di firewall. `/` adalah landing page, `/pos` adalah kasir, dan `/dashboard` adalah ringkasan penjualan. `/api/health/live` memeriksa proses; `/api/health` memeriksa database.

Printer LAN dikonfigurasi dari kasir saat memilih **LAN**. Masukkan IP privat printer, port raw ESC/POS (umumnya `9100`), dan token API server. Pengaturan disimpan terenkripsi pada perangkat. Server harus berada pada jaringan yang dapat menjangkau printer; untuk VPS publik, gunakan USB/Bluetooth di perangkat kasir atau printer jaringan yang dapat dijangkau secara privat oleh server.

### Rilis dan operasi

Ganti kasir.example.com dengan domain Anda. Jalankan migrasi dari mesin administrasi untuk versi yang akan dirilis sebelum restart.

```sh
cd /opt/fastq-pos
git pull --ff-only
npm ci
npm run build
npm prune --omit=dev
sudo systemctl restart fastq-pos
curl --fail https://kasir.example.com/api/health/live
curl --fail https://kasir.example.com/api/health
```

Jalankan `npm run db:status` dari mesin admin yang memiliki `DATABASE_URL` runtime untuk diagnosis. Untuk perubahan skema, jalankan migrasi dari mesin admin sebelum mengalihkan aplikasi ke versi baru. Server menolak API saat role runtime terlalu berhak, database tidak tersedia, atau skema tertinggal.

Gunakan backup otomatis dan retensi sesuai paket Supabase. Tinjau [dokumentasi backup Supabase](https://supabase.com/docs/guides/platform/backups); retensi harian dan PITR bergantung pada paket/add-on. Jadwalkan uji restore ke project staging, termasuk pemeriksaan login, transaksi, dan sinkronisasi. Backup database tidak mencakup snapshot POS lokal di perangkat kasir.

## Panel pemilik aplikasi

Buka `/admin/login` untuk masuk ke `/admin`. Super Admin memiliki akun dan sesi tersendiri. Akun Pemilik, Admin, Manajer, dan Kasir hanya berlaku untuk operasional toko. Login dan logout panel tidak mengubah sesi POS. Tidak ada pendaftaran Super Admin melalui web.

Jika sebelumnya memakai `POS_PLATFORM_ADMIN_IDS`, hapus variabel lama dari konfigurasi. Akun toko tidak dipromosikan otomatis. Buat akun pengelola baru melalui CLI. Instal dependensi dari lockfile dengan `npm ci` di lingkungan tujuan dan jalankan `npm run build`.

### Aktivasi pertama

1. Pada mesin administrasi tepercaya, sediakan `POS_MIGRATION_DATABASE_URL` milik role migrasi dan pengaturan TLS sesuai panduan database. Jalankan `npm run db:migrate` lalu `npm run db:status`. Pastikan migrasi 014–016 terpasang. Role runtime tidak boleh membuat atau mengganti kredensial Super Admin.
2. Jika kedua kunci masih kosong, jalankan perintah ini **sekali** di PowerShell privat. Hasilnya dua baris konfigurasi dengan nama variabel dan nilai acak masing-masing 64 karakter heksadesimal.

   ```sh
   node -e "for(const k of ['SESSION_SECRET','TOTP_KEY']) console.log('PLATFORM_ADMIN_'+k+'='+require('node:crypto').randomBytes(32).toString('hex'))"
   ```

3. Ganti dua baris yang namanya sama di `.env` privat dengan hasil terminal. Biarkan `.env.example` kosong untuk kedua kunci. Jika salah satu kunci sudah terisi, pertahankan nilainya dan salin hanya baris yang masih kosong.

   - `PLATFORM_ADMIN_SESSION_SECRET` melindungi sesi admin. Menggantinya membuat sesi lama tidak berlaku.
   - `PLATFORM_ADMIN_TOTP_KEY` mengenkripsi rahasia autentikator. Gunakan nilai yang sama di CLI dan server, lalu simpan cadangan. Aplikasi autentikator memakai kunci khusus akun yang muncul saat `admin:create`.
   - `PLATFORM_ADMIN_SESSION_TIMEOUT=900` berarti sesi berakhir setelah 15 menit tanpa aktivitas. Nilai yang diterima 60–900 detik.

   Simpan kedua kunci terpisah dari kunci POS. Jangan masukkan kata sandi admin ke konfigurasi atau gunakan awalan `VITE_` untuk rahasia.
4. Lengkapi konfigurasi server dari `.env.example`. Ganti domain dan kedua nilai contoh sebelum mengaktifkan panel.

   ```dotenv
   PLATFORM_ADMIN_ENABLED=true
   PLATFORM_ADMIN_ORIGIN=https://kasir.example.com
   PLATFORM_ADMIN_SESSION_SECRET=<kunci-pertama>
   PLATFORM_ADMIN_TOTP_KEY=<kunci-kedua>
   PLATFORM_ADMIN_SESSION_TIMEOUT=900
   PLATFORM_ADMIN_ALLOWED_IPS=
   PLATFORM_ADMIN_TRUSTED_PROXY=
   ```

   Gunakan satu origin untuk halaman dan API admin, termasuk port bila diperlukan. Panel memakai `/api/platform` pada host halaman. Untuk `npm run dev:all`, gunakan origin Vite yang benar, misalnya `http://127.0.0.1:5173`. HTTP hanya didukung di loopback dalam mode development. Produksi memerlukan HTTPS.

5. Di terminal baru, atur kembali `POS_MIGRATION_DATABASE_URL` untuk CLI dan pastikan `PLATFORM_ADMIN_TOTP_KEY` tersedia. Jalankan `npm run admin:create` di terminal interaktif mesin administrasi. Masukkan username 3–64 karakter dan kata sandi unik 8–256 karakter. Masukkan kunci rahasia yang ditampilkan ke aplikasi autentikator sebagai TOTP SHA-1, 6 digit, interval 30 detik. Konfirmasikan kode pada terminal. Hindari perekaman terminal dan hapus riwayat layar yang berisi kunci.
6. Tutup terminal CLI. Mulai ulang server dengan konfigurasi baru, buka `/admin/login`, lalu gunakan **kode berikutnya**. Setiap kode hanya dapat dipakai sekali. Pastikan jam server dan ponsel tersinkronisasi. Uji bahwa akun POS biasa tidak dapat mengakses panel.

### Akses dan pemulihan

- **Passkey opsional.** Setelah masuk, buka **Keamanan akun admin**, isi kode TOTP baru, lalu tekan **Tambah passkey**. Setujui verifikasi perangkat. Untuk login berikutnya, pilih **Gunakan passkey**, isi username dan kode TOTP, lalu verifikasi dengan perangkat atau kunci keamanan. Passkey menggantikan kata sandi. TOTP selalu wajib.
- **Sesi.** Cookie admin memakai HttpOnly, SameSite Strict, dan Secure di produksi. Masa idle dihitung sejak permintaan API admin terakhir. Nilai bawaan 900 detik, rentang 60–900 detik. Sesi juga berakhir setelah 8 jam. Mengganti kunci sesi dan memulai ulang seluruh server membatalkan cookie admin lama.
- **Pembatasan.** Lima percobaan per username dalam jendela 15 menit. Keberhasilan menghapus hitungan akun. Batas per IP 30 permintaan login, challenge, atau penambahan passkey dalam 15 menit. Jika terkunci, tunggu sisa jendela tersebut.
- **Pembatasan IP opsional.** Isi `PLATFORM_ADMIN_ALLOWED_IPS` dengan IP persis yang dipisahkan koma. Tanpa nilai, semua IP dapat mencoba login. Jika memakai reverse proxy, isi `PLATFORM_ADMIN_TRUSTED_PROXY` dengan IP koneksi proxy terdekat dan pastikan proxy selalu menimpa `X-Real-IP` dengan IP klien yang tervalidasi. Tanpa konfigurasi proxy, batas IP memakai alamat koneksi langsung.
- **Lupa kata sandi atau perangkat hilang.** Jalankan `npm run admin:reset`. Perintah ini mengaktifkan kembali akun, mengganti kata sandi dan rahasia TOTP, serta menghapus semua sesi dan passkey akun. Daftarkan ulang passkey setelah masuk. Jika kunci enkripsi TOTP diganti, lakukan reset untuk setiap akun menggunakan kunci baru.
- **Cabut akses admin.** Jalankan `npm run admin:disable` lalu konfirmasi username. Semua sesi dan passkey akun tersebut dihapus. Pastikan ada akses CLI pemulihan sebelum menonaktifkan pengelola terakhir.
- **Audit.** Login, logout, perubahan kredensial dan passkey tercatat di `platform_admin_events`. Tindakan pengelolaan aplikasi tercatat di `platform_actions`. Jangan berikan koneksi role migrasi kepada proses server web.

### Pengelolaan dan statistik

Pendaftaran toko publik terbuka secara default. Menutup pendaftaran tidak menghentikan toko yang sudah ada atau penambahan cabang oleh pemilik.
Di **Pemilik toko**, cari pemilik aktif berdasarkan nama, nama cabang atau kode toko. Jumlah karyawan menghitung akun aktif selain Pemilik satu kali meski punya akses ke beberapa cabang. Buka **Detail** untuk melihat identitas login, waktu pendaftaran, login terakhir yang masih tercatat, status autentikator POS, dan daftar cabang beserta jumlah karyawan di setiap toko.

- **Cabut sesi** mengakhiri sesi online pemilik di semua perangkat. Data lokal dan sesi karyawan tetap tersimpan.
- **Ubah kata sandi** memerlukan migrasi 016. Masukkan kata sandi POS baru (10–256 karakter) dua kali dan kode autentikator Super Admin yang belum digunakan. Saat disimpan, sesi online pemilik dicabut dan tindakan dicatat di riwayat. Pengaturan autentikator POS pemilik tetap berlaku.

Di **Detail**, tab **Akun & tim** merinci jumlah Admin, Manajer, dan Kasir aktif. Tab **Cabang** menampilkan perubahan terakhir yang diterima server dari tiap toko selama riwayat sinkronisasi masih tersedia. Waktu ini tidak menunjukkan apakah perangkat sedang online.

Grafik dimuat terpisah dari ringkasan dan daftar pemilik. Server menyimpan total hari ini selama 20 detik dan total hari sebelumnya selama 5 menit. **Segarkan** meminta hitungan baru untuk hari ini. Beralih metrik memakai data yang sudah dimuat.

Grafik mengikuti kalender Asia/Jakarta. **Pemilik baru** menghitung akun Pemilik yang dibuat selama periode terpilih, termasuk yang kini nonaktif. Perubahan dihitung dari waktu penerimaan server. Toko sinkron menghitung toko unik yang mengirim perubahan. Akun login menghitung akun toko unik yang memulai sesi pada hari tersebut selama riwayat sesi masih tersimpan. Sesi berlaku dapat mencakup perangkat yang sedang tidak terhubung.

Panduan terkait mencakup [penyimpanan kata sandi OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [pengelolaan sesi OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), serta [standar TOTP RFC 6238](https://www.rfc-editor.org/rfc/rfc6238).

## Android

Siapkan JDK 21, Android SDK Platform 36, build-tools dan platform-tools. Atur `JAVA_HOME` dan `ANDROID_HOME` sesuai lokasi instalasi. Proyek `android/` sudah tersedia. Android Studio opsional, gunakan `npm run android:open` jika ingin membukanya.

### Build dan uji APK

Jalankan dari direktori proyek dengan PowerShell. Ganti domain dengan alamat HTTPS server yang dapat dijangkau ponsel, tanpa akhiran `/api`. Skrip penyalinan aset POS membaca variabel dari proses terminal sehingga mengisi `.env` saja bisa membuat URL API kasir berbeda dari dashboard.

```powershell
npm ci
$env:VITE_API_BASE_URL = 'https://kasir.example.com'
npm run cap:sync
Remove-Item Env:VITE_API_BASE_URL
```

Setelah sinkronisasi berhasil, lanjutkan dengan perintah berikut. `cap:sync` sudah menjalankan build web. Ulangi pengaturan URL dan sinkronisasi setiap kali aset web atau alamat API berubah.

```powershell
Set-Location android
.\gradlew.bat assembleDebug
adb devices
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

Aktifkan USB debugging dan pastikan perangkat terlihat di `adb devices` sebelum instalasi. Untuk Linux gunakan `export VITE_API_BASE_URL=https://kasir.example.com`, `npm run cap:sync`, lalu `unset VITE_API_BASE_URL`. Dari folder `android`, gunakan `./gradlew assembleDebug`.

### Rilis Android

1. Buat upload keystore di luar repository. Keytool akan meminta password secara interaktif:

   ```powershell
   keytool -genkeypair -v -keystore "$HOME\fastq-upload.jks" -alias fastq-upload -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Buat `android/keystore.properties` secara lokal dengan isi berikut, lalu ganti path dan password:

   ```properties
   storeFile=C:/Users/USERNAME/fastq-upload.jks
   storePassword=REPLACE_WITH_KEYSTORE_PASSWORD
   keyAlias=fastq-upload
   keyPassword=REPLACE_WITH_KEY_PASSWORD
   ```

   File properti dan file keystore sudah diabaikan Git. Jangan commit, unggah, atau bagikan keduanya. Simpan backup keystore dengan aman; pembaruan aplikasi harus ditandatangani dengan key yang sama.

3. Build release dari folder `android`:

   ```powershell
   .\gradlew.bat assembleRelease
   .\gradlew.bat bundleRelease
   ```

   Untuk Google Play, daftarkan upload key di Play Console dan gunakan Play App Signing. Tanpa `android/keystore.properties`, APK release tetap dibuat tanpa tanda tangan.

4. Naikkan `versionCode` dan `versionName` di `android/app/build.gradle` untuk setiap build yang dipublikasikan.
5. Uji APK/AAB pada perangkat nyata untuk login, sinkronisasi, lokasi, SQLite, barcode, dan notifikasi.
6. Jangan menjalankan migration database dari aplikasi Android; migrasi tetap dijalankan dari komputer admin dengan `POS_MIGRATION_DATABASE_URL`.

Output build:

- Debug APK: `android/app/build/outputs/apk/debug/app-debug.apk`
- Signed release APK: `android/app/build/outputs/apk/release/app-release.apk`
- Unsigned release APK (tanpa keystore): `android/app/build/outputs/apk/release/app-release-unsigned.apk`
- Signed release AAB: `android/app/build/outputs/bundle/release/app-release.aab`

## Pemecahan masalah

| Gejala | Langkah pemeriksaan |
| --- | --- |
| Vite terbuka tetapi panggilan API gagal | Jalankan `npm run dev:all`. Pastikan port 4173 tersedia dan API berjalan di `127.0.0.1`. |
| `database_unavailable` | Periksa URL runtime, karakter khusus di kata sandi, akses jaringan, dan lokasi CA pada mesin yang menjalankan perintah. |
| `schema_migrations_unavailable` atau `sync_schema_incomplete` | Pastikan kedua URL mengarah ke proyek dan database yang sama. Jalankan migrasi sebagai pemilik objek, lalu ulangi `db:status` sebagai runtime. |
| Login POS gagal meski API hidup | Periksa panjang `POS_SESSION_SECRET`, mode server, dan HTTPS untuk produksi. |
| Panel admin tidak tersedia | Periksa migrasi 014–016, `PLATFORM_ADMIN_ENABLED`, kedua kunci, serta origin yang harus sama persis dengan URL browser termasuk port. `localhost` dan `127.0.0.1` berbeda. |
| APK memakai API lama | Atur URL di terminal sebelum `npm run cap:sync`, bangun ulang APK dan pasang kembali. |

## Fitur

- POS menyimpan transaksi dan katalog terakhir secara lokal agar transaksi tetap dapat dilakukan saat offline. Event tersimpan dalam antrean dan disinkronkan saat koneksi kembali tersedia. Jika transaksi offline menyebabkan stok melewati batas, saldo negatif disinkronkan dan ditampilkan sebagai konflik stok.
- Pengelolaan produk dan varian, stok, impor/ekspor CSV, serta impor produk Excel `.xlsx` dengan template. Template berisi SKU, nama produk, kategori, harga jual, modal, dan stok. SKU serta nama yang sama memperbarui stok, harga jual, dan modal; SKU yang sama dengan nama berbeda akan diberi akhiran `-D` (atau akhiran unik bila diperlukan).
- Transfer stok antar toko, shift dan pergerakan kas, absensi, refund dengan opsi **Kembalikan barang ke stok** yang awalnya tidak dicentang, persetujuan berdasarkan role, struk, barcode, serta dukungan printer browser/native.
- Dashboard pemilik dan laporan. Daftar transaksi laporan menampilkan lima transaksi per halaman dan diperbarui otomatis saat halaman sedang dibuka.
- Service worker mendukung shell kasir offline. Pembaruan aplikasi diterapkan setelah pengguna memilih untuk memperbarui.
- Tindakan **Keluar & hapus data perangkat** menyinkronkan data tertunda sebelum menghapusnya. Jika sinkronisasi gagal atau masih ada event/masalah, data tidak dihapus. Jika tidak ada data tertunda, data perangkat langsung dihapus lalu sesi keluar.

<h2 align="center">Teknologi</h2>

<p align="center">
  <img src="assets/tech-badges/javascript.svg" height="28" alt="JavaScript" style="border-radius:6px;">
  <img src="assets/tech-badges/typescript.svg" height="28" alt="TypeScript" style="border-radius:6px;">
  <img src="assets/tech-badges/html5.svg" height="28" alt="HTML5" style="border-radius:6px;">
  <img src="assets/tech-badges/css3.svg" height="28" alt="CSS3" style="border-radius:6px;">
  <img src="assets/tech-badges/react.svg" height="28" alt="React" style="border-radius:6px;">
  <br>
  <img src="assets/tech-badges/nodejs.svg" height="28" alt="Node.js" style="border-radius:6px;">
  <img src="assets/tech-badges/vite.svg" height="28" alt="Vite" style="border-radius:6px;">
  <img src="assets/tech-badges/postgresql.svg" height="28" alt="PostgreSQL" style="border-radius:6px;">
  <img src="assets/tech-badges/capacitor.svg" height="28" alt="Capacitor" style="border-radius:6px;">
  <img src="assets/tech-badges/offline.svg" height="28" alt="Offline first" style="border-radius:6px;">
</p>
<p align="center">
Frontend dibangun dengan Vite/React, API berjalan pada Node.js, dan PostgreSQL Supabase menyimpan akun serta data sinkronisasi. Data kerja POS juga disimpan terenkripsi pada perangkat/browser; database tidak menggantikan backup perangkat.
</p>

## Struktur proyek

```text
.
├── app/
│   ├── index.html                 # Shell aplikasi web
│   ├── src/                       # Frontend React: routing, halaman, dan native bridge
│   │   ├── App.tsx
│   │   ├── main.tsx
│   │   └── pages/
│   └── pos/                       # Antarmuka dan runtime POS
│       ├── index.html
│       ├── runtime.js             # State lokal, transaksi, antrean, dan sinkronisasi
│       └── product-xlsx.js        # Pembaca Excel dan pembuat template
├── assets/                        # Branding dan font
├── android/                       # Proyek native Capacitor Android
├── db/
│   ├── schema.sql                 # Baseline skema database
│   └── migrations/                # Migrasi skema berurutan
├── scripts/                       # Build aset, migrasi, pemeliharaan, dan tes
├── server/                        # API Node.js, autentikasi, dan handler domain
├── shared/                        # Utilitas dan aturan domain browser/server
├── styles/                        # Design system, shell, dan utilitas CSS
├── public/                        # Aset statis hasil persiapan build
├── dist/                          # Hasil build web production
├── sw.js                          # Service worker sumber
├── package.json
└── README.md
```

Frontend React berada di `app/src/`; halaman kasir dan runtime POS berada di `app/pos/`. Backend ada di `server/`, sedangkan aturan domain yang digunakan browser maupun server ada di `shared/`. Build menyiapkan aset pada `public/`, lalu Vite menghasilkan rilis di `dist/`. Keduanya adalah direktori generated—jangan mengedit isinya langsung. Sumber gaya dan detail pipeline ada di [styles/README.md](styles/README.md).
