import { createHmac, timingSafeEqual } from "node:crypto";

const ORIGIN = "https://my.qiospay.com";
const STATUS = ["pending", "paid", "expired", "cancelled"];
const apiKey = () => process.env.QIOSPAY_API_KEY?.trim();
const privateKey = () => process.env.QIOSPAY_PRIVATE_KEY?.trim();

export const configured = () => Boolean(apiKey() && privateKey());

// Alamat situs diambil dari SITE_URL (isi manual di Netlify), atau URL bawaan Netlify.
function callbackUrl() {
  const base = (process.env.SITE_URL || process.env.URL || "").trim().replace(/\/+$/, "");
  return /^https:\/\//.test(base) ? `${base}/.netlify/functions/qiospay-callback` : undefined;
}

async function qp(path, body) {
  const response = await fetch(`${ORIGIN}/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: { "x-api-key": apiKey(), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000), redirect: "error", cache: "no-store",
  });
  const json = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data: json?.data ?? null, code: json?.error?.code };
}

// whatsapp: format 628...; metadata dikembalikan apa adanya di callback.
export function createInvoice({ orderId, amount, note, whatsapp, metadata }) {
  const callback_url = callbackUrl();
  return qp("/invoices", {
    order_id: orderId, amount, keterangan: note, expired_minutes: 30, metadata,
    ...(whatsapp ? { whatsapp_buyer: whatsapp } : {}),
    ...(callback_url ? { callback_url } : {}),
  });
}

// id = UUID QiosPay atau order_id kita. Hanya mengembalikan data bila bentuknya valid.
export async function getInvoice(id) {
  const { ok, data } = await qp(`/invoices/${encodeURIComponent(id)}`);
  if (!ok || !data || (data.id !== id && data.ref_id !== id) || !STATUS.includes(data.status)) return null;
  return data;
}

export function qrImageUrl(value) {
  if (typeof value !== "string" || !value) return undefined;
  try {
    const url = new URL(value, ORIGIN);
    if (url.origin !== ORIGIN || url.username || url.password) return undefined;
    if (!url.searchParams.has("size")) url.searchParams.set("size", "480");
    return url.href;
  } catch { return undefined; }
}

// Header X-QiosPay-Signature: t=<timestamp>,v1=<hex>; v1 = HMAC-SHA256(PrivateKey, t + "." + raw_body).
export function verifyCallback(header, raw) {
  const key = privateKey();
  if (!key || typeof header !== "string") return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split(/=(.*)/s).slice(0, 2)));
  const { t, v1 } = parts;
  if (!/^\d{9,12}$/.test(t ?? "") || !/^[\da-f]{64}$/i.test(v1 ?? "")) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 600) return false; // anti replay: 10 menit
  const expected = createHmac("sha256", key).update(`${t}.`).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(v1, "hex"));
}

export const signToken = (payload) => createHmac("sha256", privateKey()).update(`pay-token.${payload}`).digest("base64url");

// Parameter halaman kembali: signature = HMAC-SHA256(PrivateKey, order_id|status|total|invoice_id), hex huruf kecil.
export function verifyReturn(q) {
  const key = privateKey();
  const sig = q.get("signature") ?? "";
  if (!key || !/^[\da-f]{64}$/i.test(sig)) return false;
  const text = ["order_id", "status", "total", "invoice_id"].map((k) => q.get(k) ?? "").join("|");
  return timingSafeEqual(createHmac("sha256", key).update(text).digest(), Buffer.from(sig, "hex"));
}
