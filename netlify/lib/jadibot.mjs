import { randomBytes } from "node:crypto";
import { PRICE } from "./katalog.mjs";

// Token Jadibot = saldo. Paket Jadibot yang lunas menerbitkan satu kode (JB-XXXX-XXXX-XXXX-XXXX) bernilai N token.
// Kode ditebus di Dashboard > Pairing bot lalu saldo akun bertambah. Tiap 1 hari akses pairing memakai TOKEN_PER_HARI token:
// saat akses habis dan pairing dimulai lagi, saldo dipotong dan akses aktif 24 jam.
// Penyimpanan: Netlify Blobs, store "jadibot":
//   inv/<ref_id>  -> { token }                       (satu kode per tagihan, aman bila callback diulang)
//   tok/<kode>    -> { item, nilai, ref, uid, ... }  (uid kosong sampai ditebus)
//   user/<uid>    -> { saldo, until }                (until = ms epoch akhir akses aktif)

export const TOKEN_PER_HARI = 5;
export const NILAI = { "Jadibot 1 hari": 5, "Jadibot 7 hari": 35, "Jadibot 30 hari": 150 }; // token per paket; harganya di katalog.mjs
export const isJadibot = (item) => typeof item === "string" && Object.hasOwn(NILAI, item);

const HARI = 24 * 3600 * 1000;
const ALFABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // base32 Crockford, tanpa I L O U
const POLA = /^JB-[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/;

export function buatToken() {
  const bytes = randomBytes(10); // 80 bit
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  let s = "";
  for (let i = 15; i >= 0; i--) s += ALFABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return "JB-" + s.match(/.{4}/g).join("-");
}

export function normalisasi(t) {
  if (typeof t !== "string") return null;
  const s = t.trim().toUpperCase().replace(/[\s_]+/g, "-");
  return POLA.test(s) ? s : null;
}

const KEY_ADA = (e) => e && typeof e === "object";

export function buatJadibot(store) {
  const baca = (key) => store.get(key, { type: "json" });

  async function simpanToken({ item, ref, wa, paidAt }) {
    const token = buatToken();
    const rec = { item, nilai: NILAI[item], ref, wa: wa || "", paidAt: paidAt || null, uid: null, dibuat: Date.now() };
    const w = await store.setJSON(`tok/${token}`, rec, { onlyIfNew: true });
    if (w?.modified === false) throw new Error("tabrakan token, coba lagi");
    return token;
  }

  // Ubah data akun secara atomik (etag). fn(cur) mengembalikan data baru, atau null untuk menolak. Mengembalikan data baru atau null.
  async function ubahUser(uid, fn) {
    for (let i = 0; i < 4; i++) {
      const r = await store.getWithMetadata(`user/${uid}`, { type: "json" });
      const cur = KEY_ADA(r?.data) ? { saldo: Number(r.data.saldo) || 0, until: Number(r.data.until) || 0 } : { saldo: 0, until: 0 };
      const next = fn(cur);
      if (!next) return null;
      const w = await store.setJSON(`user/${uid}`, next, r ? { onlyIfMatch: r.etag } : { onlyIfNew: true });
      if (w?.modified !== false) return next;
    }
    throw new Error("akun sedang dipakai proses lain");
  }

  return {
    // inv = data tagihan dari API QiosPay (bukan dari callback). Mengembalikan kode, atau null bila bukan tagihan Jadibot yang sah.
    async terbitkan(inv) {
      if (!inv || inv.status !== "paid") return null;
      const item = (typeof inv.metadata?.item === "string" ? inv.metadata.item : inv.description) ?? "";
      if (!isJadibot(item) || inv.amount !== PRICE[item]) return null;
      if (!Number.isSafeInteger(inv.total_amount) || inv.total_amount !== inv.amount + inv.unique_code) return null;
      const merchant = process.env.QIOSPAY_MERCHANT_CODE?.trim();
      if (merchant && inv.merchant_code !== merchant) return null;
      const ref = inv.ref_id;
      if (!/^RC\d{13}\d{4}$/.test(ref ?? "")) return null;

      const ada = await baca(`inv/${ref}`);
      if (KEY_ADA(ada) && ada.token) return ada.token;
      const token = await simpanToken({ item, ref, wa: inv.metadata?.wa, paidAt: inv.paid_at });
      const w = await store.setJSON(`inv/${ref}`, { token }, { onlyIfNew: true });
      if (w?.modified === false) { // callback dan cek status berlomba; pakai kode pemenang
        await store.delete(`tok/${token}`);
        const menang = await baca(`inv/${ref}`);
        return KEY_ADA(menang) && menang.token ? menang.token : null;
      }
      return token;
    },

    // Kode buatan admin (pembayaran manual / bukti transfer).
    async terbitkanAdmin(item) {
      if (!isJadibot(item)) return null;
      return simpanToken({ item, ref: "admin", wa: "", paidAt: null });
    },

    // Gerbang pairing untuk akun uid. mentah = kode yang diisi (boleh kosong bila saldo/akses sudah ada).
    // Mengembalikan { ok:true, saldo, until } atau { ok:false, status, error }.
    async izinkan(uid, mentah) {
      const gagal = (status, error) => ({ ok: false, status, error });
      if (typeof mentah === "string" && mentah.trim()) {
        const token = normalisasi(mentah);
        if (!token) return gagal(400, "Format token salah. Contoh: JB-ABCD-EFGH-JKMN-PQRS");
        const r = await store.getWithMetadata(`tok/${token}`, { type: "json" });
        const rec = r?.data;
        if (!KEY_ADA(rec) || !isJadibot(rec.item)) return gagal(404, "Token tidak ditemukan. Periksa lagi atau hubungi admin.");
        if (rec.uid && rec.uid !== uid) return gagal(403, "Token ini sudah dipakai akun lain.");
        if (!rec.uid) { // tandai terpakai dulu (etag), baru tambah saldo
          const w = await store.setJSON(`tok/${token}`, { ...rec, uid, ditebus: Date.now() }, { onlyIfMatch: r.etag });
          if (w?.modified === false) return gagal(409, "Token sedang diproses. Coba lagi sebentar lagi.");
          await ubahUser(uid, (u) => ({ ...u, saldo: u.saldo + (rec.nilai ?? NILAI[rec.item]) }));
        } // rec.uid === uid: sudah pernah ditebus akun ini, saldonya sudah masuk
      }
      const u = await ubahUser(uid, (cur) => {
        if (cur.until > Date.now()) return cur; // akses hari ini masih aktif, tidak memotong saldo
        if (cur.saldo < TOKEN_PER_HARI) return null;
        return { saldo: cur.saldo - TOKEN_PER_HARI, until: Date.now() + HARI };
      });
      if (!u) return gagal(402, `Token habis. 1 hari pairing = ${TOKEN_PER_HARI} token. Beli paket Jadibot, lalu isi kolom Token jadibot.`);
      return { ok: true, saldo: u.saldo, until: u.until };
    },
  };
}

// Store sungguhan, dibuat saat dipakai (bukan saat modul dimuat) supaya error konfigurasi tertangkap oleh pemanggil.
export async function jadibotNetlify() {
  const { getStore } = await import("@netlify/blobs");
  return buatJadibot(getStore({ name: "jadibot", consistency: "strong" }));
}
