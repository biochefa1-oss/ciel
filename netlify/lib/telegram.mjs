// Pesan teks biasa ke Telegram admin. Mengembalikan true bila Telegram menerimanya.
export async function kirimTelegram(text, buttons) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chat_id = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat_id) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id, text, disable_web_page_preview: true, ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) }),
      signal: AbortSignal.timeout(8000), redirect: "error",
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data?.ok === true) return true;
    console.error("telegram: ditolak:", data?.description || response.status);
  } catch { console.error("telegram: gagal menghubungi Telegram"); }
  return false;
}
