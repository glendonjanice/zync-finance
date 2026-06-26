// ─────────────────────────────────────────────────────────────────────────────
// Zync Smart Quick Input Parser
// Fully offline, deterministic — zero external API calls
// ─────────────────────────────────────────────────────────────────────────────

export interface ParsedInput {
  amount: number;
  description: string;
  type: "income" | "expense";
  categoryName: string; // matched against category names in the app
}

// ─── Amount Parsing ───────────────────────────────────────────────────────────
// Handles: '25', '25k', '25rb', '25ribu', '1jt', '1.5jt', '500rb', '25000'
function parseAmount(raw: string): { amount: number; rest: string } {
  const patterns: Array<{ re: RegExp; mul: number }> = [
    { re: /(\d+(?:[.,]\d+)?)\s*(?:juta|jt)\b/i,   mul: 1_000_000 },
    { re: /(\d+(?:[.,]\d+)?)\s*(?:ribu|rb|k)\b/i,  mul: 1_000 },
    { re: /\b(\d{4,})\b/,                           mul: 1 },       // 4+ digit → as-is
    { re: /\b(\d{1,3})\b/,                          mul: 1_000 },   // 1-3 digit → × 1000
  ];

  for (const { re, mul } of patterns) {
    const m = raw.match(re);
    if (m && m.index !== undefined) {
      const num = parseFloat(m[1].replace(",", "."));
      if (!isNaN(num) && num > 0) {
        const rest = (raw.slice(0, m.index) + raw.slice(m.index + m[0].length))
          .replace(/\s+/g, " ")
          .trim();
        return { amount: Math.round(num * mul), rest };
      }
    }
  }

  return { amount: 0, rest: raw };
}

// ─── Category Keyword Map ─────────────────────────────────────────────────────
// Names match the default categories seeded by Code.gs
export const CATEGORY_MAP: Array<{
  name: string;
  type: "expense" | "income";
  keywords: string[];
}> = [
  {
    name: "Makan & Minum",
    type: "expense",
    keywords: [
      "makan", "minum", "nasi", "mie", "ayam", "sate", "bakso", "soto",
      "rawon", "gado", "warung", "resto", "restoran", "cafe", "kopi",
      "coffee", "burger", "pizza", "gorengan", "jajan", "snack", "makanan",
      "minuman", "gofood", "grabfood", "shopeefood", "starbucks", "mcd",
      "kfc", "indomie", "martabak", "boba", "es",
    ],
  },
  {
    name: "Gaya Hidup & Hiburan",
    type: "expense",
    keywords: [
      "hiburan", "nonton", "bioskop", "film", "konser", "game", "gaming",
      "netflix", "spotify", "youtube", "premium", "langganan", "subscription",
      "baju", "beli", "shopping", "belanja", "fashion", "pakaian", "sepatu",
      "tas", "mall", "shopee", "tokopedia", "lazada", "online shop",
      "liburan", "wisata", "hotel", "travel", "tiket", "rekreasi",
      "hobi", "buku", "member",
    ],
  },
  {
    name: "Transportasi",
    type: "expense",
    keywords: [
      "bensin", "bbm", "pertamina", "pertalite", "parkir", "tol",
      "grab", "gojek", "ojek", "taksi", "taxi", "bus", "krl", "mrt",
      "lrt", "kereta", "commuter", "uber", "indriver", "angkot", "transjakarta",
    ],
  },
  {
    name: "Kesehatan & Perawatan",
    type: "expense",
    keywords: [
      "dokter", "obat", "apotek", "apotik", "klinik", "rs", "rumah sakit",
      "vitamin", "farmasi", "salon", "spa", "gym", "olahraga", "fitness",
      "bpjs", "puskesmas", "sehat", "skincare", "wajah",
    ],
  },
  {
    name: "Utilitas",
    type: "expense",
    keywords: [
      "listrik", "pln", "air", "pdam", "wifi", "internet", "telpon",
      "telepon", "telkomsel", "xl", "indosat", "axis", "tri", "gas",
      "pulsa", "kuota", "paket data", "tagihan",
    ],
  },
  {
    name: "Cicilan",
    type: "expense",
    keywords: [
      "cicilan", "kredit", "kpr", "angsuran", "kartu kredit", "cc",
      "dp", "uang muka", "installment", "pinjaman", "hutang", "bayar hutang",
    ],
  },
  {
    name: "Gaji",
    type: "income",
    keywords: [
      "gaji", "salary", "upah", "payroll", "thr", "bonus gaji", "slip gaji",
    ],
  },
  {
    name: "Freelance",
    type: "income",
    keywords: [
      "freelance", "honor", "honorarium", "project", "proyek", "fee",
      "jasa", "kontrak",
    ],
  },
  {
    name: "Bisnis",
    type: "income",
    keywords: [
      "bisnis", "usaha", "omset", "revenue", "sales", "penjualan",
      "profit", "untung", "hasil", "jualan", "pendapatan", "pemasukan",
      "transferan", "cashback", "refund", "dapat uang",
    ],
  },
];

// ─── Type Detection ───────────────────────────────────────────────────────────
const INCOME_KEYWORDS = [
  "gaji", "salary", "upah", "pemasukan", "bayaran", "honor",
  "freelance", "proyek", "project", "bisnis", "usaha", "omset",
  "profit", "untung", "hasil", "income", "dibayar", "terima uang",
  "refund", "cashback", "dividend", "bunga tabungan", "thr",
];

function detectType(text: string): "income" | "expense" {
  const lower = text.toLowerCase();
  return INCOME_KEYWORDS.some((k) => lower.includes(k)) ? "income" : "expense";
}

// ─── Main Parser ──────────────────────────────────────────────────────────────
export function parseQuickInput(
  text: string,
  categoryList?: Array<{ id: string; name: string; type: string }>
): ParsedInput {
  const trimmed = text.trim();
  const { amount, rest } = parseAmount(trimmed);
  const lower = (rest || trimmed).toLowerCase();
  const type = detectType(trimmed.toLowerCase());

  // Default category names
  const defaultExpense = "Makan & Minum";
  const defaultIncome  = "Gaji";
  let categoryName = type === "income" ? defaultIncome : defaultExpense;

  // Find best-matching category via keyword map (first match wins)
  let matched = false;
  for (const cat of CATEGORY_MAP) {
    if (cat.type !== type) continue;
    for (const kw of cat.keywords) {
      if (lower.includes(kw)) {
        if (categoryList) {
          const exists = categoryList.find(
            (c) => c.name === cat.name && c.type === type
          );
          if (exists) { categoryName = cat.name; matched = true; break; }
        } else {
          categoryName = cat.name;
          matched = true;
          break;
        }
      }
    }
    if (matched) break;
  }

  return {
    amount,
    description: rest || trimmed,
    type,
    categoryName,
  };
}

// ─── Recent History (localStorage) ───────────────────────────────────────────
const HISTORY_KEY = "zync_quick_history";
const MAX_HISTORY  = 5;

export function getQuickHistory(): string[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}

export function addToQuickHistory(text: string): void {
  const history = getQuickHistory().filter((h) => h !== text);
  history.unshift(text);
  localStorage.setItem(
    HISTORY_KEY,
    JSON.stringify(history.slice(0, MAX_HISTORY))
  );
}
