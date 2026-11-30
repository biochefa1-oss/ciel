import { createHash, timingSafeEqual } from "node:crypto";

const json = (status, body) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const digest = (value) => createHash("sha256").update(value).digest();
const MARK = "\n\nStatus: ";
const BUTTONS = [[{ text: "✅ Terima", callback_data: "bukti:ok" }, { text: "❌ Tolak", callback_data: "bukti:no" }]];

const waktu = () =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }).format(new Date()) + " WIB";

// Baris pertama yang cocok; isian pembeli sudah dibersihkan dari baris baru oleh bukti.mjs.
const field = (caption, label) =>
  caption.split("\n").find((line) => line.startsWith(`${label}: `))?.slice(label.length + 2) ?? "";

function waLink(caption, accepted) {
  const number = field(caption, "No. WA pembeli").replace(/[\s()+.-]/g, "").replace(/^0/, "62");
  if (!/^\d{9,15}$/.test(number)) return undefined;
  const detail = `paket ${field(caption, "Paket")} sebesar ${field(caption, "Nominal")}`;
  const text = accepted
    ? `Halo, pembayaran untuk ${detail} sudah kami terima. Pesanan Anda segera diproses. Terima kasih.`
    : `Halo, bukti transfer untuk ${detail} sudah kami terima, tetapi pembayarannya belum bisa dikonfirmasi. Mohon cek kembali status transaksinya, ya.`;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

async function api(token, method, body) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(4000), redirect: "error",
    });
    const data = await response.json().catch(() => null);
    if (data?.ok === true) return true;
    console.error(`telegram-callback: ${method} ditolak:`, data?.description || response.status);
  } catch {
    console.error(`telegram-callback: ${method} gagal`);
  }
  return false;
}

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Gunakan POST" });
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!token || !chatId || !secret) return json(503, { error: "Telegram belum dikonfigurasi" });
  const given = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!timingSafeEqual(digest(given), digest(secret))) return json(401, { error: "Tidak diizinkan" });

  let update;
  try { update = await req.json(); } catch { return json(400, { error: "Body tidak valid" }); }
  const query = update?.callback_query;
  if (!query?.id) return json(200, { ok: true });

  const answer = (text) => api(token, "answerCallbackQuery", { callback_query_id: query.id, text });
  const message = query.message;
  if (String(message?.chat?.id) !== chatId) {
    await answer("Tidak diizinkan.");
    return json(200, { ok: true });
  }
  const action = /^bukti:(ok|no|undo)$/.exec(query.data ?? "")?.[1];
  if (!action || typeof message.caption !== "string") {
    await answer("Pesan tidak bisa diproses.");
    return json(200, { ok: true });
  }

  const caption = message.caption.split(MARK)[0];
  let next = caption;
  let keyboard = BUTTONS;
  if (action !== "undo") {
    const accepted = action === "ok";
    next = `${caption}${MARK}${accepted ? "✅ DITERIMA" : "❌ DITOLAK"} (${waktu()})`;
    const url = waLink(caption, accepted);
    keyboard = [
      ...(url ? [[{ text: "💬 Chat pembeli", url }]] : []),
      [{ text: "↩️ Batalkan keputusan", callback_data: "bukti:undo" }],
    ];
  }
  const ok = await api(token, "editMessageCaption", {
    chat_id: message.chat.id, message_id: message.message_id, caption: next, reply_markup: { inline_keyboard: keyboard },
  });
  await answer(ok ? "Status diperbarui." : "Gagal memperbarui. Coba lagi.");
  return json(200, { ok: true });
};
