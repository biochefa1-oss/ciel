// Pemeriksaan sebelum deploy: node netlify/cek.mjs  (tanpa dependency, tidak butuh npm install)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
const files = fs.readdirSync(path.join(root, "netlify/functions")).filter((file) => /\.[cm]?js$/.test(file));
const fns = files.map((file) => file.replace(/\.[^.]+$/, ""));
const bad = [];
const required = ["akun", "bukti", "jbtoken", "pair", "pay", "qiospay-callback", "rch", "selesai", "telegram-callback"];
for (const f of new Set([...required, ...[...html.matchAll(/\/\.netlify\/functions\/([\w-]+)/g)].map((m) => m[1])])) if (!fns.includes(f)) bad.push(`file fungsi ${f} tidak ada`);
for (const v of new Set([...html.matchAll(/v\/[\w-]+\.mp4/g)].map((m) => m[0]))) if (!fs.existsSync(path.join(root, "public", v))) bad.push(`video public/${v} dipanggil HTML tapi file-nya tidak ada`);
if (/samurai\.png/.test(html) && !fs.existsSync(path.join(root, "public/samurai.png"))) bad.push("public/samurai.png dipanggil HTML tapi file-nya tidak ada");
for (const f of ["bg.jpg", "bgm.mp3"]) if (html.includes(`/${f}`) && !fs.existsSync(path.join(root, "public", f))) bad.push(`public/${f} dipanggil HTML tapi file-nya tidak ada`);
if (!/<script type="module" src="\/auth\.js"><\/script>/.test(html)) bad.push("index.html belum memuat /auth.js (modul login)");
if (!fs.existsSync(path.join(root, "src/auth.js"))) bad.push("src/auth.js (sumber modul login) tidak ada");
for (const id of ["prn", "prt", "prg", "prs", "rcb", "pq", "pgo", "acc", "am", "af", "ae", "ap", "an", "apv", "asb", "agg", "agn", "ams", "alo", "amx", "amt", "amd", "aun", "aue", "aup", "auv", "atst", "isi", "bisi", "isb", "ilg", "ilg2", "stg"]) if (!html.includes(`id="${id}"`)) bad.push(`elemen #${id} untuk login tidak ada di index.html`);
const toml = fs.readFileSync(path.join(root, "netlify.toml"), "utf8");
if (!/publish\s*=\s*"public"/.test(toml) || !/directory\s*=\s*"netlify\/functions"/.test(toml)) bad.push("netlify.toml harus berisi publish = \"public\" dan directory = \"netlify/functions\"");
for (const [dir, list] of [["netlify/functions", files], ["netlify/lib", fs.readdirSync(path.join(root, "netlify/lib")).filter((file) => /\.[cm]?js$/.test(file))]]) {
  for (const file of list) {
    const result = spawnSync(process.execPath, ["--check", path.join(root, dir, file)]);
    if (result.status !== 0) bad.push(`Sintaks ${dir}/${file} tidak valid`);
  }
}
console.log(bad.length ? "BELUM SIAP:\n- " + bad.join("\n- ") : "Siap deploy");
process.exit(bad.length ? 1 : 0);
