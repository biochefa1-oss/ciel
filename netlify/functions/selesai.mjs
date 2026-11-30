import { PERMANEN, ADMIN_WA_LINK } from "../lib/katalog.mjs";
import { configured, getInvoice, verifyReturn } from "../lib/qiospay.mjs";
import { isJadibot, jadibotNetlify } from "../lib/jadibot.mjs";

// Halaman kembali (Return URL QiosPay). Hanya menampilkan status; acc pesanan tetap lewat qiospay-callback.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const rp = (n) => "Rp" + n.toLocaleString("id-ID");

const VIEW = {
  paid: { icon: "✅", title: "Pembayaran lunas", note: "Terima kasih! Pembayaranmu sudah kami terima dan dikonfirmasi otomatis. Admin segera memproses pesananmu." },
  pending: { icon: "⏳", title: "Menunggu pembayaran", note: "Pembayaran belum terdeteksi. Jika kamu sudah membayar, tunggu beberapa saat lalu muat ulang halaman ini. Jangan bayar ulang." },
  expired: { icon: "⌛", title: "QRIS kedaluwarsa", note: "Waktu pembayaran habis. Kembali ke situs dan buat QRIS baru." },
  cancelled: { icon: "✖️", title: "Transaksi dibatalkan", note: "Transaksi ini dibatalkan. Kembali ke situs untuk membuat pesanan baru." },
  error: { icon: "⚠️", title: "Status belum bisa dipastikan", note: "Halaman ini tidak bisa memverifikasi pembayaran. Jika kamu sudah membayar, hubungi admin dan sertakan bukti transfer." },
};

function page(kind, inv, token) {
  const v = { ...VIEW[kind] };
  if (kind === "paid" && (inv?.metadata?.item ?? inv?.description) === PERMANEN) v.note = "Pembayaran diterima. Paket ini tanpa token: tekan tombol di bawah untuk menghubungi admin di WhatsApp (0831-7738-3862) dan minta diproses.";
  const home = (process.env.SITE_URL || process.env.URL || "").trim().replace(/\/+$/, "") || "/";
  const rows = inv ? [["Paket", inv.description], ["Total bayar", Number.isSafeInteger(inv.total_amount) ? rp(inv.total_amount) : ""], ["Order", inv.ref_id], ["Token jadibot", token]]
    .filter(([, val]) => val).map(([k, val]) => `<tr><td>${k}</td><td>${esc(val)}</td></tr>`).join("") : "";
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${v.title} | Raciel VIP</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0204;color:#f3d9dd;font:16px/1.6 system-ui,sans-serif;padding:16px}.c{max-width:420px;width:100%;background:#120308;border:1px solid #8b0a1f;border-radius:16px;padding:28px 24px;text-align:center}.i{font-size:48px}h1{font-size:22px;margin:8px 0;color:#ff4d63}p{color:#d9a3ab;margin:8px 0 18px}table{width:100%;border-collapse:collapse;margin:0 0 20px;text-align:left;font-size:14px}td{padding:8px 0;border-bottom:1px solid #3a0710}td:last-child{text-align:right;word-break:break-all}a{display:inline-block;background:#8b0a1f;color:#fff;text-decoration:none;padding:10px 20px;border-radius:10px}</style></head>
<body><main class="c"><div class="i">${v.icon}</div><h1>${v.title}</h1><p>${v.note}</p>${rows ? `<table>${rows}</table>` : ""}${kind === "paid" && v.note.includes("tanpa token") ? `<a href="${ADMIN_WA_LINK}">Chat admin</a> ` : ""}<a href="${esc(home)}">Kembali ke situs</a></main></body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

export default async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Gunakan GET", { status: 405, headers: { Allow: "GET, HEAD" } });
  if (!configured()) return page("error");
  const q = new URL(req.url).searchParams;
  if (!verifyReturn(q)) return page("error");
  const id = q.get("invoice_id") ?? "";
  if (!/^[\w-]{1,128}$/.test(id)) return page("error");

  // Jangan percaya parameter di URL: tampilkan status dan nominal dari API QiosPay.
  let inv;
  try { inv = await getInvoice(id); } catch { return page("error"); }
  if (!inv || inv.ref_id !== q.get("order_id")) return page("error");
  let token;
  if (inv.status === "paid" && isJadibot(inv.metadata?.item ?? inv.description)) {
    try { token = (await (await jadibotNetlify()).terbitkan(inv)) ?? undefined; } catch { /* halaman tetap tampil tanpa token */ }
  }
  return page(inv.status, inv, token);
};
