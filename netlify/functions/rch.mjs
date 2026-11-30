import { getUser } from "@netlify/identity";

const API_BASE = process.env.IZZXD_API_BASE || "https://api.izzxd.my.id";
const json = (status, body) => Response.json(body, { status });

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Gunakan POST" });
  if (!(await getUser())) return json(401, { error: "Masuk dulu untuk memakai React CH.", login: true });

  const apikey = process.env.IZZXD_APIKEY;
  if (!apikey) return json(503, { error: "React CH belum dikonfigurasi. Hubungi admin." });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "Body harus JSON" }); }
  const url = String(body?.url || "").trim();
  const reaction = String(body?.reaction || "").trim();
  if (!/^https:\/\/(?:www\.)?whatsapp\.com\/channel\/[\w-]+\/\d+\/?(?:\?[^\s#]*)?$/.test(url)) {
    return json(400, { error: "Link post saluran tidak valid" });
  }
  if (!reaction || reaction.length > 16 || !/\p{Emoji}/u.test(reaction)) {
    return json(400, { error: "Isi satu emoji" });
  }

  try {
    const target = new URL("/api/whatsapp/reactch-v2", API_BASE);
    target.search = new URLSearchParams({ url, reaction, apikey }).toString();
    const response = await fetch(target, { signal: AbortSignal.timeout(8000), redirect: "error" });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result || result.success === false || result.status === false || result.error) {
      return json(502, { error: "Layanan React CH menolak permintaan atau tidak tersedia." });
    }
    return json(200, { ok: true });
  } catch {
    return json(502, { error: "Layanan React CH tidak dapat dihubungi." });
  }
};
