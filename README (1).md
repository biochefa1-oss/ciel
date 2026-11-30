# RACIEL VIP

Situs katalog paket bot WhatsApp, script, dan panel (tampilan Raciel VIP: gerbang 3D). Situs menggunakan HTML/CSS/JavaScript, esbuild untuk modul login, Netlify Identity untuk akun, dan Netlify Functions untuk pembayaran dan integrasi WhatsApp.

## Pengembangan lokal

1. Gunakan Node.js 22 atau yang lebih baru dan jalankan `npm ci`.
2. Jalankan `npm run cek` untuk memeriksa kelengkapan fungsi, aset, dan markup login.
3. Jalankan `npm run build`, lalu `netlify dev --port 8889`. Uji login Identity pada deploy Netlify, bukan melalui server lokal.

## Konfigurasi deploy

Deploy lewat Git (push ke GitHub, lalu **Add new project > Import an existing project**) atau Netlify CLI (`npx netlify deploy --build --prod`). Jangan pakai seret-lepas (Netlify Drop): perintah build tidak dijalankan sehingga fungsi pembayaran, akun, dan React CH tidak berjalan semestinya.

Setelah deploy pertama, aktifkan Identity di dashboard Netlify, isi variabel di bawah, lalu deploy ulang.

Atur variabel berikut di Netlify dengan cakupan Functions. Jangan menyimpan nilainya di repositori.

| Variabel | Kegunaan |
| --- | --- |
| `QIOSPAY_API_KEY` | API Key toko QiosPay (diawali `qp_live_`), dikirim lewat header `x-api-key`. |
| `QIOSPAY_PRIVATE_KEY` | Private Key toko (`whsec_...`): verifikasi tanda tangan callback dan penandatanganan token status QRIS. |
| `QIOSPAY_MERCHANT_CODE` | Opsional. Kode merchant; bila diisi, callback dari toko lain tidak di-acc. |
| `FONNTE_TOKEN`, `ADMIN_WA` | Pengiriman bukti transfer dan notifikasi QRIS ke WhatsApp admin dan balasan otomatis ke pembeli melalui perangkat Fonnte. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Pengiriman screenshot bukti transfer ke Telegram admin (sendPhoto). Jika kosong, bukti dikirim lewat Fonnte seperti sebelumnya. |
| `TELEGRAM_WEBHOOK_SECRET` | Opsional. Kata sandi acak untuk tombol Terima/Tolak bukti transfer (huruf, angka, `_`, `-`). |
| `SITE_URL` | Alamat situs (contoh `https://nama-situs.netlify.app`, tanpa garis miring akhir). Dipakai untuk `callback_url` QiosPay. |
| `IZZXD_APIKEY` | Kredensial React CH. |
| `IZZXD_API_BASE` | Opsional, jika host API React CH berbeda dari bawaan. |
| `JADIBOT_ADMIN_KEY` | Opsional, minimal 24 karakter acak. Kunci admin untuk menerbitkan token Jadibot manual lewat `jbtoken` (lihat bagian Token Jadibot). |
| `PAIR_API_BASE`, `PAIR_APIKEY` | Alamat HTTPS dan kunci server bot untuk pairing otomatis (lihat bagian Pairing bot). |

QiosPay memakai `https://my.qiospay.com/v1` (`POST /invoices` untuk tagihan, `GET /invoices/{id}` untuk status). Setiap tagihan dari situs menyertakan `callback_url` produksi secara otomatis. Isi juga kolom **Callback URL** di menu Toko & API Key QiosPay dengan alamat di bawah supaya tombol "Tes callback" (event `ping`) membalas 200:

```text
https://NAMA-SITUS-ANDA.netlify.app/.netlify/functions/qiospay-callback
```

### Return URL

Isi **Return URL** di menu Toko & API Key QiosPay dengan `https://NAMA-SITUS-ANDA.netlify.app/.netlify/functions/selesai`. Fungsi `selesai` memverifikasi `signature` parameter kembali, mengambil ulang status dari API QiosPay, lalu menampilkan halaman lunas, menunggu, kedaluwarsa, atau dibatalkan. Halaman ini hanya menampilkan status; acc pesanan tetap lewat callback.

### Auto acc

Saat QiosPay mengirim `invoice.paid`, `qiospay-callback` melakukan ini:

1. Memverifikasi header `X-QiosPay-Signature` (HMAC-SHA256 `t + "." + raw_body` dengan Private Key, selisih waktu maksimal 10 menit).
2. Mengambil ulang tagihan lewat API QiosPay dan hanya memakai data itu, bukan isi callback.
3. Mencocokkan: status `paid`, harga paket di `netlify/lib/katalog.mjs` sama dengan nominal tagihan, `total_amount` = nominal + kode unik, dan kode merchant bila `QIOSPAY_MERCHANT_CODE` diisi.
4. Bila cocok: pesan "DITERIMA OTOMATIS" ke Telegram admin (cadangan: WhatsApp admin) dan pesan konfirmasi ke WhatsApp pembeli lewat Fonnte.
5. Bila tidak cocok: pesan "PERLU CEK MANUAL" ke admin dan tidak ada balasan ke pembeli.

Callback hanya dibalas 2xx setelah admin diberi tahu; bila gagal, QiosPay mengulang hingga 6 kali. Tagihan dengan `order_id` bukan buatan situs ini diabaikan. Belum ada penyimpanan status, jadi callback yang diulang setelah berhasil diproses dapat mengirim notifikasi dua kali. Membuka URL callback di browser bukan pengujian karena browser mengirim `GET`.

Bukti transfer dikirim otomatis ke Telegram admin bila `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID` terisi. File harus berupa JPG, PNG, atau WebP berukuran kurang dari 4 MB. Jika pengiriman otomatis gagal, pembeli dapat membuka WhatsApp admin dan mengirim screenshot secara manual.

Untuk tombol **Terima**/**Tolak**, isi `TELEGRAM_WEBHOOK_SECRET`, deploy ulang, lalu daftarkan webhook sekali:

```text
https://api.telegram.org/botTOKEN_BOT/setWebhook?url=https://NAMA-SITUS-ANDA.netlify.app/.netlify/functions/telegram-callback&secret_token=SECRET_ANDA&allowed_updates=["callback_query"]
```

Tombol hanya menandai pesan di Telegram dan menyiapkan balasan WhatsApp; tidak mengecek mutasi dan tidak mengirim pesan otomatis.

Tombol login Google mengikuti pengaturan penyedia OAuth di Netlify Identity.

Setelah deploy, gunakan lingkungan uji penyedia jika tersedia untuk mengecek login, pembuatan dan status QRIS, callback, bukti transfer, dan React CH. Pemeriksaan build tidak melakukan transaksi atau mengirim pesan.

## Pairing bot

Halaman Dashboard > Pairing bot memanggil `/.netlify/functions/pair` (wajib login). Sesi WhatsApp tidak bisa hidup di Netlify Functions, jadi fungsi ini meneruskan ke server bot milikmu lewat `PAIR_API_BASE`. Server bot harus menyediakan:

- `POST {PAIR_API_BASE}/pair` dengan header `Authorization: Bearer PAIR_APIKEY` dan body `{"number":"6281234567890","mode":"code"|"qr","owner":"<id akun>"}`. Balasan `{"id":"abc","code":"ABCD1234","expires_in":120}` untuk mode `code`, atau `{"id":"abc","qr":"data:image/png;base64,...","expires_in":60}` untuk mode `qr`.
- `GET {PAIR_API_BASE}/pair/{id}?owner=<id akun>` membalas `{"status":"waiting"|"connected"|"expired"}`. Pada mode `qr`, balasan status yang masih `waiting` boleh menyertakan `qr` terbaru (QR WhatsApp berganti tiap ±20 detik) dan halaman memperbarui gambarnya. Server bot wajib menolak `id` yang bukan milik `owner`.

Server bot untuk kontrak ini sudah tersedia di repositori bot (`src/lib/sytx-pair-api.js`, lihat `PAIRING_WEB.md` di sana). `PAIR_API_BASE` boleh HTTPS (autentikasi Bearer) atau HTTP biasa (autentikasi HMAC; kunci tidak dikirim), dan `PAIR_APIKEY` harus sama dengan nilai di bot.

Fungsi ini sendiri belum membatasi laju dan belum mengecek paket aktif; server bot (`sytx-pair-api.js`) menegakkan paket jadibot aktif, batas total, dan batas percobaan per akun.

## Token Jadibot (wajib bayar)

Token adalah saldo akun. **1 hari akses pairing = 5 token.** Alurnya:

1. Pembeli membayar paket Jadibot lewat QRIS: **1 hari** (Rp3.000, 5 token), **7 hari** (Rp15.000, 35 token), atau **30 hari** (Rp45.000, 150 token). Setelah lunas, server menerbitkan satu kode `JB-XXXX-XXXX-XXXX-XXXX`. Kode muncul di dialog pembayaran dan di halaman Return URL, dan dikirim ke admin (Telegram) dan pembeli (WhatsApp lewat Fonnte). Satu tagihan hanya menerbitkan satu kode, walau callback diulang.
2. Di Dashboard > Pairing bot, pembeli login, mengisi kode, lalu menekan Mulai pairing. Kode terikat ke akun itu (tidak bisa dipakai akun lain) dan nilainya masuk ke saldo.
3. Saat pairing dimulai dan akses belum aktif, saldo dipotong 5 token dan akses aktif 24 jam; pairing ulang dalam 24 jam itu tidak memotong lagi. Kolom kode boleh dikosongkan selama saldo cukup.
4. Saldo kurang dari 5 dan tanpa kode valid: `pair` membalas 402 dan tidak meneruskan apa pun ke server bot.

Data disimpan di Netlify Blobs (store `jadibot`): `inv/<order>`, `tok/<kode>`, `user/<id akun>` (saldo dan akhir akses). Bila penyimpanan tidak bisa dipakai, pairing ditolak (503), bukan dibuka.

Pembayaran manual (bukti transfer) atau kode yang gagal dibuat otomatis: isi `JADIBOT_ADMIN_KEY`, lalu terbitkan dari terminal tanpa menaruh kunci di riwayat:

```text
read -s K; curl -s -X POST https://NAMA-SITUS-ANDA.netlify.app/.netlify/functions/jbtoken -H "Authorization: Bearer $K" -d '{"item":"Jadibot 7 hari"}'; unset K
```

**Jadibot Permanen** (Rp40.000) tidak memakai token: setelah lunas, pembeli diarahkan ke WhatsApp admin (dialog pembayaran, halaman Return URL, dan pesan WhatsApp ke pembeli) untuk diproses manual.

Harga paket ada di `netlify/lib/katalog.mjs` (harus sama dengan array `S` di `public/index.html`); jumlah token per paket (`NILAI`) dan token per hari (`TOKEN_PER_HARI`) ada di `netlify/lib/jadibot.mjs`.

## Samurai dan efek pembuka

- `public/samurai.png` adalah foto samurai (hasil potong latar), dipasang di adegan 3D pada penghujung gerbang (billboard di `index.html`, blok `SAM`). Ia bergoyang pelan dan baru muncul saat teks langkah selesai.
- Di akhir gulir, kamera digeser (`setViewOffset`) dan ukuran samurai dihitung ulang (`fitSam`) supaya seluruh badan sampai pedang berada di atas panel `#end`, tidak tertutup teks. Perhitungan diulang saat ukuran layar atau font berubah.
- Animasi bercak darah (`<canvas id="bl">`) berjalan sekali setelah halaman selesai dimuat, lalu memudar. Pengguna dengan `prefers-reduced-motion` tidak melihatnya.

## Alur Pintu, Gerbang, Isi

Tampilan dibagi tiga tahap, dengan penanda tahap di bagian atas layar:

1. **Pintu**: intro (`#hero`, tombol Maju).
2. **Gerbang**: perjalanan 3D saat menggulir sampai kuil dan samurai.
3. **Isi**: dashboard bergaya manga (`#isi`) yang dibuka tombol **Masuk ke isi** di akhir gerbang. Isinya katalog paket, Pairing bot, React CH, FAQ, Akun, Bayar QRIS, dan Kontak admin. Tombol di dalamnya memakai atribut `data-open` yang sama dengan dialog lama, jadi alur pembayaran dan pairing tidak berubah. Harga "Mulai" dibaca otomatis dari katalog `#cat`. Tombol **Login** (`#ben`) di akhir gerbang tetap membuka login.

### Angin dan darah

- Samurai di gerbang (mesh bersegmen) dan di panel Isi (kanvas `#isw`) bergerak tertiup angin: rambut berkibar, jubah dan hakama bergoyang, dengan hembusan yang naik turun. Pengguna dengan `prefers-reduced-motion` melihat gambar diam di panel Isi.
- Bercak darah muncul satu per satu (jeda sekitar 0,56 detik, urutan acak di sepanjang goresan), lalu memudar. Atur jumlah dan jeda di fungsi `build` pada skrip `<canvas id="bl">`.
