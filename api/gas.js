/**
 * Vercel Serverless Function — GAS Proxy (Multi-User + Auth)
 *
 * Mendukung 2 mode auth:
 *   1. Bearer token (dari login username/password) → paling aman
 *   2. X-GAS-URL header (legacy, untuk akses langsung dengan URL GAS)
 *
 * CATATAN KEAMANAN: fallback GAS_EXEC_URL sudah DIHAPUS.
 * Dulu, request tanpa token valid diam-diam diarahkan ke satu GAS default —
 * akibatnya user bisa melihat data akun orang lain (data leak antar akun).
 * Sekarang: tanpa kredensial yang benar = 401, titik.
 */
import { verifyToken, getUsers } from "./_token.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-GAS-URL, Authorization");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();

  // ── Tentukan target GAS URL ──────────────────────────────────────
  let targetUrl = "";

  const authHeader = req.headers["authorization"] || "";
  const headerGasUrl = (req.headers["x-gas-url"] || "").trim();

  if (authHeader.startsWith("Bearer ")) {
    // Mode 1: Token dari login username/password
    try {
      const { username } = verifyToken(authHeader.slice(7));
      const user = getUsers()[username];
      if (!user) {
        return res.status(401).json({ status: "error", message: "User tidak ditemukan. Silakan login ulang." });
      }
      targetUrl = user.gasUrl;
    } catch (err) {
      return res.status(401).json({ status: "error", message: err.message });
    }
  } else if (headerGasUrl) {
    // Mode 2: X-GAS-URL (legacy / akses langsung)
    if (!headerGasUrl.startsWith("https://script.google.com/macros/s/")) {
      return res.status(400).json({ status: "error", message: "X-GAS-URL tidak valid" });
    }
    targetUrl = headerGasUrl;
  } else {
    // Tidak ada fallback default — request tanpa kredensial selalu ditolak
    return res.status(401).json({
      status: "error",
      message: "Sesi tidak valid. Silakan login ulang.",
    });
  }

  // ── Teruskan ke GAS ──────────────────────────────────────────────
  try {
    const gasResponse = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; ZyncFinance/1.0)",
      },
      body: JSON.stringify(req.body),
      redirect: "follow",
    });

    const text = await gasResponse.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      console.error("GAS response bukan JSON:", text.slice(0, 500));
      return res.status(502).json({
        status: "error",
        message: "GAS mengembalikan respons tidak valid. Pastikan GAS sudah di-deploy sebagai Web App dengan akses Anyone.",
        raw: text.slice(0, 200),
      });
    }

    return res.status(200).json(json);
  } catch (err) {
    console.error("Proxy error:", err);
    return res.status(500).json({
      status: "error",
      message: err.message || "Gagal terhubung ke GAS",
    });
  }
}
