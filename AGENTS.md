# RACIEL VIP

- `public/index.html` berisi tampilan Raciel VIP (gerbang 3D), katalog, antarmuka pembayaran, pairing, React CH, dan login. Skrip pembayaran dan React CH di dalamnya disalin apa adanya dari versi lama; jangan diubah tanpa alasan. Video di `public/v/` belum dipakai tampilan baru.
- `src/auth.js` menyediakan UI Netlify Identity. esbuild menghasilkan `public/auth.js` saat build; jangan menyunting atau melacak file hasil bundel ini.
- `netlify/functions/` berisi delapan endpoint (pembayaran lewat QiosPay, `qiospay-callback.mjs` melakukan auto acc, `selesai.mjs` adalah halaman Return URL) (termasuk `pair.mjs`, teruskan ke server bot lewat `PAIR_API_BASE`). Pertahankan jalur `/.netlify/functions/` karena browser dan pemasok webhook merujuknya.
- Token Jadibot: `netlify/lib/jadibot.mjs` (logika dan penyimpanan Netlify Blobs), dipakai `pay.mjs` (token ikut dibalas saat lunas), `qiospay-callback.mjs`, `selesai.mjs`, dan `pair.mjs` (gerbang wajib bayar). `jbtoken.mjs` untuk admin. Nama paket di `NILAI` harus sama dengan `katalog.mjs`.
- `netlify/cek.mjs` memeriksa fungsi dan aset sebelum bundel login dibuat. Sesuaikan pemeriksaan bila nama endpoint atau aset berubah.
- Harga QRIS bersumber dari katalog server di `netlify/lib/katalog.mjs` (dipakai `pay.mjs` dan callback untuk auto acc). Perbarui harga server dan frontend (array `S` di `public/index.html`) bersama-sama. Callback tidak mempercayai status atau nominal dari permintaan masuk.
- Tulis pesan antarmuka dalam bahasa Indonesia dan baca semua kredensial penyedia di runtime tanpa meneruskannya ke browser atau log.
- `public/samurai.png` dipakai sebagai tekstur billboard di adegan 3D (blok `SAM` di `index.html`); jaga rasio sekitar 0,4975 (399:802). Panel `#end` jangan ditaruh di atas samurai: tingginya dipakai `fitSam` untuk menempatkan samurai.
- `<canvas id="bl">` adalah animasi bercak darah sekali putar saat halaman dibuka; jangan beri `pointer-events`.
- `#isi` (dashboard manga) dan blok skripnya berada di `public/index.html` sebelum `/auth.js`. Id `isi`, `bisi`, `isb`, `ilg`, `ilg2`, `stg`, `stg2`, `isu`, `iso` dan `ben` dipakai skrip; jangan diganti nama. Tombol di `#isi` membuka dialog lewat `data-open`.
- `public/bg.jpg` adalah latar adegan 3D (lapisan `#bgl` di belakang kanvas WebGL yang transparan; jangan setel `sc.background`). `#bgl` bergerak: zoom/putar lambat dan kilat lewat CSS, paralaks pointer dan gulir lewat `frame()`. `public/bgm.mp3` diputar `<audio id="bgm">` saat gestur pertama dan ikut tombol ♪ (`#bs`).
