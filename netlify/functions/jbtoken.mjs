import { timingSafeEqual } from "node:crypto";
import { NILAI, jadibotNetlify } from "../lib/jadibot.mjs";

// Khusus admin: terbitkan token Jadibot manual (misalnya bayar lewat bukti transfer, atau token gagal dibuat otomatis).
// POST dengan header Authorization: Bearer <JADIBOT_ADMIN_KEY>, body {"item":"Jadibot 1 hari"}, "Jadibot 7 hari", atau "Jadibot 30 hari" (nilai token per paket ada di NILAI, jadibot.mjs).
const json = (status, body) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Gunakan POST" });
  const key = process.env.JADIBOT_ADMIN_KEY?.trim();
  if (!key || key.length < 24) return json(503, { error: "JADIBOT_ADMIN_KEY belum diisi (minimal 24 karakter)" });
  const kirim = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  const a = Buffer.from(kirim), b = Buffer.from(key);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return json(401, { error: "Tidak diizinkan" });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "Body harus JSON" }); }
  if (typeof body?.item !== "string" || !Object.hasOwn(NILAI, body.item))
    return json(400, { error: "item harus salah satu dari: " + Object.keys(NILAI).join(", ") });
  try {
    const token = await (await jadibotNetlify()).terbitkanAdmin(body.item);
    return token ? json(200, { token, item: body.item }) : json(500, { error: "Token gagal dibuat" });
  } catch { return json(503, { error: "Penyimpanan token belum siap" }); }
};
