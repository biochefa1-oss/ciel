// GET /.netlify/functions/akun -> data akun yang sedang login (diverifikasi di server lewat cookie nf_jwt).
// Dipakai untuk cek sesi dari sisi server; balas 401 kalau belum login.
import { getUser } from "@netlify/identity";

export default async (req) => {
  if (req.method !== "GET") return Response.json({ error: "Gunakan GET" }, { status: 405 });
  const user = await getUser();
  if (!user) return Response.json({ error: "Belum login" }, { status: 401, headers: { "cache-control": "no-store" } });
  return Response.json(
    {
      id: user.id,
      email: user.email,
      name: user.name || user.userMetadata?.full_name || null,
      provider: user.provider || null,
      roles: user.roles || [],
    },
    { headers: { "cache-control": "no-store" } },
  );
};
