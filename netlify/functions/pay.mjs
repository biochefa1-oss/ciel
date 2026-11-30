import crypto from "node:crypto";
import { PRICE } from "../lib/katalog.mjs";
import { configured, createInvoice, getInvoice, qrImageUrl, signToken } from "../lib/qiospay.mjs";
import { isJadibot, jadibotNetlify } from "../lib/jadibot.mjs";

const out = (status, body) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

const mkToken = (o) => { const p = Buffer.from(JSON.stringify(o)).toString("base64url"); return p + "." + signToken(p); };
function readToken(t) {
  if (typeof t !== "string" || t.length > 2048) return null;
  const match = /^([\w-]+)\.([\w-]{43})$/.exec(t);
  if (!match) return null;
  const [, p, s] = match;
  if (!crypto.timingSafeEqual(Buffer.from(s), Buffer.from(signToken(p)))) return null;
  try { return JSON.parse(Buffer.from(p, "base64url").toString()); } catch { return null; }
}

const CREATE_ERROR = {
  401: "Akun QiosPay belum dapat digunakan. Hubungi admin.",
  403: "Akun QiosPay belum dapat digunakan. Hubungi admin.",
  429: "Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.",
  503: "QRIS sedang tidak tersedia. Coba lagi nanti atau hubungi admin.",
};

export default async (req) => {
  if (req.method !== "POST") return out(405, { error: "Gunakan POST" });
  if (!configured()) return out(503, { error: "Pembayaran QRIS belum tersedia. Hubungi admin." });
  let b;
  try { b = await req.json(); } catch { return out(400, { error: "Body tidak valid" }); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return out(400, { error: "Body tidak valid" });

  if (b.action === "create") {
    if (typeof b.item !== "string" || !Object.hasOwn(PRICE, b.item)) return out(400, { error: "Paket tidak dikenal" });
    const base = PRICE[b.item];
    const wa = String(b.wa || "").replace(/[\s-]/g, "");
    if (!/^(0|62)8\d{8,12}$/.test(wa)) return out(400, { error: "Nomor WhatsApp tidak valid, contoh 0812xxxxxxx" });
    const waIntl = wa.replace(/^0/, "62");
    const ref = "RC" + Date.now() + crypto.randomInt(1000, 9999);
    let x;
    try { x = await createInvoice({ orderId: ref, amount: base, note: b.item, whatsapp: waIntl, metadata: { item: b.item, wa: waIntl } }); }
    catch { return out(502, { error: "QiosPay tidak bisa dihubungi" }); }
    if (!x.ok) return out(502, { error: CREATE_ERROR[x.status] ?? "QiosPay belum bisa membuat tagihan. Coba lagi nanti atau hubungi admin." });
    const { id, ref_id, status, amount, total_amount: total, expires_at, qris_content, qr_image_url } = x.data ?? {};
    const img = qrImageUrl(qr_image_url);
    const qr = typeof qris_content === "string" && /^000201\d/.test(qris_content) ? qris_content : undefined;
    const exp = Date.parse(expires_at);
    if (status !== "pending" || ref_id !== ref || typeof id !== "string" || !/^[\w-]{1,128}$/.test(id) || (!img && !qr) || !Number.isFinite(exp) || exp <= Date.now())
      return out(502, { error: "QiosPay tidak mengirim tagihan QRIS yang siap dibayar. Hubungi admin." });
    if (amount !== base || !Number.isSafeInteger(total) || total < base) return out(502, { error: "Nominal QRIS dari QiosPay tidak valid" });
    return out(200, { total, img, qr, exp, token: mkToken({ id, total }) });
  }

  if (b.action === "check") {
    const o = readToken(b.token);
    if (!o) return out(400, { error: "Token tidak valid" });
    let payment;
    try { payment = await getInvoice(o.id); }
    catch { return out(502, { error: "Status tidak bisa dicek" }); }
    if (!payment || (o.total !== undefined && payment.total_amount !== o.total)) return out(502, { error: "Status tidak bisa diverifikasi" });
    const paid = payment.status === "paid";
    let token;
    if (paid && isJadibot(payment.metadata?.item ?? payment.description)) {
      try { token = (await (await jadibotNetlify()).terbitkan(payment)) ?? undefined; } catch { console.error("jadibot: token gagal diterbitkan"); }
    }
    return out(200, { paid, expired: payment.status === "expired" || payment.status === "cancelled", ...(token ? { token } : {}) });
  }
  return out(400, { error: "Action tidak dikenal" });
};
