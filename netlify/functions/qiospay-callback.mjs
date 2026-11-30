import { PRICE, PERMANEN, ADMIN_WA_LINK } from "../lib/katalog.mjs";
import { sendWhatsApp } from "../lib/fonnte.mjs";
import { configured, getInvoice, verifyCallback } from "../lib/qiospay.mjs";
import { kirimTelegram } from "../lib/telegram.mjs";
import { isJadibot, jadibotNetlify } from "../lib/jadibot.mjs";

const json = (status, body, headers) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const clean = (value, n = 80) => typeof value === "string" ? value.replace(/[\r\n]+/g, " ").trim().slice(0, n) : "";
const rp = (n) => "Rp" + n.toLocaleString("id-ID");
const waktu = (iso) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }).format(Number.isFinite(Date.parse(iso)) ? new Date(iso) : new Date()) + " WIB";

// Admin diberi tahu lewat Telegram; bila Telegram belum diisi atau gagal, lewat WhatsApp (Fonnte).
async function beriTahuAdmin(text, buttons) {
  return (await kirimTelegram(text, buttons)) || (await sendWhatsApp(text)) === "accepted";
}

// POST dari QiosPay. Balas 2xx hanya bila admin sudah diberi tahu, supaya QiosPay mengulang (hingga 6x) bila gagal.
export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Gunakan POST" }, { Allow: "POST" });
  if (!configured()) return json(503, { error: "QiosPay belum tersedia" });

  const raw = Buffer.from(await req.arrayBuffer());
  if (!verifyCallback(req.headers.get("x-qiospay-signature"), raw)) return json(401, { error: "Tanda tangan tidak valid" });

  let event;
  try { event = JSON.parse(raw.toString("utf8")); } catch { return json(400, { error: "Body tidak valid" }); }
  if (event?.event === "ping") return json(200, { ok: true, pong: true });
  if (event?.event !== "invoice.paid") return json(200, { ok: true });

  const id = event.data?.id;
  if (typeof id !== "string" || !/^[\w-]{1,128}$/.test(id)) return json(400, { error: "ID tagihan tidak valid" });
  // Hanya tagihan buatan situs ini (pay.mjs); tagihan lain di toko yang sama diabaikan.
  if (!/^RC\d{13}\d{4}$/.test(event.data?.ref_id ?? "")) return json(200, { ok: true, ignored: true });

  // Jangan percaya isi callback: ambil ulang dari API QiosPay dan pakai data itu.
  let inv;
  try { inv = await getInvoice(id); } catch { return json(502, { error: "Status tidak bisa dicek" }); }
  if (!inv || inv.status !== "paid") return json(502, { error: "Pembayaran belum bisa diverifikasi" });

  const item = clean(inv.metadata?.item) || clean(inv.description);
  const wa = clean(inv.metadata?.wa, 20);
  const price = Object.hasOwn(PRICE, item) ? PRICE[item] : undefined;
  const merchant = process.env.QIOSPAY_MERCHANT_CODE?.trim();
  const total = inv.total_amount;

  const masalah = [];
  if (inv.ref_id !== event.data.ref_id) masalah.push("order ID callback tidak sama dengan data QiosPay");
  if (price === undefined) masalah.push(`paket "${item || "-"}" tidak ada di katalog`);
  else if (inv.amount !== price) masalah.push(`harga paket Rp${price} tidak sama dengan nominal tagihan ${inv.amount}`);
  if (!Number.isSafeInteger(total) || total !== inv.amount + inv.unique_code) masalah.push("total bayar tidak sama dengan nominal + kode unik");
  if (merchant && inv.merchant_code !== merchant) masalah.push("kode merchant tidak cocok");

  const detail = `Paket: ${item || "-"}\nNominal: ${Number.isSafeInteger(total) ? rp(total) : "-"}\nPembayar: ${clean(inv.paid_by) || "-"}\nNo. WA pembeli: ${wa || "-"}\nOrder: ${inv.ref_id}\nWaktu bayar: ${waktu(inv.paid_at)}`;
  const nomor = /^628\d{8,12}$/.test(wa) ? wa : "";

  if (masalah.length) {
    const text = `⚠️ PERLU CEK MANUAL\nPembayaran masuk tetapi tidak cocok, jadi TIDAK di-acc otomatis.\n${masalah.map((m) => `- ${m}`).join("\n")}\n\n${detail}`;
    if (!(await beriTahuAdmin(text))) return json(502, { error: "Notifikasi admin gagal" });
    return json(200, { ok: true, paid: true, accepted: false });
  }

  // Paket Jadibot: terbitkan token (idempoten per tagihan). Gagal tidak membatalkan acc; admin diberi tahu untuk membuat manual.
  let token = "", tokenGagal = false;
  if (isJadibot(item)) {
    try { token = (await (await jadibotNetlify()).terbitkan(inv)) ?? ""; } catch { console.error("jadibot: token gagal diterbitkan"); }
    tokenGagal = !token;
  }
  const infoToken = token ? `\nToken jadibot: ${token}` : tokenGagal ? "\n⚠️ Token jadibot GAGAL dibuat otomatis, terbitkan manual (endpoint jbtoken)." : "";
  const pesan = `Halo, pembayaran paket ${item} sebesar ${rp(total)} sudah kami terima. ` + (token
    ? `Token jadibot kamu: ${token}\nBuka Dashboard > Pairing bot di situs, isi kolom Token jadibot, lalu pairing. Jangan bagikan token ini.`
    : item === PERMANEN ? `Paket ini tanpa token. Hubungi admin untuk diproses: ${ADMIN_WA_LINK}`
    : "Pesananmu segera diproses admin. Terima kasih.");
  const tombol = nomor ? [[{ text: "💬 Chat pembeli", url: `https://wa.me/${nomor}?text=${encodeURIComponent(pesan)}` }]] : undefined;
  if (!(await beriTahuAdmin(`✅ DITERIMA OTOMATIS\nUang masuk dan cocok dengan harga paket.\n\n${detail}${infoToken}`, tombol)))
    return json(502, { error: "Notifikasi admin gagal" });

  // Balasan ke pembeli bersifat tambahan: kegagalannya tidak membatalkan acc.
  const buyer = nomor ? await sendWhatsApp(pesan, undefined, undefined, nomor) : "unavailable";
  return json(200, { ok: true, paid: true, accepted: true, buyerNotified: buyer === "accepted" });
};
