import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import { GoogleGenAI, Type } from "@google/genai";
import multer from "multer";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === "production" || __dirname === path.join(process.cwd(), "dist");

const db = new Database("zync.db");
const upload = multer({ storage: multer.memoryStorage() });

// Initialize Database Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS wallets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    balance REAL DEFAULT 0,
    icon TEXT,
    type TEXT,
    color TEXT,
    is_default INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT,
    color TEXT,
    type TEXT,
    budget_limit REAL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    amount REAL NOT NULL,
    description TEXT,
    type TEXT NOT NULL,
    category_id TEXT,
    wallet_id TEXT,
    recurring_id TEXT,
    date TEXT NOT NULL,
    is_recurring INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(category_id) REFERENCES categories(id),
    FOREIGN KEY(wallet_id) REFERENCES wallets(id),
    FOREIGN KEY(recurring_id) REFERENCES recurring(id)
  );

  CREATE TABLE IF NOT EXISTS goals (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    target_amount REAL NOT NULL,
    current_amount REAL DEFAULT 0,
    deadline TEXT,
    color TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS recurring (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    amount REAL NOT NULL,
    due_date INTEGER NOT NULL,
    category_id TEXT,
    last_processed_month TEXT,
    is_active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(category_id) REFERENCES categories(id)
  );
`);
// Migration: Add columns if they don't exist
const tableInfos = {
  categories: db.prepare("PRAGMA table_info(categories)").all() as any[],
  recurring: db.prepare("PRAGMA table_info(recurring)").all() as any[],
  transactions: db.prepare("PRAGMA table_info(transactions)").all() as any[]
};

if (!tableInfos.categories.some(c => c.name === 'budget_limit')) {
  db.prepare("ALTER TABLE categories ADD COLUMN budget_limit REAL DEFAULT 0").run();
}

if (!tableInfos.recurring.some(c => c.name === 'last_processed_month')) {
  db.prepare("ALTER TABLE recurring ADD COLUMN last_processed_month TEXT").run();
}

if (!tableInfos.transactions.some(c => c.name === 'recurring_id')) {
  db.prepare("ALTER TABLE transactions ADD COLUMN recurring_id TEXT").run();
}

if (!tableInfos.transactions.some(c => c.name === 'is_recurring')) {
  db.prepare("ALTER TABLE transactions ADD COLUMN is_recurring INTEGER DEFAULT 0").run();
}

// Seed Initial Data if empty
const walletCount = db.prepare("SELECT count(*) as count FROM wallets").get() as { count: number };
if (walletCount.count === 0) {
  const insertWallet = db.prepare("INSERT INTO wallets (id, name, balance, icon, type, color, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)");
  insertWallet.run(crypto.randomUUID(), "Dompet Tunai", 0, "Wallet", "cash", "#4F46E5", 1);
  insertWallet.run(crypto.randomUUID(), "Bank Utama", 0, "CreditCard", "bank", "#10B981", 0);

  const categories = [
    // Pengeluaran (6 default)
    { name: "Makan & Minum", icon: "Utensils", color: "#EF4444", type: "expense", budget: 2000000 },
    { name: "Transportasi", icon: "Car", color: "#3B82F6", type: "expense", budget: 1000000 },
    { name: "Belanja", icon: "ShoppingBag", color: "#F59E0B", type: "expense", budget: 1500000 },
    { name: "Tagihan", icon: "CreditCard", color: "#6366F1", type: "expense", budget: 1000000 },
    { name: "Hiburan", icon: "Gamepad2", color: "#EC4899", type: "expense", budget: 500000 },
    { name: "Kesehatan", icon: "Activity", color: "#10B981", type: "expense", budget: 500000 },
    // Pemasukan (3 default)
    { name: "Gaji", icon: "DollarSign", color: "#10B981", type: "income", budget: 0 },
    { name: "Freelance", icon: "Laptop", color: "#8B5CF6", type: "income", budget: 0 },
    { name: "Bisnis", icon: "Briefcase", color: "#F97316", type: "income", budget: 0 },
  ];
  const insertCat = db.prepare("INSERT INTO categories (id, name, icon, color, type, budget_limit) VALUES (?, ?, ?, ?, ?, ?)");
  categories.forEach(c => insertCat.run(crypto.randomUUID(), c.name, c.icon, c.color, c.type, c.budget));

  // Seed some recurring bills
  const tagihanCat = db.prepare("SELECT id FROM categories WHERE name = 'Tagihan'").get() as { id: string };
  const insertRec = db.prepare("INSERT INTO recurring (id, name, amount, due_date, category_id) VALUES (?, ?, ?, ?, ?)");
  insertRec.run(crypto.randomUUID(), "Netflix Premium", 186000, 15, tagihanCat.id);
  insertRec.run(crypto.randomUUID(), "Listrik PLN", 500000, 20, tagihanCat.id);
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } }
});

async function startServer() {
  const app = express();
  app.use(express.json());

  // --- API ROUTES ---

  // Wallets
  app.get("/api/wallets", (req, res) => {
    const wallets = db.prepare("SELECT * FROM wallets ORDER BY created_at DESC").all();
    res.json(wallets);
  });

  app.post("/api/wallets", (req, res) => {
    const { name, balance, icon, type, color, is_default } = req.body;
    const id = crypto.randomUUID();
    db.prepare("INSERT INTO wallets (id, name, balance, icon, type, color, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, name, balance, icon, type, color, is_default ? 1 : 0);
    res.json({ id, name, balance });
  });

  // Categories
  app.get("/api/categories", (req, res) => {
    const categories = db.prepare("SELECT * FROM categories").all();
    res.json(categories);
  });

  // Transactions
  app.get("/api/transactions", (req, res) => {
    // Before returning, auto-process recurring bills for the current month
    const today = new Date();
    const currentMonth = today.toISOString().slice(0, 7); // YYYY-MM
    const currentDay = today.getDate();

    const pendingBills = db.prepare(`
      SELECT * FROM recurring
      WHERE is_active = 1
      AND due_date <= ?
      AND (last_processed_month IS NULL OR last_processed_month != ?)
    `).all(currentDay, currentMonth) as any[];

    if (pendingBills.length > 0) {
      const defaultWallet = (db.prepare("SELECT id FROM wallets WHERE is_default = 1").get() ||
        db.prepare("SELECT id FROM wallets ORDER BY created_at ASC LIMIT 1").get()) as { id: string } | undefined;
      if (!defaultWallet) { res.json([]); return; }
      const insertTx = db.prepare(`
        INSERT INTO transactions (id, amount, description, type, category_id, wallet_id, recurring_id, date, is_recurring)
        VALUES (?, ?, ?, 'expense', ?, ?, ?, ?, 1)
      `);
      const updateWallet = db.prepare("UPDATE wallets SET balance = balance - ? WHERE id = ?");
      const updateRec = db.prepare("UPDATE recurring SET last_processed_month = ? WHERE id = ?");

      const processBatch = db.transaction(() => {
        for (const bill of pendingBills) {
          const txId = crypto.randomUUID();
          // Use the specific due date of this month
          const txDate = `${currentMonth}-${bill.due_date.toString().padStart(2, "0")}`;
          
          insertTx.run(txId, bill.amount, `Rutin: ${bill.name}`, bill.category_id, defaultWallet.id, bill.id, txDate);
          updateWallet.run(bill.amount, defaultWallet.id);
          updateRec.run(currentMonth, bill.id);
        }
      });
      processBatch();
    }

    const transactions = db.prepare(`
      SELECT t.*, c.name as category_name, c.icon as category_icon, c.color as category_color, w.name as wallet_name 
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN wallets w ON t.wallet_id = w.id
      ORDER BY t.date DESC, t.created_at DESC
    `).all();
    res.json(transactions);
  });


  app.post("/api/transactions", (req, res) => {
    const { amount, description, type, category_id, wallet_id, date, is_recurring, recurring_id } = req.body;
    const id = crypto.randomUUID();
    
    const transaction = db.transaction(() => {
      db.prepare(`
        INSERT INTO transactions (id, amount, description, type, category_id, wallet_id, date, is_recurring, recurring_id) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, amount, description, type, category_id, wallet_id, date, is_recurring || 0, recurring_id || null);
      
      // Update wallet balance
      const multiplier = type === "expense" ? -1 : 1;
      db.prepare("UPDATE wallets SET balance = balance + ? WHERE id = ?")
        .run(amount * multiplier, wallet_id);

      // If it's a recurring payment, update the recurring table to mark this month as paid
      if (recurring_id) {
        const currentMonth = new Date().toISOString().slice(0, 7);
        db.prepare("UPDATE recurring SET last_processed_month = ? WHERE id = ?").run(currentMonth, recurring_id);
      }
    });
    
    transaction();
    res.json({ id, status: "success" });
  });

  // AI Magic Input
  app.post("/api/ai/magic-input", async (req, res) => {
    try {
      const { text } = req.body;
      const categories = db.prepare("SELECT id, name FROM categories").all() as { id: string, name: string }[];
      const wallets = db.prepare("SELECT id, name FROM wallets").all() as { id: string, name: string }[];

      const prompt = `Extract transaction details from this text: "${text}".
      Return JSON with fields: amount (number), description (string), type ("income" or "expense"), category_id (string from list), wallet_id (string from list).
      Available Categories: ${JSON.stringify(categories)}
      Available Wallets: ${JSON.stringify(wallets)}
      If category or wallet not found, pick the most relevant one or default to first category/wallet.`;

      const response = await ai.models.generateContent({
        model: "gemini-2.0-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              amount: { type: Type.NUMBER },
              description: { type: Type.STRING },
              type: { type: Type.STRING, enum: ["income", "expense"] },
              category_id: { type: Type.STRING },
              wallet_id: { type: Type.STRING }
            },
            required: ["amount", "description", "type", "category_id", "wallet_id"]
          }
        }
      });

      res.json(JSON.parse(response.text));
    } catch (error) {
      console.error("AI Error:", error);
      res.status(500).json({ error: "Failed to process magic input" });
    }
  });

  // Goals
  app.get("/api/goals", (req, res) => {
    const goals = db.prepare("SELECT * FROM goals ORDER BY created_at DESC").all();
    res.json(goals);
  });

  app.post("/api/goals", (req, res) => {
    const { name, target_amount, current_amount, deadline, color } = req.body;
    if (!name || !target_amount) return res.status(400).json({ error: "name dan target_amount wajib diisi" });
    const id = crypto.randomUUID();
    db.prepare("INSERT INTO goals (id, name, target_amount, current_amount, deadline, color) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, name, target_amount, current_amount || 0, deadline || null, color || "#6750A4");
    res.json({ id, status: "success" });
  });

  app.post("/api/goals/update-amount", (req, res) => {
    const { id, amount } = req.body;
    if (!id || !amount) return res.status(400).json({ error: "id dan amount wajib diisi" });
    db.prepare("UPDATE goals SET current_amount = MIN(current_amount + ?, target_amount) WHERE id = ?")
      .run(amount, id);
    res.json({ status: "success" });
  });

  app.post("/api/goals/delete", (req, res) => {
    const { id } = req.body;
    if (!id) return res.status(400).json({ error: "id wajib diisi" });
    db.prepare("DELETE FROM goals WHERE id = ?").run(id);
    res.json({ status: "success" });
  });

  // Recurring bills
  app.get("/api/recurring", (req, res) => {
    const recurring = db.prepare(`
      SELECT r.*, c.name as category_name, c.icon as category_icon, c.color as category_color
      FROM recurring r
      LEFT JOIN categories c ON r.category_id = c.id
      ORDER BY r.due_date ASC
    `).all();
    res.json(recurring);
  });

  app.post("/api/recurring", (req, res) => {
    const { name, amount, due_date, category_id } = req.body;
    const id = crypto.randomUUID();
    db.prepare("INSERT INTO recurring (id, name, amount, due_date, category_id) VALUES (?, ?, ?, ?, ?)")
      .run(id, name, amount, due_date, category_id);
    res.json({ id, status: "success" });
  });

  app.post("/api/recurring/delete", (req, res) => {
    const { id } = req.body;
    if (!id) return res.status(400).json({ error: "id wajib diisi" });
    db.prepare("DELETE FROM recurring WHERE id = ?").run(id);
    res.json({ status: "success" });
  });


  // Delete Transaction (reverses wallet balance)
  app.post("/api/transactions/delete", (req, res) => {
    const { id } = req.body;
    if (!id) return res.status(400).json({ error: "id wajib diisi" });
    const tx = db.prepare("SELECT * FROM transactions WHERE id = ?").get(id) as any;
    if (!tx) return res.status(404).json({ error: "Transaksi tidak ditemukan" });
    const deleteTx = db.transaction(() => {
      // Reverse the balance effect
      const reverseMultiplier = tx.type === "expense" ? 1 : -1;
      db.prepare("UPDATE wallets SET balance = balance + ? WHERE id = ?")
        .run(tx.amount * reverseMultiplier, tx.wallet_id);
      db.prepare("DELETE FROM transactions WHERE id = ?").run(id);
    });
    deleteTx();
    res.json({ status: "success" });
  });

  // Report Analysis
  app.post("/api/reports/analyze", async (req, res) => {
    try {
      const { month, year, data } = req.body;
      const prompt = `Analyze this financial data for ${month} ${year}:
      Total Income: Rp ${data.totalIncome.toLocaleString()}
      Total Expense: Rp ${data.totalExpense.toLocaleString()}
      Top Categories: ${JSON.stringify(data.categories)}
      
      Provide a concise 3-sentence professional analysis in Indonesian about the user's financial health and one actionable tip.`;
      
      const result = await ai.models.generateContent({
        model: "gemini-2.0-flash",
        contents: prompt,
      });
      const analysis = result.text || "";
      res.json({ analysis });
    } catch (error) {
      res.status(500).json({ error: "AI Analysis failed" });
    }
  });

  app.post("/api/categories", (req, res) => {
    const { name, icon, color, type, budget_limit } = req.body;
    // Check limit
    const existingCount = db.prepare("SELECT COUNT(*) as count FROM categories WHERE type = ?").get(type) as { count: number };
    const maxItems = type === "income" ? 6 : 9; // 3 extra from defaults
    
    if (existingCount.count >= maxItems) {
      return res.status(400).json({ error: `Hanya bisa menambah maksimal 3 kategori baru untuk ${type}` });
    }

    const id = crypto.randomUUID();
    db.prepare("INSERT INTO categories (id, name, icon, color, type, budget_limit) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, name, icon, color, type, budget_limit || 0);
    res.json({ id, status: "success" });
  });

  // Bulk update budgets
  app.put("/api/categories/budgets", (req, res) => {
    const { budgets } = req.body; // Array of { id, budget_limit }
    const stmt = db.prepare("UPDATE categories SET budget_limit = ? WHERE id = ?");
    const transaction = db.transaction((data) => {
      for (const item of data) stmt.run(item.budget_limit, item.id);
    });
    transaction(budgets);
    res.json({ status: "success" });
  });

  // Transfer Balance
  app.post("/api/wallets/transfer", (req, res) => {
    const { from_wallet_id, to_wallet_id, amount, description } = req.body;
    const id1 = crypto.randomUUID();
    const id2 = crypto.randomUUID();
    const date = new Date().toISOString().slice(0, 10);

    const transaction = db.transaction(() => {
      // 1. Transaction Out from source
      db.prepare(`
        INSERT INTO transactions (id, amount, description, type, date, wallet_id, is_recurring) 
        VALUES (?, ?, ?, 'expense', ?, ?, 0)
      `).run(id1, amount, `Transfer ke Dompet Lain: ${description || ""}`, date, from_wallet_id);
      
      db.prepare("UPDATE wallets SET balance = balance - ? WHERE id = ?").run(amount, from_wallet_id);

      // 2. Transaction In to destination
      db.prepare(`
        INSERT INTO transactions (id, amount, description, type, date, wallet_id, is_recurring) 
        VALUES (?, ?, ?, 'income', ?, ?, 0)
      `).run(id2, amount, `Transfer dari Dompet Lain: ${description || ""}`, date, to_wallet_id);
      
      db.prepare("UPDATE wallets SET balance = balance + ? WHERE id = ?").run(amount, to_wallet_id);
    });

    try {
      transaction();
      res.json({ status: "success" });
    } catch (error) {
      res.status(500).json({ error: "Transfer failed" });
    }
  });

  // ── LOCAL DEV AUTH (/api/auth) ──────────────────────────────────────────────
  // Di Vercel, ini di-handle oleh api/auth.js. Di local, kita bypass auth
  // dan langsung issue token agar development lebih mudah.
  app.post("/api/auth", async (req, res) => {
    try {
      const { username, password } = req.body || {};
      if (!username || !password) {
        return res.status(400).json({ error: "Username dan password wajib diisi" });
      }

      // Coba load ZYNC_USERS jika ada (untuk konsistensi dengan Vercel)
      let users: Record<string, any> = {};
      try {
        users = JSON.parse(process.env.ZYNC_USERS || "{}");
      } catch {}

      const key = String(username).toLowerCase().trim();
      const user = users[key];

      // Jika ZYNC_USERS ada dan user ditemukan → validate password
      if (Object.keys(users).length > 0) {
        if (!user) {
          await new Promise(r => setTimeout(r, 300));
          return res.status(401).json({ error: "Username atau password salah" });
        }
        if (user.password !== password) {
          await new Promise(r => setTimeout(r, 300));
          return res.status(401).json({ error: "Username atau password salah" });
        }
      }
      // Jika ZYNC_USERS kosong → local dev mode, accept any credentials

      // Issue simple token (local dev, tidak pakai HMAC)
      const payload = { username: key, gasUrl: user?.gasUrl || "", exp: Date.now() + 30 * 24 * 60 * 60 * 1000 };
      const token = Buffer.from(JSON.stringify(payload)).toString("base64url") + ".localdev";
      res.json({ token, username: key });
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Internal server error" });
    }
  });

  // ── LOCAL DEV GAS PROXY (/api/gas) ──────────────────────────────────────────
  app.post("/api/gas", async (req, res) => {
    try {
      const gasUrl = process.env.VITE_GAS_URL || process.env.GAS_EXEC_URL || "";
      if (!gasUrl) return res.status(400).json({ status: "error", message: "GAS URL not configured" });

      const response = await fetch(gasUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body),
      });
      const text = await response.text();
      try {
        res.json(JSON.parse(text));
      } catch {
        res.status(502).json({ status: "error", message: "Invalid GAS response: " + text.slice(0, 200) });
      }
    } catch (err: any) {
      res.status(500).json({ status: "error", message: err.message });
    }
  });

  // --- VITE MIDDLEWARE ---
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const PORT = Number(process.env.PORT) || 3001;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
