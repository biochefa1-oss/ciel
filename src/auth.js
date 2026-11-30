// Login RACIEL VIP: email + password dan Google lewat Netlify Identity.
// Dibundel oleh esbuild ke public/auth.js saat build (lihat package.json).
import {
  login,
  signup,
  logout,
  oauthLogin,
  handleAuthCallback,
  getUser,
  getSettings,
  onAuthChange,
  requestPasswordRecovery,
  updateUser,
  acceptInvite,
  AuthError,
  MissingIdentityError,
} from "@netlify/identity";

const $ = (id) => document.getElementById(id);
const dlg = $("am");
const form = $("af");
const acc = $("acc");
const msg = $("ams");
const submit = $("asb");
const google = $("agg");

let user = null;
let mode = "login";
let inviteToken = "";
let busy = false;
let googleOn = null; // null = belum dicek, true/false = hasil getSettings
let lastFocus = null;

const TITLE = {
  login: ["Masuk", "Masuk ke akun RACIEL VIP kamu."],
  signup: ["Daftar", "Buat akun baru dengan email dan password."],
  forgot: ["Lupa password", "Masukkan email akunmu. Kami kirim link untuk membuat password baru."],
  reset: ["Password baru", "Buat password baru untuk akunmu."],
  invite: ["Terima undangan", "Buat password untuk mengaktifkan akunmu."],
  account: ["Akun kamu", ""],
};
const BTN = { login: "Masuk", signup: "Daftar", forgot: "Kirim link reset", reset: "Simpan password", invite: "Aktifkan akun" };

const nameOf = (u) => (u && (u.name || u.userMetadata?.full_name || (u.email || "").split("@")[0])) || "";
const say = (t, ok) => {
  msg.textContent = t || "";
  msg.dataset.ok = ok ? "1" : "";
};

function errText(e, where) {
  if (e instanceof MissingIdentityError) return "Sistem login belum aktif di situs ini. Hubungi admin.";
  if (!(e instanceof AuthError)) return "Tidak terhubung ke server login. Periksa koneksi lalu coba lagi.";
  const m = String(e.message || "").toLowerCase();
  const s = e.status;
  if (m.includes("not confirmed")) return "Email belum dikonfirmasi. Buka link konfirmasi di inbox (cek juga folder spam).";
  if (m.includes("already") && m.includes("registered")) return "Email ini sudah terdaftar. Silakan masuk atau pakai Lupa password.";
  if (s === 429 || m.includes("rate limit")) return "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.";
  if (s === 403 || m.includes("signups not allowed")) return "Pendaftaran akun sedang ditutup. Hubungi admin.";
  if (where === "login" && (s === 400 || s === 401 || m.includes("invalid") || m.includes("no user"))) return "Email atau password salah.";
  if (where === "forgot" && s === 404) return "Email tidak terdaftar.";
  if (s === 422 && m.includes("password")) return "Password terlalu lemah. Pakai minimal 8 karakter.";
  if (s === 422) return "Data belum valid. Periksa email dan password.";
  if (m.includes("expired") || m.includes("invalid")) return "Link sudah kedaluwarsa atau tidak valid. Minta link baru.";
  return e.message || "Terjadi kesalahan. Coba lagi.";
}

function render() {
  dlg.dataset.mode = mode;
  const [t, sub] = TITLE[mode];
  $("amt").textContent = t;
  $("amd").textContent = mode === "account" ? "" : sub;
  submit.textContent = BTN[mode] || "";
  const pw = $("ap");
  pw.autocomplete = mode === "login" ? "current-password" : "new-password";
  pw.placeholder = mode === "login" ? "Password" : "Password (min. 8 karakter)";
  $("ae").required = mode === "login" || mode === "signup" || mode === "forgot";
  pw.required = mode !== "forgot" && mode !== "account";
  $("an").required = false;
  google.disabled = googleOn === false;
  $("agn").hidden = googleOn !== false;
  if (mode === "account" && user) {
    $("aun").textContent = nameOf(user);
    $("aue").textContent = user.email || "";
    $("aup").textContent = user.provider === "google" ? "Masuk dengan Google" : "Masuk dengan email";
    const av = $("auv");
    av.textContent = nameOf(user).charAt(0).toUpperCase() || "?";
    if (user.pictureUrl) {
      const img = new Image();
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.onload = () => { av.textContent = ""; av.appendChild(img); };
      img.src = user.pictureUrl;
    }
  }
}

function setUser(u) {
  user = u || null;
  window.RVAuth.user = user;
  acc.textContent = user ? nameOf(user).slice(0, 14) || "Akun" : "Masuk";
  acc.setAttribute("aria-label", user ? "Akun: " + (user.email || nameOf(user)) : "Masuk atau daftar");
  acc.dataset.on = user ? "1" : "";
  document.dispatchEvent(new CustomEvent("rv-auth", { detail: user }));
  if (!dlg.hidden && mode === "account") {
    if (!user) mode = "login";
    render();
  }
}

function open(next, note) {
  if (!dlg.hidden && (mode === "reset" || mode === "invite") && next !== mode) return;
  mode = next || (user ? "account" : "login");
  if (!dlg.hidden) { say(note || ""); render(); return; }
  lastFocus = document.activeElement;
  form.reset();
  $("ap").type = "password";
  $("apv").textContent = "Lihat";
  $("apv").setAttribute("aria-pressed", "false");
  say(note || "");
  render();
  dlg.hidden = false;
  document.documentElement.classList.add("amo");
  setTimeout(() => {
    const f = mode === "account" ? $("alo") : mode === "reset" || mode === "invite" ? $("ap") : $("ae");
    try { f.focus(); } catch {}
  }, 30);
  checkGoogle();
}

function close() {
  if (busy) return;
  if (mode === "reset" || mode === "invite") return; // wajib selesai dulu
  dlg.hidden = true;
  document.documentElement.classList.remove("amo");
  try { lastFocus && lastFocus.focus(); } catch {}
}

async function checkGoogle() {
  if (googleOn !== null) return;
  try {
    const s = await getSettings();
    googleOn = !!(s && s.providers && s.providers.google);
  } catch {
    googleOn = null; // biarkan tombol aktif; error ditampilkan saat diklik
  }
  if (!dlg.hidden) render();
}

async function run(fn) {
  if (busy) return;
  busy = true;
  submit.disabled = google.disabled = true;
  dlg.setAttribute("aria-busy", "true");
  try { await fn(); } finally {
    busy = false;
    submit.disabled = false;
    google.disabled = googleOn === false;
    dlg.removeAttribute("aria-busy");
  }
}

form.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const email = $("ae").value.trim();
  const password = $("ap").value;
  const name = $("an").value.trim();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const needEmail = mode === "login" || mode === "signup" || mode === "forgot";
  if (needEmail && !emailOk) return say("Masukkan email yang valid, contoh nama@gmail.com.");
  if (mode === "login" && !password) return say("Masukkan password.");
  if ((mode === "signup" || mode === "reset" || mode === "invite") && password.length < 8) return say("Password minimal 8 karakter.");

  run(async () => {
    try {
      if (mode === "login") {
        say("Memproses...", true);
        const u = await login(email, password);
        setUser(u);
        say("");
        dlg.hidden = true;
        document.documentElement.classList.remove("amo");
        toast("Selamat datang, " + nameOf(u) + " 👋");
      } else if (mode === "signup") {
        say("Membuat akun...", true);
        const u = await signup(email, password, name ? { full_name: name } : undefined);
        if (u && u.confirmedAt) {
          // Autoconfirm aktif: pastikan sesi + cookie benar-benar terbentuk.
          setUser(await login(email, password).catch(() => u));
          dlg.hidden = true;
          document.documentElement.classList.remove("amo");
          toast("Akun dibuat. Selamat datang, " + nameOf(u) + " 👋");
        } else {
          mode = "login";
          render();
          $("ae").value = email;
          say("Akun dibuat. Cek email " + email + " dan klik link konfirmasi, lalu masuk di sini. Kalau email belum masuk, cek folder spam.", true);
        }
      } else if (mode === "forgot") {
        say("Mengirim...", true);
        await requestPasswordRecovery(email);
        say("Kalau email itu terdaftar, link reset password sudah dikirim. Cek inbox dan folder spam.", true);
      } else if (mode === "reset") {
        say("Menyimpan...", true);
        const u = await updateUser({ password });
        setUser(u || (await getUser()));
        mode = "account";
        render();
        say("Password baru tersimpan ✅", true);
      } else if (mode === "invite") {
        say("Mengaktifkan...", true);
        const u = await acceptInvite(inviteToken, password);
        inviteToken = "";
        setUser(u);
        mode = "account";
        render();
        say("Akun aktif ✅", true);
      }
    } catch (e) {
      say(errText(e, mode));
    }
  });
});

google.addEventListener("click", () => {
  if (googleOn === false) return say("Login Google belum diaktifkan admin. Pakai email dan password dulu.");
  run(async () => {
    try {
      say("Mengalihkan ke Google...", true);
      oauthLogin("google"); // pindah halaman
    } catch (e) {
      if (e instanceof AuthError && /redirecting/i.test(e.message)) return;
      say(errText(e, "login"));
    }
  });
});

$("alo").addEventListener("click", () =>
  run(async () => {
    try { await logout(); } catch {}
    setUser(null);
    dlg.hidden = true;
    document.documentElement.classList.remove("amo");
    toast("Kamu sudah keluar.");
  })
);

dlg.addEventListener("click", (e) => {
  const sw = e.target.closest("[data-go]");
  if (sw) { e.preventDefault(); open(sw.dataset.go); return; }
  if (e.target === dlg || e.target.closest("#amx")) close();
});
dlg.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.stopPropagation(); close(); return; }
  if (e.key !== "Tab") return;
  const f = [...dlg.querySelectorAll("button,input,a[href]")].filter((n) => !n.disabled && n.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
acc.addEventListener("click", () => open());

$("apv").addEventListener("click", (e) => {
  const pw = $("ap");
  const show = pw.type === "password";
  pw.type = show ? "text" : "password";
  e.currentTarget.textContent = show ? "Sembunyi" : "Lihat";
  e.currentTarget.setAttribute("aria-pressed", String(show));
});

let tt = 0;
function toast(t) {
  const el = $("atst");
  el.textContent = t;
  el.hidden = false;
  clearTimeout(tt);
  tt = setTimeout(() => { el.hidden = true; }, 3800);
}

// API kecil untuk skrip lain di halaman (React CH).
window.RVAuth = { user: null, open, ready: null };

onAuthChange((event, u) => {
  if (event === "logout") setUser(null);
  else if (u) setUser(u);
});

async function boot() {
  const hash = location.hash.slice(1);
  const p = new URLSearchParams(hash);
  // Google menolak / dibatalkan: GoTrue mengembalikan #error=...
  if (p.get("error")) {
    history.replaceState(null, "", location.pathname + location.search);
    const d = p.get("error_description") || "";
    open("login", /disabled|unsupported/i.test(d) ? "Login Google belum diaktifkan admin. Pakai email dan password dulu." : "Login Google dibatalkan atau gagal. Coba lagi.");
  } else if (/(^|&)(access_token|confirmation_token|recovery_token|invite_token|email_change_token)=/.test(hash)) {
    try {
      const r = await handleAuthCallback();
      if (r) {
        if (r.type === "recovery") { setUser(r.user); open("reset"); return; }
        if (r.type === "invite") { inviteToken = r.token || ""; open("invite"); return; }
        if (r.user) setUser(r.user);
        toast(r.type === "confirmation" ? "Email terkonfirmasi. Kamu sudah masuk ✅" :
          r.type === "email_change" ? "Email akun diperbarui ✅" : "Masuk dengan Google ✅ Halo, " + nameOf(r.user));
        return;
      }
    } catch (e) {
      history.replaceState(null, "", location.pathname + location.search);
      open("login", errText(e, "callback"));
      return;
    }
  }
  setUser(await getUser());
}

window.RVAuth.ready = boot();
