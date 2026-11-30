import { createHmac } from "node:crypto";
import { getUser } from "@netlify/identity";
import { jadibotNetlify } from "../lib/jadibot.mjs";

const json = (status, body) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const base = () => (process.env.PAIR_API_BASE || "").trim().replace(/\/+$/, "");

// Mesin pairing (sesi WhatsApp) tidak bisa hidup di Netlify Functions, jadi diteruskan ke server bot lewat PAIR_API_BASE.
// shortcut: tanpa pembatas laju dan tanpa cek paket aktif di sisi sini, keduanya diserahkan ke server bot; tambahkan bila ada penyalahgunaan.
// Lewat HTTPS dipakai Bearer. Lewat HTTP biasa dipakai tanda tangan HMAC (kunci tidak ikut terkirim).
async function bot(path, init) {
  const url = base() + path, headers = { ...init.headers };
  if (/^https:\/\//.test(url)) headers.authorization = `Bearer ${process.env.PAIR_APIKEY}`;
  else {
    const ts = String(Date.now());
    headers["x-pair-ts"] = ts;
    headers["x-pair-sig"] = createHmac("sha256", process.env.PAIR_APIKEY).update(`${ts}\n${init.method}\n${path}\n${init.body ?? ""}`).digest("hex");
  }
  const response = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(8000), redirect: "error", cache: "no-store" });
  return { ok: response.ok, data: await response.json().catch(() => null) };
}

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Gunakan POST" });
  const user = await getUser();
  if (!user) return json(401, { error: "Masuk dulu untuk pairing bot.", login: true });
  if (!/^https?:\/\//.test(base()) || !process.env.PAIR_APIKEY) return json(503, { error: "Pairing bot belum dikonfigurasi. Hubungi admin." });

  let b;
  try { b = await req.json(); } catch { return json(400, { error: "Body harus JSON" }); }

  if (b?.action === "start") {
    const number = String(b.number || "").replace(/[\s()+-]/g, "").replace(/^0/, "62");
    if (!/^628\d{8,12}$/.test(number)) return json(400, { error: "Nomor WhatsApp tidak valid, contoh 08123456789" });
    if (b.mode !== "code" && b.mode !== "qr") return json(400, { error: "Pilih Kode pairing atau Scan QR" });
    // Wajib bayar: 1 hari akses pairing = 5 token dari saldo akun (kode token dari paket Jadibot ditebus di sini).
    try {
      const t = await (await jadibotNetlify()).izinkan(user.id, b.token);
      if (!t.ok) return json(t.status, { error: t.error });
    } catch { return json(503, { error: "Sistem token belum siap. Coba lagi nanti atau hubungi admin." }); }
    let x;
    try {
      x = await bot("/pair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ number, mode: b.mode, owner: user.id }) });
    } catch { return json(502, { error: "Layanan pairing tidak dapat dihubungi." }); }
    const d = x.data ?? {};
    const code = String(d.code ?? "").replace(/-/g, "").toUpperCase();
    const qr = typeof d.qr === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]{100,150000}$/.test(d.qr) ? d.qr : undefined;
    const ok = x.ok && typeof d.id === "string" && /^[\w-]{1,64}$/.test(d.id) && (b.mode === "code" ? /^[A-Z0-9]{8}$/.test(code) : qr);
    if (!ok) return json(502, { error: "Layanan pairing tidak mengirim kode yang valid. Coba lagi nanti." });
    const ttl = Number.isFinite(d.expires_in) ? Math.min(300, Math.max(20, d.expires_in)) : 120;
    return json(200, { id: d.id, exp: Date.now() + ttl * 1000, ...(b.mode === "code" ? { code } : { qr }) });
  }

  if (b?.action === "status") {
    if (typeof b.id !== "string" || !/^[\w-]{1,64}$/.test(b.id)) return json(400, { error: "ID pairing tidak valid" });
    let x;
    try { x = await bot(`/pair/${b.id}?owner=${encodeURIComponent(user.id)}`, { method: "GET", headers: {} }); }
    catch { return json(502, { error: "Status pairing tidak bisa dicek" }); }
    const status = x.data?.status;
    if (!x.ok || !["waiting", "connected", "expired"].includes(status)) return json(502, { error: "Status pairing tidak bisa diverifikasi" });
    const qr = status === "waiting" && typeof x.data?.qr === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]{100,150000}$/.test(x.data.qr) ? x.data.qr : undefined;
    return json(200, { connected: status === "connected", expired: status === "expired", ...(qr ? { qr } : {}) });
  }
  return json(400, { error: "Action tidak dikenal" });
};
