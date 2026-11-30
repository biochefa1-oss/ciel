import { sendWhatsApp } from "../lib/fonnte.mjs";

const json = (status, obj) => Response.json(obj, { status });
const clean = (s, n) => String(s || "").replace(/[\r\n]+/g, " ").slice(0, n);
const MAX = 4 * 1024 * 1024;
const FILE_EXT = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]);
const FAIL = "Bukti belum bisa dikirim otomatis.";

const waktu = () =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }).format(new Date()) + " WIB";

async function telegram(method, token, chatId, caption, file, field, filename) {
  const form = new FormData();
  form.append("chat_id", chatId);
  form.append("caption", caption);
  form.append(field, file, filename);
  // Tombol hanya dipasang bila webhook konfirmasi (telegram-callback) sudah disiapkan.
  if (process.env.TELEGRAM_WEBHOOK_SECRET?.trim()) {
    form.append("reply_markup", JSON.stringify({ inline_keyboard: [[
      { text: "✅ Terima", callback_data: "bukti:ok" }, { text: "❌ Tolak", callback_data: "bukti:no" },
    ]] }));
  }
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", body: form, signal: AbortSignal.timeout(8000), redirect: "error",
  });
  const data = await response.json().catch(() => null);
  if (!(response.ok && data?.ok === true)) console.error("bukti: Telegram menolak:", data?.description || response.status);
  return response.ok && data?.ok === true;
}

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Gunakan POST" });
  let f;
  try { f = await req.formData(); } catch { return json(400, { error: "Form tidak valid" }); }
  const file = f.get("file");
  const ext = FILE_EXT.get(file?.type);
  if (!ext || !file.size) return json(400, { error: "Pilih gambar JPG, PNG, atau WebP yang tidak kosong." });
  if (file.size >= MAX) return json(413, { error: "Gambar harus kurang dari 4 MB." });

  const item = clean(f.get("item"), 80), nominal = clean(f.get("nominal"), 30), wa = clean(f.get("wa"), 20) || "-";
  const filename = `bukti.${ext}`;
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();

  if (token && chatId) {
    const caption = `Bukti transfer masuk\nPaket: ${item}\nNominal: ${nominal}\nNo. WA pembeli: ${wa}\nWaktu: ${waktu()}`;
    try {
      // Cadangan: kirim sebagai dokumen bila Telegram menolak gambar sebagai foto.
      const ok = (await telegram("sendPhoto", token, chatId, caption, file, "photo", filename))
        || (await telegram("sendDocument", token, chatId, caption, file, "document", filename));
      if (ok) return json(200, { ok: true, queued: true });
    } catch {
      console.error("bukti: gagal menghubungi Telegram");
    }
    return json(502, { error: FAIL });
  }

  // Telegram belum dikonfigurasi: pakai jalur Fonnte lama.
  const msg = `Bukti transfer masuk\nPaket: ${item}\nNominal: ${nominal}\nNo. WA pembeli: ${wa}`;
  const result = await sendWhatsApp(msg, file, filename);
  if (result !== "accepted") return json(502, { error: FAIL });
  return json(200, { ok: true, queued: true });
};
