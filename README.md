# Loka Apparel

Aplikasi toko pakaian sederhana dengan katalog publik dan dashboard admin. Dibangun menggunakan Node.js, Express, MySQL, dan JavaScript tanpa framework frontend.

## Fitur

- Katalog, pencarian, filter, keranjang, dan checkout responsif.
- Manajemen produk dan stok dari dashboard admin.
- Manajemen pesanan, status, pembayaran, refund, dan riwayat status.
- Snapshot kontak dan alamat customer pada setiap pesanan.
- Dashboard analitik penjualan dan produk terlaris.
- Session admin tersimpan di MySQL, perlindungan CSRF, dan pembatasan percobaan login/checkout.
- Backup database terenkripsi dengan AES-256-GCM.

> Pilihan metode pembayaran hanya dicatat pada pesanan. Aplikasi belum terhubung ke payment gateway dan tidak memproses pembayaran atau refund secara otomatis.

## Persyaratan

- Node.js 20 atau lebih baru
- MySQL 8+
- MySQL command-line tools (`mysql` untuk setup dan `mysqldump` untuk backup)

## Menjalankan secara lokal (Windows)

1. Buat database MySQL:

   ```cmd
   mysql -u root -p -e "CREATE DATABASE loka_apparel CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
   mysql -u root -p < database\schema.sql
   ```

2. Salin `.env.example` menjadi `.env`, lalu isi pengaturan koneksi database:

   ```cmd
   copy .env.example .env
   ```

   Atur `DB_HOST`, `DB_USER`, `DB_PASSWORD`, dan `DB_NAME`. Untuk TLS MySQL, isi `DB_SSL_CA` dengan path ke CA tepercaya. `DB_SERVER_PUBLIC_KEY` hanya alternatif untuk koneksi lokal tanpa TLS; jangan gunakan sebagai pengganti TLS melalui jaringan.

3. Instal dependensi, buat akun admin, lalu jalankan aplikasi:

   ```cmd
   npm.cmd ci
   ```

   Isi sementara `ADMIN_NAME`, `ADMIN_EMAIL`, dan `ADMIN_PASSWORD` (minimal 12 karakter) di `.env`, kemudian:

   ```cmd
   node scripts\createAdmin.js
   ```

   Hapus nilai bootstrap admin dari `.env` setelah akun berhasil dibuat.

   ```cmd
   npm.cmd start
   ```

   Buka `http://localhost:3000`; dashboard admin tersedia di `http://localhost:3000/login`.

Untuk PowerShell, gunakan `npm.cmd` jika kebijakan execution Windows memblokir `npm.ps1`.

## Database yang sudah ada

Buat backup terlebih dahulu, lalu jalankan migrasi idempotent:

```cmd
npm.cmd run migrate
```

Migrasi menambahkan kolom dan indeks yang diperlukan, menyelaraskan skema admin/riwayat status, dan mengisi snapshot pesanan lama dari profil customer yang saat ini tersimpan. Perubahan alamat customer yang terjadi sebelum migrasi tidak dapat dipulihkan.

## Pengujian

Jalankan tes dengan:

```cmd
npm.cmd test
```

## Backup terenkripsi

Backup memerlukan `BACKUP_ENCRYPTION_KEY`, yaitu kunci acak 32-byte dalam format base64 atau 64 karakter hex. Buat kunci dengan:

```cmd
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Simpan kunci di secret manager atau lokasi terlindungi yang terpisah dari backup; jangan commit ke Git. Tambahkan nilainya ke lingkungan proses, lalu buat backup:

```cmd
node scripts\backupDatabase.js
```

Untuk mengenkripsi backup SQL lama:

```cmd
node scripts\encryptBackupFile.js backups\lama.sql backups\lama.sql.enc
```

Untuk mendekripsi dan memverifikasi backup sebelum pemulihan:

```cmd
node scripts\decryptBackup.js backups\backup.sql.enc backups\restore.sql
```

File hasil dekripsi berisi SQL plaintext; simpan dengan aman dan hapus setelah proses pemulihan. Panduan konfigurasi production dan pemulihan lebih lengkap tersedia di [DEPLOYMENT.md](DEPLOYMENT.md).

## Catatan deployment

- Production wajib memakai akun MySQL khusus non-root, password yang kuat, CA TLS tepercaya, `NODE_ENV=production`, dan `SESSION_SECRET` acak minimal 32 karakter.
- Tempatkan aplikasi di belakang HTTPS dan reverse proxy tepercaya. Throttle login/checkout saat ini berbasis proses; gunakan rate-limit store bersama jika menjalankan beberapa instance.
- Jangan commit `.env`, backup, sertifikat privat, atau `node_modules`. `.gitignore` mengecualikan lokasi-lokasi tersebut; gunakan `.env.example` sebagai template.
