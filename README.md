# Pengingat Salat Berjamaah LPPAI UNISDA

Dashboard Bidang Ketakmiran untuk menyiapkan satu pengingat bagi beberapa dekan. Isi detail kegiatan, pilih kontak, periksa pratinjau, lalu pilih **Salin Pesan** atau **Buka WhatsApp** pada kartu penerima. Operator menekan **Kirim** sendiri di WhatsApp.

## Menjalankan secara lokal

Gunakan [Node.js 24 LTS](https://nodejs.org/en/download). Server memakai API bawaan Node.js dan menyajikan HTML, CSS, serta modul JavaScript langsung. Playwright hanya dipakai saat pengujian.

```powershell
git clone https://github.com/danbelajardanbelajar-blip/jamaah.maktab.my.id.git
cd jamaah.maktab.my.id
git switch main
npm.cmd ci
npm.cmd run check
```

Jika berkas privat belum tersedia, salin template dengan perintah di bawah. Lewati penyalinan jika berkas privat sudah berisi konfigurasi.

```powershell
Copy-Item config/operator.example.json config/operator.local.json
node -p "require('node:crypto').randomBytes(24).toString('base64url')"
```

Buka `config/operator.local.json`. Atur `username` dan simpan hasil generator di `password` pada daftar `operators`. Simpan kredensial operator di pengelola kata sandi. Jalankan aplikasi dan buka [http://127.0.0.1:3000](http://127.0.0.1:3000). Masukkan kredensial pada dialog autentikasi browser.

```powershell
npm.cmd start
```

## Konfigurasi privat

Berkas default adalah `config/operator.local.json`. Gunakan variabel lingkungan `JAMAAH_CONFIG` untuk menentukan lokasi lain. Berkas dibaca saat server mulai. Restart layanan setelah mengubahnya.

- `mode` bernilai `demo` untuk kontak fiktif. Mode ini menonaktifkan tombol WhatsApp dan menolak pembuatan tautan pada server. Gunakan `live` dengan kontak yang sudah diverifikasi.
- `operators` memuat satu atau beberapa entri dengan `username` unik dan `password` masing-masing. Semua akun memiliki akses operator yang sama. Kata sandi berisi karakter ASCII tanpa spasi, maksimal 128 karakter. Mode produksi mensyaratkan minimal 20 karakter. Konfigurasi lama dengan satu objek `operator` tetap bisa digunakan.
- Tiap entri di `contacts` memiliki `id` yang unik, `contactLabel` untuk label kartu, `listedUnit` untuk unit pada kartu, `officialRecipient` untuk sapaan, `officialFaculty` untuk baris fakultas, dan `whatsapp` untuk nomor tujuan.
- Gunakan string kosong untuk unit, nama resmi penerima, atau nama resmi fakultas yang belum diketahui. `whatsapp` menerima format `08…`, `+628…`, dan `628…`, termasuk spasi dan tanda hubung.

Simpan konfigurasi, kata sandi, dan kunci SSH di luar file terlacak Git. Di VPS, simpan konfigurasi terpisah dari checkout dengan izin baca terbatas untuk layanan.

## Pengujian

```powershell
npm.cmd run check
npm.cmd test
npx.cmd playwright install chromium --only-shell
npm.cmd run test:browser
```

Tidak ada tahap kompilasi atau bundling. `npm run check` memeriksa sintaks modul yang akan dijalankan. Pengujian browser memakai Chromium headless pada ukuran desktop dan emulasi Pixel 7. Pengujian memakai data fiktif dan mencegat navigasi draf sebelum keluar dari server lokal. Untuk menjalankan browser headless di Ubuntu bersih, pasang dependensi sistem dengan `npx playwright install --with-deps chromium --only-shell`. [Dokumentasi Playwright](https://playwright.dev/docs/browsers).

## Deployment ke VPS Ubuntu

Arahkan DNS `jamaah.maktab.my.id` ke VPS, lalu pastikan VPS dapat menerima koneksi TCP pada port 80 dan 443. Jika memakai record AAAA, arahkan juga alamat IPv6 ke VPS. Untuk repo privat, gunakan akses GitHub yang telah diberikan pada VPS.

### SSH dari PowerShell

```powershell
ssh -i "$env:USERPROFILE\.ssh\<NAMA_FILE_KUNCI>" -o IdentitiesOnly=yes -o PreferredAuthentications=publickey ubuntu@<IP_ATAU_HOST_VPS>
```

### Instalasi pertama

Pasang Git, Nginx, dan Node.js 24 LTS. Untuk Node.js, unduh arsip **Standalone Binary** Linux sesuai arsitektur VPS dari [halaman unduhan resmi](https://nodejs.org/en/download), verifikasi checksum bertanda tangan sesuai [panduan Node.js](https://github.com/nodejs/node#verifying-binaries), lalu ekstrak arsip terverifikasi ke `/usr/local` dengan `sudo tar -xJf "$NODE_ARCHIVE" -C /usr/local --strip-components=1`. Isi `NODE_ARCHIVE` dengan path arsip `.tar.xz` yang sudah diverifikasi. Jalankan langkah ini melalui akun pengelola checkout, misalnya `ubuntu`.

```bash
sudo apt update
sudo apt install git nginx
node --version
npm --version
sudo install -d -o "$(id -un)" -g "$(id -gn)" /opt/jamaah
git clone https://github.com/danbelajardanbelajar-blip/jamaah.maktab.my.id.git /opt/jamaah
cd /opt/jamaah
git switch main
npm ci --omit=dev
npm run check
```

Siapkan akun layanan dan konfigurasi untuk instalasi pertama.

```bash
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin jamaah
sudo install -d -m 0750 -o root -g jamaah /etc/jamaah
sudo install -m 0640 -o root -g jamaah config/operator.example.json /etc/jamaah/operator.json
node -p "require('node:crypto').randomBytes(24).toString('base64url')"
sudoedit /etc/jamaah/operator.json
```

Isi kredensial dan data privat yang sesuai di `/etc/jamaah/operator.json`. Simpan unit berikut dengan `sudoedit /etc/systemd/system/jamaah.service`. Jika Node.js dipasang di lokasi berbeda, sesuaikan path absolut pada `ExecStart` dengan hasil `command -v node` yang bisa diakses akun layanan.

```ini
[Unit]
Description=Pengingat Salat Berjamaah LPPAI UNISDA
After=network.target

[Service]
Type=simple
User=jamaah
Group=jamaah
WorkingDirectory=/opt/jamaah
Environment=NODE_ENV=production
Environment=JAMAAH_CONFIG=/etc/jamaah/operator.json
Environment=PORT=3000
ExecStart=/usr/local/bin/node /opt/jamaah/src/server.js
Restart=on-failure
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now jamaah
sudo systemctl status jamaah
sudo journalctl -u jamaah -n 50 --no-pager
```

### Nginx dan HTTPS

Simpan konfigurasi berikut dengan `sudoedit /etc/nginx/sites-available/jamaah.maktab.my.id`. Node.js mendengarkan pada loopback. Dalam mode produksi, Node.js memeriksa `X-Forwarded-Proto` yang ditulis ulang oleh Nginx.

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name jamaah.maktab.my.id;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $remote_addr;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/jamaah.maktab.my.id /etc/nginx/sites-enabled/jamaah.maktab.my.id
sudo nginx -t && sudo systemctl reload nginx
```

Pasang Certbot sesuai [panduan Certbot untuk Nginx](https://certbot.eff.org/instructions?ws=nginx&os=ubuntufocal). Setelah DNS aktif, minta sertifikat dan aktifkan pengalihan HTTP ke HTTPS.

```bash
sudo certbot --nginx --redirect -d jamaah.maktab.my.id
sudo nginx -t
sudo certbot renew --dry-run
curl -sS -o /dev/null -w '%{http_code}\n' http://jamaah.maktab.my.id/
curl -sS -o /dev/null -w '%{http_code}\n' https://jamaah.maktab.my.id/
```

HTTP diharapkan mengalihkan browser ke HTTPS. HTTPS mengembalikan `401` sebelum operator masuk lewat [dashboard](https://jamaah.maktab.my.id/).

### Pembaruan

```bash
cd /opt/jamaah
git switch main
git pull --ff-only
npm ci --omit=dev
npm run check
sudo systemctl restart jamaah
sudo systemctl status jamaah
sudo journalctl -u jamaah -n 50 --no-pager
```
