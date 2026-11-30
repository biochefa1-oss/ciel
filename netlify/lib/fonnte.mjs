function settings(to) {
  const token = process.env.FONNTE_TOKEN?.trim();
  const target = (to ?? process.env.ADMIN_WA)?.replace(/[\s()+-]/g, "").replace(/^0/, "62");
  if (!token || !/^628\d{8,12}$/.test(target ?? "")) return null;
  return { token, target };
}

async function request(endpoint, token, body) {
  const response = await fetch(`https://api.fonnte.com/${endpoint}`, {
    method: "POST", headers: { Authorization: token }, body,
    signal: AbortSignal.timeout(5000), redirect: "error",
  });
  const data = await response.json().catch(() => null);
  return response.ok && data?.status === true ? data : null;
}

// "to" opsional: nomor tujuan lain (mis. pembeli). Kosong = nomor admin (ADMIN_WA).
export async function sendWhatsApp(message, file, filename, to) {
  const config = settings(to);
  if (!config) return "unavailable";

  try {
    if (file) {
      const profile = await request("device", config.token);
      if (profile?.device_status !== "connect") return "unavailable";
      const plan = String(profile.package ?? "").trim().toLowerCase();
      if (!["super", "advanced", "ultra"].includes(plan)) return "attachments-unavailable";
    }

    const form = new FormData();
    form.append("target", config.target);
    form.append("countryCode", "0");
    form.append("message", message);
    if (file) form.append("file", file, filename);
    return await request("send", config.token, form) ? "accepted" : "unavailable";
  } catch {
    return "unavailable";
  }
}
