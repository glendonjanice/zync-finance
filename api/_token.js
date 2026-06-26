/**
 * Shared HMAC token utilities untuk api/auth.js dan api/gas.js
 * File ini bukan Vercel route (diawali underscore)
 */
import crypto from "crypto";

const SECRET = process.env.SESSION_SECRET || "";

/** Pastikan SESSION_SECRET di-set — tanpa ini token bisa dipalsukan
 *  oleh siapa pun yang membaca source code (secret default = publik). */
function requireSecret() {
  if (!SECRET || SECRET.length < 16) {
    throw new Error(
      "Server belum dikonfigurasi: SESSION_SECRET wajib di-set di Vercel (min. 16 karakter acak)."
    );
  }
  return SECRET;
}

/** Buat token signed dari payload object */
export function signToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", requireSecret()).update(data).digest("base64url");
  return `${data}.${sig}`;
}

/** Verifikasi token, kembalikan payload. Throw jika invalid/expired. */
export function verifyToken(token) {
  const parts = (token || "").split(".");
  if (parts.length !== 2) throw new Error("Token tidak valid");
  const [data, sig] = parts;

  const expected = crypto.createHmac("sha256", requireSecret()).update(data).digest("base64url");
  // Timing-safe comparison — panjang selalu sama (HMAC-SHA256 base64url = 43 char)
  // Jika panjang beda (token rusak), tolak tanpa timingSafeEqual
  if (sig.length !== expected.length) throw new Error("Token tidak valid");
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    throw new Error("Token tidak valid");
  }

  const payload = JSON.parse(Buffer.from(data, "base64url").toString());
  if (payload.exp && payload.exp < Date.now()) {
    throw new Error("Sesi habis, silakan login ulang");
  }
  return payload;
}

/** Parse ZYNC_USERS env var → object { username: { password, gasUrl } }
 *  Jika JSON rusak, log error supaya kelihatan di Vercel logs —
 *  jangan diam-diam return {} (itu membuat SEMUA login gagal tanpa jejak). */
export function getUsers() {
  const raw = process.env.ZYNC_USERS || "{}";
  try {
    const users = JSON.parse(raw);
    if (typeof users !== "object" || users === null || Array.isArray(users)) {
      console.error("ZYNC_USERS harus berupa object JSON { username: {...} }");
      return {};
    }
    return users;
  } catch (err) {
    console.error("ZYNC_USERS bukan JSON valid:", err.message);
    return {};
  }
}

/** Bandingkan dua string secara timing-safe (untuk password).
 *  Hash dulu keduanya agar panjang selalu sama → tidak bocor info panjang. */
export function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
