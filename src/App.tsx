import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Plus,
  Wallet as WalletIcon,
  Zap,
  TrendingUp,
  ArrowRight,
  PieChart as PieChartIcon,
  Home,
  LayoutGrid,
  CreditCard,
  Target,
  MoreVertical,
  Utensils,
  Car,
  ShoppingBag,
  DollarSign,
  PiggyBank,
  CheckCircle2,
  FileText,
  ChevronDown,
  Gamepad2,
  Activity,
  Laptop,
  Briefcase,
  ArrowRightLeft,
  Trash2,
  X,
  AlertCircle,
  Calendar,
  Pencil,
  Clock,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie,
  Legend,
} from "recharts";
import { format, parseISO } from "date-fns";
import Markdown from "react-markdown";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { Transaction, Wallet, Category, Goal, RecurringBill } from "./types";
import {
  parseQuickInput,
  getQuickHistory,
  addToQuickHistory,
} from "./utils/parser";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const ICON_MAP: Record<string, any> = {
  Utensils,
  Car,
  ShoppingBag,
  DollarSign,
  PiggyBank,
  Wallet: WalletIcon,
  CreditCard,
  Gamepad2,
  Activity,
  Laptop,
  Briefcase,
};

const GAS_URL        = import.meta.env.VITE_GAS_URL || "";
const AUTH_TOKEN_KEY = "zync_token";      // token dari login username/password
const STORED_GAS_KEY = "zync_gas_url";    // legacy: URL GAS langsung
// Cache key dinamis per user: zync_cache_kamu_v1, zync_cache_trial_v1, etc
const getCacheKey = (username: string) => `zync_cache_${username}_v1`;

// Hapus SEMUA cache data (semua user + cache format lama) — dipakai saat
// login/logout/ganti akun agar tidak ada data akun lain yang tersisa
function clearAllCaches() {
  Object.keys(localStorage).forEach((k) => {
    if (k.startsWith("zync_cache")) localStorage.removeItem(k);
  });
}

// Extract username dari token (format: base64url_data.signature)
function getUsernameFromToken(token: string): string | null {
  try {
    const [data] = token.split(".");
    if (!data) return null;
    // Decode base64url to string
    const base64 = data.replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(decodeURIComponent(atob(base64).split('').map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')));
    return json.username || null;
  } catch {
    return null;
  }
}


async function callApi(action: string, data?: any) {
  // Jika google.script.run tersedia → running di dalam GAS HTML Service
  const gasRun = (window as any).google?.script?.run;
  if (gasRun) {
    return new Promise<any>((resolve, reject) => {
      gasRun
        .withSuccessHandler((result: any) => resolve(result))
        .withFailureHandler((err: any) =>
          reject(new Error(err?.message || String(err)))
        )
        .handleAction(action, data ?? null);
    });
  }

  // ── Mode 2: VITE_GAS_URL diset → proxy ke Vercel serverless function
  if (GAS_URL) {
    const token    = localStorage.getItem(AUTH_TOKEN_KEY) || "";
    const gasUrl   = localStorage.getItem(STORED_GAS_KEY) || "";
    const fetchHeaders: Record<string, string> = { "Content-Type": "application/json" };
    if (token)  fetchHeaders["Authorization"] = `Bearer ${token}`;
    else if (gasUrl) fetchHeaders["X-GAS-URL"] = gasUrl;
    const res = await fetch(GAS_URL, {
      method: "POST",
      headers: fetchHeaders,
      body: JSON.stringify({ action, data: data ?? null }),
    });
    const text = await res.text();
    let json: any;
    try { json = JSON.parse(text); } catch { throw new Error("GAS response bukan JSON: " + text.slice(0, 200)); }
    if (json?.status === "error") throw new Error(json.message || "GAS error");
    return json;
  }

  // ── Mode 3: Local Express server (npm run dev) ─────────────
  const method = data ? "POST" : "GET";
  const headers: any = { "Content-Type": "application/json" };
  const endpointMap: Record<string, string> = {
    getWallets:       "/api/wallets",
    getTransactions:  "/api/transactions",
    getCategories:    "/api/categories",
    getGoals:         "/api/goals",
    getRecurring:     "/api/recurring",
    getConfig:        "/api/config",
    addTransaction:   "/api/transactions",
    addCategory:      "/api/categories",
    addBill:          "/api/recurring",
    addWallet:        "/api/wallets",
    addGoal:          "/api/goals",
    updateGoalAmount: "/api/goals/update-amount",
    deleteGoal:       "/api/goals/delete",
    deleteTransaction:"/api/transactions/delete",
    deleteBill:       "/api/recurring/delete",
    deleteWallet:     "/api/wallets/delete",
    editTransaction:  "/api/transactions/edit",
    editWallet:       "/api/wallets/edit",
    editGoal:         "/api/goals/edit",
    editCategory:     "/api/categories/edit",
    deleteCategory:   "/api/categories/delete",
    dismissBill:      "/api/recurring/dismiss",
    transferBalance:  "/api/wallets/transfer",
  };
  const path = endpointMap[action] || `/api/${action}`;
  const options: RequestInit = { method, headers };
  if (data) options.body = JSON.stringify(data);

  const res = await fetch(path, options);
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error || res.statusText);
  }
  return res.json();
}

type ToastType = { id: string; message: string; type: "success" | "error" };

// Format angka ke format Rupiah Indonesia: 1500000 → 1.500.000
function fmtRp(amount: number): string {
  return (amount || 0).toLocaleString("id-ID");
}

// Format string angka ke format ribuan saat mengetik: "20000" → "20.000"
function formatAmountInput(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("id-ID");
}
function parseAmountInput(formatted: string): string {
  return formatted.replace(/\./g, "").replace(/,/g, "");
}

// ─── THEME SYSTEM ────────────────────────────────────────────────────────────
const THEMES = {
  dark: {
    name: "dark" as const,
    label: "🌿 Green",   // label shows what you'll SWITCH TO
    heroGrad: "linear-gradient(135deg, #0F1F3D 0%, #0D1B2E 100%)",
    heroBorder: "rgba(96,165,250,0.25)",
    heroGlow: "rgba(96,165,250,0.12)",
    btnGrad: "linear-gradient(135deg, #60A5FA, #A78BFA)",
    success: "#34D399",
    danger: "#F87171",
    warn: "#FBBF24",
    navBg: "rgba(11,15,26,0.92)",
    cardBg: "#131929",
    card2: "#1A2236",
    border: "#1E2D45",
    muted: "#5A7090",
    text: "#F0F4FF",
  },
  green: {
    name: "green" as const,
    label: "🌙 Dark",   // label shows what you'll SWITCH TO
    heroGrad: "linear-gradient(135deg, #16A34A 0%, #2DD4BF 100%)",
    heroBorder: "rgba(22,163,74,0.3)",
    heroGlow: "rgba(255,255,255,0.1)",
    btnGrad: "linear-gradient(135deg, #16A34A, #2DD4BF)",
    success: "#16A34A",
    danger: "#DC2626",
    warn: "#D97706",
    navBg: "rgba(255,255,255,0.94)",
    cardBg: "#FFFFFF",
    card2: "#F0FAF4",
    border: "#D1EAD9",
    muted: "#6B8F76",
    text: "#1A2E22",
  },
};

export default function App() {
  // ── Theme ─────────────────────────────────────────────────────────────────
  const [theme, setTheme] = useState<"dark" | "green">(() => {
    return (localStorage.getItem("zync_theme") as "dark" | "green") || "dark";
  });
  const T = THEMES[theme];
  const isDark = theme === "dark";
  const toggleTheme = () => {
    const next = isDark ? "green" : "dark";
    setTheme(next);
    localStorage.setItem("zync_theme", next);
  };

  // ── Auth state ────────────────────────────────────────────────────
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    if ((window as any).google?.script?.run) return true; // GAS HTML Service
    if (!GAS_URL) return true;                             // Local dev
    // Vercel: cek token baru ATAU legacy GAS URL
    return !!(localStorage.getItem(AUTH_TOKEN_KEY) || localStorage.getItem(STORED_GAS_KEY));
  });
  // Login form
  const [loginUser, setLoginUser]       = useState("");
  const [loginPass, setLoginPass]       = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError]     = useState("");
  const [loginMode, setLoginMode]       = useState<"password" | "gasurl">("password");
  // Logged-in username (untuk cache key per user)
  const [loggedInUsername, setLoggedInUsername] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const token = localStorage.getItem(AUTH_TOKEN_KEY) || "";
    return getUsernameFromToken(token);
  });
  // Legacy setup (mode gasurl)
  const [setupUrl, setSetupUrl]         = useState("");
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupError, setSetupError]     = useState("");

  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [recurringBills, setRecurringBills] = useState<RecurringBill[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefetching, setIsRefetching] = useState(false);
  const [userName, setUserName] = useState("Nama Kamu");
  const [greetings, setGreetings] = useState<string[]>([
    "Track your finances, build your future 🚀",
  ]);
  const [greetingIndex, setGreetingIndex] = useState(0);
  const [greetingVisible, setGreetingVisible] = useState(true);
  const [showAddModal, setShowAddModal] = useState<
    | false
    | true
    | "transaction"
    | "category"
    | "category-expense"
    | "bill"
    | "transfer"
    | "wallet"
    | "goal"
    | "edit-wallet"
    | "edit-goal"
    | "edit-category"
  >(false);
  const [activeTab, setActiveTab] = useState<
    "home" | "transactions" | "wallets" | "goals" | "reports"
  >("home");
  const [transactionFilter, setTransactionFilter] = useState<
    "all" | "this_month" | "recurring"
  >("all");
  const [reportInsights, setReportInsights] = useState("");
  const [expandedWallet, setExpandedWallet] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastType[]>([]);
  const [reportMonth, setReportMonth] = useState(format(new Date(), "yyyy-MM"));
  const [addToGoalId, setAddToGoalId] = useState<string | null>(null);
  const [addToGoalAmount, setAddToGoalAmount] = useState("");
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [editForm, setEditForm] = useState({
    amount: "",
    description: "",
    type: "expense",
    category_id: "",
    wallet_id: "",
    date: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [payingBill, setPayingBill] = useState<RecurringBill | null>(null);
  const [payingWalletId, setPayingWalletId] = useState("");
  // Track bills yang sudah dibayar/diabaikan di sesi ini agar tidak di-override oleh auto-refresh
  const processedBillsRef = useRef<Record<string, string>>({});

  // Quick Add states
  const [quickInput, setQuickInput] = useState("");
  const [quickHistory, setQuickHistory] = useState<string[]>(() => getQuickHistory());

  // Edit states
  const [editingWalletId, setEditingWalletId] = useState<string | null>(null);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editWalletForm, setEditWalletForm] = useState({ name: "", icon: "Wallet", color: "#6750A4", type: "cash" });
  const [editGoalForm, setEditGoalForm] = useState({ name: "", target_amount: "", deadline: "", color: "#6750A4" });
  const [editCategoryForm, setEditCategoryForm] = useState({ name: "", icon: "Utensils", color: "#6750A4", budget_limit: "" });
  // Form states
  const [manualForm, setManualForm] = useState({
    amount: "",
    description: "",
    type: "expense",
    category_id: "",
    wallet_id: "",
    date: format(new Date(), "yyyy-MM-dd"),
  });
  const [categoryForm, setCategoryForm] = useState({
    name: "",
    icon: "Utensils",
    color: "#6750A4",
    type: "expense",
    budget_limit: "",
  });
  const [billForm, setBillForm] = useState({
    name: "",
    amount: "",
    due_date: "1",
    category_id: "",
  });
  const [transferForm, setTransferForm] = useState({
    from_wallet_id: "",
    to_wallet_id: "",
    amount: "",
    description: "",
  });
  const [walletForm, setWalletForm] = useState({
    name: "",
    balance: "",
    type: "cash",
    icon: "Wallet",
    color: "#6750A4",
    is_default: false,
  });
  const [goalForm, setGoalForm] = useState({
    name: "",
    target_amount: "",
    current_amount: "",
    deadline: "",
    color: "#6750A4",
  });

  // ─── Auth handlers ────────────────────────────────────────────
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError("");
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: loginUser.trim(), password: loginPass }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Login gagal");
      clearAllCaches();                         // hapus cache akun sebelumnya
      localStorage.removeItem(STORED_GAS_KEY);  // hapus legacy URL
      localStorage.setItem(AUTH_TOKEN_KEY, json.token);
      setLoggedInUsername(json.username);  // track username login
      setIsLoading(true);
      setIsAuthenticated(true);
    } catch (err: any) {
      setLoginError(err.message || "Login gagal. Coba lagi.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLegacySetup = async () => {
    const url = setupUrl.trim();
    if (!url.startsWith("https://script.google.com/macros/s/")) {
      setSetupError("URL tidak valid. Harus diawali: https://script.google.com/macros/s/");
      return;
    }
    setSetupLoading(true);
    setSetupError("");
    try {
      clearAllCaches();
      localStorage.setItem(STORED_GAS_KEY, url);
      await callApi("getConfig");
      setIsLoading(true);
      setIsAuthenticated(true);
    } catch (err: any) {
      localStorage.removeItem(STORED_GAS_KEY);
      setSetupError("Gagal terhubung. Pastikan GAS sudah di-deploy sebagai Web App (Execute as: Me, Anyone).");
    } finally {
      setSetupLoading(false);
    }
  };

  const handleLogout = () => {
    if (!confirm("Keluar dari akun ini?")) return;
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(STORED_GAS_KEY);
    clearAllCaches();
    setIsAuthenticated(false);
    setLoggedInUsername(null);
    setLoginUser(""); setLoginPass("");
  };


  // ─── Toast ────────────────────────────────────────────────────
  const addToast = (message: string, type: "success" | "error" = "success") => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  };

  // ─── Data Fetch ───────────────────────────────────────────────

  /** Terapkan satu bundle data ke semua state sekaligus */
  const applyData = (
    dataWallets: Wallet[],
    dataTransactions: Transaction[],
    dataCategories: Category[],
    dataGoals: Goal[],
    dataRecurring: RecurringBill[],
    dataConfig: any,
  ) => {
    if (dataConfig?.userName) setUserName(dataConfig.userName);
    if (Array.isArray(dataConfig?.greetings) && dataConfig.greetings.length > 0)
      setGreetings(dataConfig.greetings);
    setWallets(dataWallets);
    setTransactions(dataTransactions);
    setCategories(dataCategories);
    setGoals(dataGoals);

    // Terapkan override lokal: tagihan yang sudah diproses di sesi ini tetap tersembunyi
    const now = format(new Date(), "yyyy-MM");
    const mergedRecurring = dataRecurring.map((b) =>
      processedBillsRef.current[b.id]
        ? { ...b, last_processed_month: processedBillsRef.current[b.id] }
        : b
    );
    // Bersihkan ref kalau server sudah konfirmasi (bulan cocok)
    dataRecurring.forEach((b) => {
      if (b.last_processed_month === now) {
        delete processedBillsRef.current[b.id];
      }
    });
    setRecurringBills(mergedRecurring);

    if (dataWallets.length > 0 && !manualForm.wallet_id) {
      const def = dataWallets.find((w: any) => w.is_default === 1) || dataWallets[0];
      setManualForm((prev) => ({ ...prev, wallet_id: def.id }));
    }
    if (dataCategories.length > 0 && !manualForm.category_id) {
      setManualForm((prev) => ({ ...prev, category_id: dataCategories[0].id }));
    }
  };

  const fetchData = async (silent = false) => {
    if (silent) setIsRefetching(true);
    try {
      // ── Satu request menggantikan 6 round-trip terpisah ──
      let all: any;
      try {
        all = await callApi("getAll");
      } catch {
        // Fallback: GAS belum di-update → pakai 6 request paralel
        const [dW, dT, dC, dG, dR, dCfg] = await Promise.all([
          callApi("getWallets"),
          callApi("getTransactions"),
          callApi("getCategories"),
          callApi("getGoals"),
          callApi("getRecurring"),
          callApi("getConfig"),
        ]);
        all = { wallets: dW, transactions: dT, categories: dC, goals: dG, recurring: dR, config: dCfg };
      }

      applyData(all.wallets, all.transactions, all.categories, all.goals, all.recurring, all.config);

      // Simpan cache untuk akses berikutnya → loading instan
      try {
        if (loggedInUsername) {
          localStorage.setItem(getCacheKey(loggedInUsername), JSON.stringify({ ts: Date.now(), all }));
        }
      } catch { /* storage penuh — abaikan */ }

    } catch (err) {
      const msg = (err as any)?.message || "";
      // Sesi habis → keluarkan user ke login screen
      const isAuthError = msg.includes("Sesi habis") || msg.includes("login ulang") ||
        (msg.includes("tidak valid") && msg.includes("Token"));
      if (isAuthError) {
        localStorage.removeItem(AUTH_TOKEN_KEY);
        clearAllCaches();
        setLoggedInUsername(null);
        setIsAuthenticated(false);
      } else {
        console.error("Fetch error:", err);
      }
    } finally {
      setIsLoading(false);
      setIsRefetching(false);
    }
  };

  useEffect(() => {
    // Hanya jalankan setelah login
    if (!isAuthenticated) return;

    // ── Tampilkan cache seketika (tidak perlu tunggu GAS) ──
    try {
      if (loggedInUsername) {
        const raw = localStorage.getItem(getCacheKey(loggedInUsername));
        if (raw) {
          const { all } = JSON.parse(raw);
          if (all?.wallets) {
            applyData(all.wallets, all.transactions, all.categories, all.goals, all.recurring, all.config);
            setIsLoading(false); // UI langsung tampil dari cache
          }
        }
      }
    } catch { /* cache rusak — abaikan */ }

    // Fetch fresh data di background
    fetchData();
    const interval = window.setInterval(() => fetchData(true), 30000);
    return () => window.clearInterval(interval);
  }, [isAuthenticated, loggedInUsername]); // Re-run setelah login selesai atau user switch

  useEffect(() => {
    const tick = window.setInterval(() => setCurrentTime(new Date()), 60000);
    return () => window.clearInterval(tick);
  }, []);

  // ─── Rotating greeting messages (dari GAS config) ─────────────
  useEffect(() => {
    if (greetings.length <= 1) return; // tidak perlu rotate kalau cuma 1
    const interval = window.setInterval(() => {
      setGreetingVisible(false);
      setTimeout(() => {
        setGreetingIndex((i) => (i + 1) % greetings.length);
        setGreetingVisible(true);
      }, 400);
    }, 4000);
    return () => window.clearInterval(interval);
  }, [greetings]);

  // ─── Handlers ─────────────────────────────────────────────────
  const handleQuickInputSubmit = () => {
    if (!quickInput.trim()) return;
    const parsed = parseQuickInput(quickInput, categories);
    const matchedCat =
      categories.find((c) => c.name === parsed.categoryName && c.type === parsed.type) ||
      categories.find((c) => c.type === parsed.type);
    const defaultWallet = wallets.find((w) => w.is_default === 1) || wallets[0];
    setManualForm({
      amount: formatAmountInput(String(parsed.amount || "")),
      description: parsed.description,
      type: parsed.type,
      category_id: matchedCat?.id || categories[0]?.id || "",
      wallet_id: defaultWallet?.id || wallets[0]?.id || "",
      date: format(new Date(), "yyyy-MM-dd"),
    });
    addToQuickHistory(quickInput);
    setQuickHistory(getQuickHistory());
    setQuickInput("");
    setShowAddModal(true);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await callApi("addTransaction", {
        ...manualForm,
        amount: parseFloat(parseAmountInput(manualForm.amount)),
      });
      setShowAddModal(false);
      fetchData(true);
      setManualForm({
        amount: "",
        description: "",
        type: "expense",
        category_id: categories[0]?.id || "",
        wallet_id: wallets[0]?.id || "",
        date: format(new Date(), "yyyy-MM-dd"),
      });
      addToast("Transaksi berhasil dicatat!");
    } catch {
      addToast("Gagal menyimpan transaksi.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (transferForm.from_wallet_id === transferForm.to_wallet_id) {
      addToast("Pilih dompet yang berbeda!", "error");
      return;
    }
    setIsSubmitting(true);
    try {
      await callApi("transferBalance", {
        ...transferForm,
        amount: Number(parseAmountInput(transferForm.amount)),
      });
      setShowAddModal(false);
      fetchData(true);
      setTransferForm({
        from_wallet_id: "",
        to_wallet_id: "",
        amount: "",
        description: "",
      });
      addToast("Transfer berhasil!");
    } catch {
      addToast("Transfer gagal. Coba lagi.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await callApi("addCategory", {
        ...categoryForm,
        budget_limit: Number(parseAmountInput(categoryForm.budget_limit)) || 0,
      });
      setShowAddModal(false);
      fetchData(true);
      setCategoryForm({
        name: "",
        icon: "Utensils",
        color: "#6750A4",
        type: "expense",
        budget_limit: "",
      });
      addToast("Kategori berhasil ditambahkan!");
    } catch (error: any) {
      addToast(
        error?.message?.includes("maksimal")
          ? error.message
          : "Gagal menambah kategori.",
        "error"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBillSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await callApi("addBill", {
        ...billForm,
        amount: Number(parseAmountInput(billForm.amount)),
        due_date: Number(billForm.due_date),
      });
      setShowAddModal(false);
      fetchData(true);
      setBillForm({ name: "", amount: "", due_date: "1", category_id: "" });
      addToast("Tagihan rutin berhasil ditambahkan!");
    } catch {
      addToast("Gagal menambah tagihan.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleWalletSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await callApi("addWallet", {
        ...walletForm,
        balance: Number(parseAmountInput(walletForm.balance)) || 0,
        is_default: walletForm.is_default ? 1 : 0,
      });
      setShowAddModal(false);
      fetchData(true);
      setWalletForm({
        name: "",
        balance: "",
        type: "cash",
        icon: "Wallet",
        color: "#6750A4",
        is_default: false,
      });
      addToast("Dompet berhasil ditambahkan!");
    } catch {
      addToast("Gagal menambah dompet.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await callApi("addGoal", {
        ...goalForm,
        target_amount: Number(parseAmountInput(goalForm.target_amount)),
        current_amount: Number(parseAmountInput(goalForm.current_amount)) || 0,
      });
      setShowAddModal(false);
      fetchData(true);
      setGoalForm({
        name: "",
        target_amount: "",
        current_amount: "",
        deadline: "",
        color: "#6750A4",
      });
      addToast("Target tabungan berhasil dibuat!");
    } catch {
      addToast("Gagal membuat target.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddToGoal = async (goalId: string) => {
    const amount = Number(parseAmountInput(addToGoalAmount));
    if (!amount || amount <= 0) {
      addToast("Masukkan nominal yang valid.", "error");
      return;
    }
    setLoadingId(`goal-${goalId}`);
    try {
      await callApi("updateGoalAmount", { id: goalId, amount });
      setAddToGoalId(null);
      setAddToGoalAmount("");
      fetchData(true);
      addToast("Dana berhasil ditambahkan ke goal!");
    } catch {
      addToast("Gagal update goal.", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDeleteGoal = async (goalId: string) => {
    if (!confirm("Hapus target tabungan ini?")) return;
    setLoadingId(goalId);
    try {
      await callApi("deleteGoal", { id: goalId });
      fetchData(true);
      addToast("Target berhasil dihapus.");
    } catch {
      addToast("Gagal menghapus target.", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDeleteTransaction = async (txId: string) => {
    if (!confirm("Hapus transaksi ini? Saldo dompet akan dikembalikan.")) return;
    setLoadingId(txId);
    try {
      await callApi("deleteTransaction", { id: txId });
      fetchData(true);
      addToast("Transaksi berhasil dihapus.");
    } catch {
      addToast("Gagal menghapus transaksi.", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDeleteBill = async (billId: string) => {
    if (!confirm("Hapus tagihan rutin ini?")) return;
    setLoadingId(billId);
    try {
      await callApi("deleteBill", { id: billId });
      fetchData(true);
      addToast("Tagihan berhasil dihapus.");
    } catch {
      addToast("Gagal menghapus tagihan.", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDeleteWallet = async (walletId: string) => {
    if (!confirm("Hapus dompet ini? Riwayat transaksi yang terkait tidak akan terhapus.")) return;
    setLoadingId(walletId);
    try {
      await callApi("deleteWallet", { id: walletId });
      fetchData(true);
      addToast("Dompet berhasil dihapus.");
    } catch {
      addToast("Gagal menghapus dompet.", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const openEditWallet = (w: Wallet) => {
    setEditingWalletId(w.id);
    setEditWalletForm({ name: w.name, icon: w.icon, color: w.color, type: w.type });
    setShowAddModal("edit-wallet");
  };
  const handleEditWalletSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWalletId) return;
    setIsSubmitting(true);
    try {
      await callApi("editWallet", { id: editingWalletId, ...editWalletForm });
      setShowAddModal(false);
      setEditingWalletId(null);
      fetchData(true);
      addToast("Dompet berhasil diubah!");
    } catch {
      addToast("Gagal mengubah dompet.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditGoal = (g: Goal) => {
    setEditingGoalId(g.id);
    setEditGoalForm({ name: g.name, target_amount: formatAmountInput(String(g.target_amount)), deadline: g.deadline || "", color: g.color });
    setShowAddModal("edit-goal");
  };
  const handleEditGoalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGoalId) return;
    setIsSubmitting(true);
    try {
      await callApi("editGoal", { id: editingGoalId, name: editGoalForm.name, target_amount: Number(parseAmountInput(editGoalForm.target_amount)), deadline: editGoalForm.deadline, color: editGoalForm.color });
      setShowAddModal(false);
      setEditingGoalId(null);
      fetchData(true);
      addToast("Target berhasil diubah!");
    } catch {
      addToast("Gagal mengubah target.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditCategory = (c: Category) => {
    setEditingCategoryId(c.id);
    setEditCategoryForm({ name: c.name, icon: c.icon, color: c.color, budget_limit: c.budget_limit > 0 ? formatAmountInput(String(c.budget_limit)) : "" });
    setShowAddModal("edit-category");
  };
  const handleEditCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategoryId) return;
    setIsSubmitting(true);
    try {
      await callApi("editCategory", { id: editingCategoryId, name: editCategoryForm.name, icon: editCategoryForm.icon, color: editCategoryForm.color, budget_limit: Number(parseAmountInput(editCategoryForm.budget_limit)) || 0 });
      setShowAddModal(false);
      setEditingCategoryId(null);
      fetchData(true);
      addToast("Kategori berhasil diubah!");
    } catch {
      addToast("Gagal mengubah kategori.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };
  const handleDeleteCategory = async (catId: string) => {
    if (!confirm("Hapus kategori ini? Transaksi yang menggunakan kategori ini tidak akan terhapus.")) return;
    setLoadingId(catId);
    try {
      await callApi("deleteCategory", { id: catId });
      fetchData(true);
      addToast("Kategori berhasil dihapus.");
    } catch {
      addToast("Gagal menghapus kategori.", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDismissBill = async (bill: RecurringBill) => {
    setLoadingId(`dismiss-${bill.id}`);
    const thisMonth = format(new Date(), "yyyy-MM");
    processedBillsRef.current[bill.id] = thisMonth;
    setRecurringBills((prev) =>
      prev.map((b) =>
        b.id === bill.id ? { ...b, last_processed_month: thisMonth } : b
      )
    );
    try {
      await callApi("dismissBill", { id: bill.id });
      fetchData(true);
      addToast(`Tagihan ${bill.name} diabaikan bulan ini.`);
    } catch {
      delete processedBillsRef.current[bill.id];
      fetchData(true);
      addToast("Gagal mengabaikan tagihan.", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const openEditTransaction = (t: Transaction) => {
    setEditingTransaction(t);
    setEditForm({
      amount: formatAmountInput(String(t.amount)),
      description: t.description || "",
      type: t.type,
      category_id: t.category_id || "",
      wallet_id: t.wallet_id || "",
      date: t.date || "",
    });
  };

  const handleEditTransactionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTransaction) return;
    setIsSubmitting(true);
    try {
      await callApi("editTransaction", {
        id: editingTransaction.id,
        amount: parseFloat(parseAmountInput(editForm.amount)),
        description: editForm.description,
        type: editForm.type,
        category_id: editForm.category_id,
        wallet_id: editForm.wallet_id,
        date: editForm.date,
      });
      setEditingTransaction(null);
      fetchData(true);
      addToast("Transaksi berhasil diperbarui!");
    } catch {
      addToast("Gagal memperbarui transaksi.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const openPayConfirm = (bill: RecurringBill) => {
    const defaultWallet = wallets.find((w) => w.is_default === 1) || wallets[0];
    setPayingBill(bill);
    setPayingWalletId(defaultWallet?.id || wallets[0]?.id || "");
  };

  const confirmPay = async () => {
    if (!payingBill || !payingWalletId) return;
    const bill = payingBill;
    const wId = payingWalletId;
    setPayingBill(null);
    setLoadingId(`pay-${bill.id}`);
    const thisMonth = format(new Date(), "yyyy-MM");
    processedBillsRef.current[bill.id] = thisMonth;
    setRecurringBills((prev) =>
      prev.map((b) =>
        b.id === bill.id ? { ...b, last_processed_month: thisMonth } : b
      )
    );
    try {
      await callApi("addTransaction", {
        amount: bill.amount,
        description: `Pembayaran ${bill.name}`,
        type: "expense",
        category_id: bill.category_id,
        wallet_id: wId,
        date: format(new Date(), "yyyy-MM-dd"),
        is_recurring: 1,
        recurring_id: bill.id,
      });
      fetchData(true);
      addToast(`Tagihan ${bill.name} berhasil dicatat!`);
    } catch {
      delete processedBillsRef.current[bill.id];
      fetchData(true);
      addToast("Gagal mencatat tagihan.", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const generateInsights = () => {
    const rIncome  = reportMonthIncome;
    const rExpense = reportMonthExpense;
    const net      = rIncome - rExpense;
    const rate     = rIncome > 0 ? Math.round((net / rIncome) * 100) : 0;

    const lines: string[] = [];

    // 1 — Financial health
    if (rIncome === 0 && rExpense === 0) {
      lines.push("📭 **Belum ada transaksi** di periode ini. Mulai catat untuk melihat analisa.");
    } else if (net < 0) {
      lines.push(`🚨 **Defisit Rp ${Math.abs(net).toLocaleString("id-ID")}** — pengeluaran melebihi pemasukan bulan ini. Perlu evaluasi segera.`);
    } else if (rate >= 30) {
      lines.push(`🏆 **Savings rate ${rate}%** — kondisi keuangan sangat sehat! Terus pertahankan.`);
    } else if (rate >= 20) {
      lines.push(`✅ **Savings rate ${rate}%** — kamu sudah di zona aman finansial.`);
    } else if (rate >= 10) {
      lines.push(`📊 **Savings rate ${rate}%** — lumayan. Target ideal adalah 20%, kamu sudah di jalur yang benar.`);
    } else {
      lines.push(`⚠️ **Savings rate ${rate}%** — terlalu kecil. Identifikasi satu kategori pengeluaran terbesar untuk dikurangi.`);
    }

    // 2 — Top expense category
    const expByCat = categories
      .filter((c) => c.type === "expense")
      .map((c) => ({
        name: c.name,
        total: transactions
          .filter((t) => t.category_id === c.id && t.date.startsWith(reportMonth) && t.type === "expense")
          .reduce((a, t) => a + t.amount, 0),
      }))
      .filter((c) => c.total > 0)
      .sort((a, b) => b.total - a.total);

    if (expByCat.length > 0) {
      const top = expByCat[0];
      const pct = rExpense > 0 ? Math.round((top.total / rExpense) * 100) : 0;
      lines.push(
        `📌 **Pengeluaran terbesar:** ${top.name} — Rp ${top.total.toLocaleString("id-ID")} (${pct}% dari total pengeluaran).`
      );
      if (expByCat.length >= 2) {
        lines.push(
          `📌 **Runner-up:** ${expByCat[1].name} — Rp ${expByCat[1].total.toLocaleString("id-ID")}.`
        );
      }
    }

    // 3 — Compare with previous month
    const prevDate = new Date(reportMonth + "-01");
    prevDate.setMonth(prevDate.getMonth() - 1);
    const prevMonth   = format(prevDate, "yyyy-MM");
    const prevExpense = transactions
      .filter((t) => t.type === "expense" && t.date.startsWith(prevMonth))
      .reduce((a, t) => a + t.amount, 0);
    const prevIncome  = transactions
      .filter((t) => t.type === "income" && t.date.startsWith(prevMonth))
      .reduce((a, t) => a + t.amount, 0);

    if (prevExpense > 0) {
      const diff    = rExpense - prevExpense;
      const diffPct = Math.round((Math.abs(diff) / prevExpense) * 100);
      lines.push(
        diff > 0
          ? `📈 Pengeluaran **naik ${diffPct}%** dibanding bulan lalu (Rp ${prevExpense.toLocaleString("id-ID")}).`
          : diff < 0
          ? `📉 Pengeluaran **turun ${diffPct}%** dibanding bulan lalu — bagus!`
          : `➡️ Pengeluaran sama persis dengan bulan lalu.`
      );
    }
    if (prevIncome > 0) {
      const diff    = rIncome - prevIncome;
      const diffPct = Math.round((Math.abs(diff) / prevIncome) * 100);
      lines.push(
        diff > 0
          ? `💰 Pemasukan **naik ${diffPct}%** dibanding bulan lalu.`
          : diff < 0
          ? `💸 Pemasukan **turun ${diffPct}%** dibanding bulan lalu.`
          : ``
      );
    }

    setReportInsights(lines.filter(Boolean).join("\n\n"));
  };

  // ─── Live Quick-Add Preview ───────────────────────────────────
  const livePreview = useMemo(
    () => (quickInput.trim() ? parseQuickInput(quickInput, categories) : null),
    [quickInput, categories]
  );

  // ─── Computed Values (needed early) ─────────────────────────
  const currentMonthStr = format(new Date(), "yyyy-MM");

  // ─── Cash Flow Timeline (grouped by day, current month — home tab) ───────
  const cashFlowData = useMemo(() => {
    const days: Record<number, { income: number; expense: number; txs: Transaction[] }> = {};
    transactions
      .filter((t) => t.date.startsWith(currentMonthStr))
      .forEach((t) => {
        const d = parseInt(t.date.split("-")[2], 10);
        if (!days[d]) days[d] = { income: 0, expense: 0, txs: [] };
        if (t.type === "income") days[d].income += t.amount;
        else days[d].expense += t.amount;
        days[d].txs.push(t);
      });
    return Object.entries(days)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([day, v]) => ({ day: Number(day), ...v }));
  }, [transactions, currentMonthStr]);

  // Batas 3 bulan ke belakang untuk tab Riwayat
  const threeMonthsAgo = (() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    return format(d, "yyyy-MM");
  })();

  const filteredTransactions = transactions.filter((t) => {
    // Selalu batasi 3 bulan di tab riwayat
    if ((t.date || "").substring(0, 7) < threeMonthsAgo) return false;
    if (transactionFilter === "this_month")
      return t.date.startsWith(currentMonthStr);
    if (transactionFilter === "recurring") return t.is_recurring === 1;
    return true;
  });

  // ─── Chart data yang mengikuti transactionFilter ───────────────
  // "Bulan Ini": grouped per hari (skip hari kosong)
  const dailyChartData = (() => {
    const days: Record<string, { label: string; income: number; expense: number }> = {};
    filteredTransactions.forEach((t) => {
      const key = t.date;
      if (!days[key]) days[key] = { label: String(parseInt(t.date.split("-")[2], 10)), income: 0, expense: 0 };
      if (t.type === "income") days[key].income += t.amount;
      else days[key].expense += t.amount;
    });
    return Object.entries(days).sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  })();

  // "Semua": grouped per bulan (3 bulan terakhir, skip bulan kosong)
  const monthlyChartData = (() => {
    const months: Record<string, { label: string; income: number; expense: number }> = {};
    filteredTransactions.forEach((t) => {
      const key = t.date.substring(0, 7); // "yyyy-MM"
      if (!months[key]) months[key] = { label: format(parseISO(key + "-01"), "MMM yy"), income: 0, expense: 0 };
      if (t.type === "income") months[key].income += t.amount;
      else months[key].expense += t.amount;
    });
    return Object.entries(months).sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  })();

  const totalBalance = wallets.reduce((acc, w) => acc + w.balance, 0);
  const monthlyIncome = transactions
    .filter((t) => t.type === "income" && t.date.startsWith(currentMonthStr))
    .reduce((acc, t) => acc + t.amount, 0);
  const monthlyExpense = transactions
    .filter((t) => t.type === "expense" && t.date.startsWith(currentMonthStr))
    .reduce((acc, t) => acc + t.amount, 0);

  const savingsRate =
    monthlyIncome > 0
      ? Math.max(
          0,
          Math.round(((monthlyIncome - monthlyExpense) / monthlyIncome) * 100)
        )
      : 0;

  const activeTransactionDays = new Set(
    transactions
      .filter((t) => t.date.startsWith(currentMonthStr))
      .map((t) => t.date)
  ).size;

  const getInsightQuote = () => {
    if (monthlyIncome === 0 && monthlyExpense === 0)
      return "Mulai catat transaksi pertamamu hari ini!";
    if (monthlyIncome === 0)
      return "Belum ada pemasukan tercatat bulan ini. Jangan lupa catat gaji atau income kamu!";
    const net = monthlyIncome - monthlyExpense;
    if (net < 0)
      return `Pengeluaran melebihi pemasukan sebesar Rp ${Math.abs(net).toLocaleString("id-ID")}. Yuk evaluasi budget!`;
    if (savingsRate >= 30)
      return `Luar biasa! Savings rate ${savingsRate}% — kamu sangat disiplin secara finansial!`;
    if (savingsRate >= 20)
      return `Bagus! Savings rate ${savingsRate}%. Kamu sudah di zona aman finansial.`;
    if (savingsRate >= 10)
      return `Savings rate ${savingsRate}%. Target 20% untuk kondisi ideal — sudah di jalur yang benar!`;
    return `Savings rate ${savingsRate}%. Coba kurangi satu kategori pengeluaran terbesar bulan ini.`;
  };

  const chartData = [
    { name: "Pemasukan", amount: monthlyIncome },
    { name: "Pengeluaran", amount: monthlyExpense },
  ];

  const reportMonthIncome = transactions
    .filter((t) => t.type === "income" && t.date.startsWith(reportMonth))
    .reduce((acc, t) => acc + t.amount, 0);
  const reportMonthExpense = transactions
    .filter((t) => t.type === "expense" && t.date.startsWith(reportMonth))
    .reduce((acc, t) => acc + t.amount, 0);
  const reportSavingsRate =
    reportMonthIncome > 0
      ? Math.max(
          0,
          Math.round(
            ((reportMonthIncome - reportMonthExpense) / reportMonthIncome) * 100
          )
        )
      : 0;

  const monthOptions = Array.from({ length: 6 }, (_, i) => {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    return { value: format(d, "yyyy-MM"), label: format(d, "MMMM yyyy") };
  });

  // ── Login Screen ─────────────────────────────────────────────────
  if (!isAuthenticated) {
    return (
      <div data-theme={theme} className="min-h-screen bg-bento-bg flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-sm">
          {/* Logo */}
          <div className="flex flex-col items-center mb-8">
            <div className="w-20 h-20 rounded-3xl flex items-center justify-center text-white font-black text-4xl mb-4"
              style={{ background: T.btnGrad, boxShadow: `0 16px 40px -8px ${isDark ? "rgba(96,165,250,0.4)" : "rgba(22,163,74,0.4)"}` }}>
              Z
            </div>
            <h1 className="text-3xl font-black tracking-tight" style={{ color: T.text }}>Zync Finance</h1>
            <p className="text-sm font-medium mt-1" style={{ color: T.muted }}>Lacak keuangan kamu dengan mudah</p>
            {/* Theme toggle on login */}
            <button onClick={toggleTheme} className="mt-4 text-xs font-bold px-4 py-2 rounded-full border transition-all hover:scale-105"
              style={{ background: T.card2, borderColor: T.border, color: T.muted }}>
              {T.label}
            </button>
          </div>

          <div className="login-card bg-white rounded-3xl shadow-xl border border-bento-border overflow-hidden">
            {/* Mode tabs */}
            <div className="flex border-b border-slate-100">
              <button
                onClick={() => { setLoginMode("password"); setLoginError(""); setSetupError(""); }}
                className={cn("flex-1 py-3.5 text-xs font-black uppercase tracking-widest transition-colors",
                  loginMode === "password" ? "text-bento-primary border-b-2 border-bento-primary" : "text-slate-400")}
              >
                Masuk dengan Akun
              </button>
              <button
                onClick={() => { setLoginMode("gasurl"); setLoginError(""); setSetupError(""); }}
                className={cn("flex-1 py-3.5 text-xs font-black uppercase tracking-widest transition-colors",
                  loginMode === "gasurl" ? "text-bento-primary border-b-2 border-bento-primary" : "text-slate-400")}
              >
                URL GAS
              </button>
            </div>

            <div className="p-7">
              {/* ── Tab: Username/Password ── */}
              {loginMode === "password" && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Username</label>
                    <input
                      type="text"
                      value={loginUser}
                      onChange={(e) => { setLoginUser(e.target.value); setLoginError(""); }}
                      placeholder="username kamu"
                      autoCapitalize="none"
                      autoComplete="username"
                      className="w-full bg-bento-surface rounded-2xl px-5 py-4 text-sm font-medium border border-slate-200 focus:ring-4 focus:ring-bento-primary/10 focus:border-bento-primary/40 outline-none transition-all"
                      required
                      autoFocus
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Password</label>
                    <input
                      type="password"
                      value={loginPass}
                      onChange={(e) => { setLoginPass(e.target.value); setLoginError(""); }}
                      placeholder="••••••••"
                      autoComplete="current-password"
                      className="w-full bg-bento-surface rounded-2xl px-5 py-4 text-sm font-medium border border-slate-200 focus:ring-4 focus:ring-bento-primary/10 focus:border-bento-primary/40 outline-none transition-all"
                      required
                    />
                  </div>
                  {loginError && (
                    <div className="flex items-center gap-2 bg-red-50 border border-red-100 rounded-2xl px-4 py-3">
                      <AlertCircle size={14} className="text-red-500 flex-shrink-0" />
                      <p className="text-xs text-red-700 font-medium">{loginError}</p>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={loginLoading || !loginUser.trim() || !loginPass}
                    className="w-full h-14 bg-bento-primary text-white rounded-2xl font-black text-sm shadow-lg shadow-bento-primary/20 hover:bg-[#4F378B] active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {loginLoading
                      ? <><div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />Masuk...</>
                      : <><Zap size={16} />Masuk</>}
                  </button>
                  <p className="text-center text-xs text-slate-400 pt-1">
                    Hubungi admin untuk mendapatkan akun
                  </p>
                </form>
              )}

              {/* ── Tab: URL GAS langsung (legacy) ── */}
              {loginMode === "gasurl" && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Untuk pemilik akun — paste URL Google Apps Script kamu.
                  </p>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">GAS Web App URL</label>
                    <input
                      type="url"
                      value={setupUrl}
                      onChange={(e) => { setSetupUrl(e.target.value); setSetupError(""); }}
                      onKeyDown={(e) => { if (e.key === "Enter") handleLegacySetup(); }}
                      placeholder="https://script.google.com/macros/s/..."
                      className="w-full bg-bento-surface rounded-2xl px-5 py-4 text-sm font-medium border border-slate-200 focus:ring-4 focus:ring-bento-primary/10 focus:border-bento-primary/40 outline-none transition-all"
                    />
                  </div>
                  {setupError && (
                    <div className="flex items-start gap-2 bg-red-50 border border-red-100 rounded-2xl px-4 py-3">
                      <AlertCircle size={14} className="text-red-500 mt-0.5 flex-shrink-0" />
                      <p className="text-xs text-red-700 font-medium leading-relaxed">{setupError}</p>
                    </div>
                  )}
                  <button
                    onClick={handleLegacySetup}
                    disabled={setupLoading || !setupUrl.trim()}
                    className="w-full h-14 bg-bento-primary text-white rounded-2xl font-black text-sm shadow-lg shadow-bento-primary/20 hover:bg-[#4F378B] active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {setupLoading
                      ? <><div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />Menghubungkan...</>
                      : <><Zap size={16} />Hubungkan</>}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Skeleton pulse component ─────────────────────────────────
  const Sk = ({ className }: { className: string }) => (
    <div className={`animate-pulse rounded-xl bg-slate-200 ${className}`}
      style={isDark ? { backgroundColor: "#1E2D45" } : {}} />
  );

  if (isLoading)
    return (
      <div data-theme={theme} className="min-h-screen bg-bento-bg p-4 md:p-8">
        {/* Header skeleton */}
        <div className="flex justify-between items-center mb-8 max-w-7xl mx-auto">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl animate-pulse" style={{ background: T.btnGrad, opacity: 0.6 }} />
            <div className="space-y-2">
              <Sk className="h-4 w-28" />
              <Sk className="h-3 w-40" />
            </div>
          </div>
          <div className="flex gap-2">
            <Sk className="h-9 w-9 rounded-2xl" />
            <Sk className="h-9 w-9 rounded-2xl" />
          </div>
        </div>
        {/* Cards skeleton */}
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-8 space-y-4">
            <Sk className="h-36 w-full" />
            <Sk className="h-24 w-full" />
            <Sk className="h-48 w-full" />
          </div>
          <div className="md:col-span-4 space-y-4">
            <Sk className="h-52 w-full" />
            <Sk className="h-36 w-full" />
          </div>
        </div>
        {/* Loading label */}
        <p className="text-center mt-8 text-xs font-bold animate-pulse" style={{ color: T.muted }}>
          Memuat data...
        </p>
      </div>
    );

  return (
    <div data-theme={theme} className="min-h-screen bg-bento-bg text-bento-text font-sans antialiased p-4 md:p-8 flex flex-col items-center">
      {/* Top progress bar — muncul saat refetch setelah mutasi */}
      {isRefetching && (
        <div className="fixed top-0 left-0 right-0 z-[9999] h-0.5">
          <div className="h-full bg-bento-primary animate-[progress_1.5s_ease-in-out_infinite]"
            style={{ background: T.btnGrad }} />
        </div>
      )}
      <div className="w-full max-w-7xl">
        {/* ── Header ── */}
        <header className="flex justify-between items-center mb-6 md:mb-8 gap-2">
          {/* Left — logo + greeting */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 md:w-12 md:h-12 bg-bento-primary rounded-2xl flex items-center justify-center text-white font-bold text-xl md:text-2xl shadow-lg shadow-bento-primary/20 flex-shrink-0">
              Z
            </div>
            <div className="min-w-0">
              <h1 className="text-base md:text-xl font-black tracking-tight text-slate-900 leading-tight">
                Zync Finance
              </h1>
              <p
                className="text-[11px] text-slate-500 font-medium mt-0.5 leading-relaxed transition-opacity duration-400 truncate max-w-[180px] md:max-w-none"
                style={{ opacity: greetingVisible ? 1 : 0 }}
              >
                {greetings[greetingIndex] ?? greetings[0]}
              </p>
            </div>
          </div>

          {/* Right — date + theme toggle + avatar + logout */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Date — hidden on small mobile */}
            <div className="hidden sm:flex items-center gap-2 bg-bento-surface px-3 py-2 rounded-2xl border border-bento-accent/20">
              <Calendar size={13} className="text-bento-primary opacity-70 flex-shrink-0" />
              <div>
                <p className="text-[11px] font-black text-slate-700 tabular-nums whitespace-nowrap">
                  {currentTime.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}
                </p>
                <p className="hidden md:block text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                  {currentTime.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} WIB
                </p>
              </div>
            </div>
            {/* Theme Toggle — visible on all sizes */}
            <button
              onClick={toggleTheme}
              title={`Switch ke ${T.label}`}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-2xl border font-bold text-xs transition-all hover:scale-105 active:scale-95"
              style={{ background: T.card2, borderColor: T.border, color: T.muted }}
            >
              <div className="relative w-8 h-4 rounded-full flex-shrink-0" style={{ background: isDark ? "#60A5FA" : "#16A34A" }}>
                <div className="absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all duration-300"
                  style={{ left: isDark ? "2px" : "18px" }} />
              </div>
              <span className="hidden sm:inline">{T.label}</span>
            </button>
            {/* Avatar pill — desktop only */}
            <div className="hidden md:flex items-center gap-2 px-4 py-2.5 rounded-2xl border glass"
              style={{ background: isDark ? "rgba(96,165,250,0.1)" : "rgba(22,163,74,0.08)", borderColor: T.border }}>
              <div className="w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0"
                style={{ background: T.btnGrad }}>
                <span className="text-white font-black text-[11px]">Z</span>
              </div>
              <span className="font-black text-bento-primary text-sm tracking-tight">{userName}</span>
            </div>
            {/* Tombol Keluar */}
            {GAS_URL && (
              <button
                onClick={handleLogout}
                title="Keluar dari akun"
                className="p-2 rounded-2xl border border-transparent hover:text-red-400 hover:bg-red-50 hover:border-red-100 transition-all"
                style={{ color: T.muted }}
              >
                <ArrowRightLeft size={15} />
              </button>
            )}
          </div>
        </header>

        {/* ═══════════════════════════════════════════════ HOME ══ */}
        {activeTab === "home" && (
          <main className="grid grid-cols-1 md:grid-cols-12 gap-6 pb-32">
            {/* Balance Card — Gradient Hero */}
            <section className="md:col-span-4 rounded-3xl p-5 lg:p-8 flex flex-col justify-between relative overflow-hidden group min-h-[220px]"
              style={{ background: T.heroGrad, border: `1px solid ${T.heroBorder}`, boxShadow: `0 20px 40px -10px ${isDark ? "rgba(0,0,0,0.5)" : "rgba(22,163,74,0.3)"}` }}>
              {/* Decorative orbs */}
              <div className="absolute -top-16 -right-16 w-48 h-48 rounded-full pointer-events-none"
                style={{ background: `radial-gradient(circle, ${T.heroGlow} 0%, transparent 70%)` }} />
              <div className="absolute -bottom-10 -left-10 w-40 h-40 rounded-full pointer-events-none"
                style={{ background: `radial-gradient(circle, ${isDark ? "rgba(167,139,250,0.1)" : "rgba(255,255,255,0.08)"} 0%, transparent 70%)` }} />
              {/* Watermark icon */}
              <div className="absolute -bottom-4 -right-4 opacity-5 group-hover:opacity-10 transition-opacity pointer-events-none rotate-12">
                <WalletIcon size={180} color="white" />
              </div>
              <div className="relative z-10">
                <p className="text-white/70 text-[10px] font-bold uppercase tracking-widest mb-2">Total Saldo</p>
                <h2 className="text-3xl font-black leading-tight text-white">
                  <span className="text-xl font-bold opacity-60">Rp </span>
                  <span className="tabular-nums">{totalBalance.toLocaleString("id-ID")}</span>
                </h2>
                <p className="text-white/60 text-xs font-semibold mt-1">
                  Savings rate bulan ini: <strong className="text-white">{savingsRate}%</strong>
                </p>
              </div>
              <div className="flex gap-3 mt-5 relative z-10">
                <div className="flex-1 min-w-0 rounded-2xl p-3.5 glass-card">
                  <p className="text-[9px] font-black uppercase tracking-widest text-white/60 mb-1">Income</p>
                  <p className="text-sm font-black text-white tabular-nums truncate">+{fmtRp(monthlyIncome)}</p>
                </div>
                <div className="flex-1 min-w-0 rounded-2xl p-3.5 glass-card">
                  <p className="text-[9px] font-black uppercase tracking-widest text-white/60 mb-1">Expense</p>
                  <p className="text-sm font-black text-white tabular-nums truncate">-{fmtRp(monthlyExpense)}</p>
                </div>
              </div>
            </section>

            {/* Quick Add */}
            <section className="md:col-span-8 bg-white rounded-2xl p-4 sm:p-5 lg:p-8 border border-bento-border shadow-sm flex flex-col">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-lg sm:text-xl flex items-center gap-2">
                  <span className="bg-bento-surface p-2 rounded-xl text-bento-primary shadow-inner">
                    <Zap size={16} />
                  </span>
                  Quick Add
                </h3>
                <span className="text-[10px] font-black text-slate-400 bg-slate-50 border border-slate-100 px-2.5 py-1 rounded-full uppercase tracking-widest hidden sm:inline-block">
                  Instan · Offline
                </span>
              </div>

              {/* Input row */}
              <div className="flex gap-2 sm:gap-3">
                <input
                  value={quickInput}
                  onChange={(e) => setQuickInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") handleQuickInputSubmit(); }}
                  className="flex-1 min-w-0 bg-bento-surface rounded-2xl px-4 sm:px-5 py-4 text-sm sm:text-base font-medium border-none focus:ring-4 focus:ring-bento-primary/5 text-bento-text placeholder:text-slate-400/60 transition-all shadow-inner"
                  placeholder="makan siang 35rb · bensin 50k · gaji 5jt..."
                />
                <button
                  onClick={handleQuickInputSubmit}
                  disabled={!quickInput.trim()}
                  className="flex-shrink-0 bg-[#6750A4] text-white px-4 sm:px-6 py-4 rounded-2xl font-bold text-sm shadow-lg shadow-bento-primary/20 hover:bg-[#4F378B] active:scale-95 transition-all disabled:opacity-40 flex items-center gap-2 whitespace-nowrap"
                >
                  <span className="hidden xs:inline">Catat</span>
                  <span className="xs:hidden"><ArrowRight size={18} /></span>
                  <ArrowRight size={15} className="hidden xs:inline" />
                </button>
              </div>

              {/* Live parse preview */}
              {livePreview && livePreview.amount > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-3 flex flex-wrap items-center gap-2 px-1"
                >
                  <span className={cn(
                    "text-[11px] font-black px-3 py-1.5 rounded-full uppercase tracking-widest",
                    livePreview.type === "expense"
                      ? "bg-red-50 text-red-600"
                      : "bg-emerald-50 text-emerald-600"
                  )}>
                    {livePreview.type === "expense" ? "Pengeluaran" : "Pemasukan"}
                  </span>
                  <span className="text-sm font-black text-slate-800 tabular-nums">
                    Rp {livePreview.amount.toLocaleString("id-ID")}
                  </span>
                  <span className="text-[11px] font-bold text-slate-400">
                    • {livePreview.categoryName}
                  </span>
                  {livePreview.description && (
                    <span className="text-[11px] font-bold text-slate-400">
                      • "{livePreview.description}"
                    </span>
                  )}
                </motion.div>
              )}

              {/* Recent history chips */}
              {quickHistory.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2 items-center">
                  <Clock size={12} className="text-slate-300 flex-shrink-0" />
                  {quickHistory.map((h, i) => (
                    <button
                      key={i}
                      onClick={() => setQuickInput(h)}
                      className="text-[11px] font-bold bg-slate-50 text-slate-500 border border-slate-100 px-3 py-1.5 rounded-full hover:bg-bento-surface hover:text-bento-primary hover:border-bento-accent/30 transition-colors"
                    >
                      {h}
                    </button>
                  ))}
                </div>
              )}

              {/* Usage hint */}
              {!quickInput && quickHistory.length === 0 && (
                <p className="mt-4 text-[11px] font-bold text-slate-400 leading-relaxed">
                  Contoh: <span className="text-bento-primary">nasi padang 25rb</span> · <span className="text-bento-primary">bensin 50k</span> · <span className="text-bento-primary">gaji 5jt</span> · <span className="text-bento-primary">grab 35000</span>
                </p>
              )}
            </section>

            {/* ── Financial Health Widget ── */}
            <section className="md:col-span-12 rounded-2xl p-5 border hover-lift"
              style={{ background: T.card2, borderColor: T.border, boxShadow: isDark ? "0 4px 24px rgba(0,0,0,0.3)" : "0 2px 12px rgba(0,0,0,0.06)" }}>
              <div className="flex flex-wrap justify-between items-center gap-4">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest mb-1" style={{ color: T.muted }}>Financial Health</p>
                  <p className="text-lg font-black" style={{ color: isDark ? "#F0F4FF" : T.text }}>
                    {savingsRate >= 30 ? "Excellent 🏆" : savingsRate >= 20 ? "Good 👍" : savingsRate >= 10 ? "Fair 📊" : "Perlu Perbaikan ⚠️"}
                  </p>
                </div>
                <div className="flex gap-6 flex-wrap">
                  {[
                    { label: "Savings Rate", value: `${savingsRate}%`, color: T.success },
                    { label: "Pemasukan",    value: `Rp ${(monthlyIncome/1000000).toFixed(1)}jt`,  color: T.success },
                    { label: "Pengeluaran",  value: `Rp ${(monthlyExpense/1000000).toFixed(1)}jt`, color: T.danger  },
                    { label: "Net Cashflow", value: `Rp ${((monthlyIncome - monthlyExpense)/1000000).toFixed(1)}jt`,
                      color: monthlyIncome >= monthlyExpense ? T.success : T.danger },
                  ].map((m, i) => (
                    <div key={i} className="text-center min-w-[70px]">
                      <p className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: T.muted }}>{m.label}</p>
                      <p className="text-base font-black tabular-nums" style={{ color: m.color,
                        textShadow: isDark ? `0 0 12px ${m.color}60` : "none" }}>{m.value}</p>
                    </div>
                  ))}
                </div>
                {/* Donut ring */}
                <div className="relative w-14 h-14 flex-shrink-0">
                  <svg viewBox="0 0 36 36" className="w-14 h-14 -rotate-90">
                    <circle cx="18" cy="18" r="14" fill="none" stroke={isDark ? "#1E2D45" : "#E2E8F0"} strokeWidth="3.5" />
                    <circle cx="18" cy="18" r="14" fill="none" stroke={T.success} strokeWidth="3.5"
                      strokeDasharray={`${Math.min(savingsRate, 100) * 0.88} 88`}
                      strokeLinecap="round"
                      style={{ filter: isDark ? `drop-shadow(0 0 4px ${T.success})` : "none" }} />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-[11px] font-black" style={{ color: T.success }}>{savingsRate}%</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Wallets & Goals */}
            <section className="md:col-span-4 md:row-span-4 rounded-2xl p-5 lg:p-7 border flex flex-col overflow-hidden"
              style={{ background: T.cardBg, borderColor: T.border, boxShadow: isDark ? "0 4px 24px rgba(0,0,0,0.3)" : "0 2px 12px rgba(0,0,0,0.06)" }}>
              <div className="flex justify-between items-center mb-5">
                <h3 className="font-bold text-lg text-bento-text">
                  Wallets & Accounts
                </h3>
                <button
                  onClick={() => setActiveTab("wallets")}
                  className="p-2 hover:bg-slate-50 rounded-xl transition-colors"
                >
                  <MoreVertical size={18} className="text-slate-400" />
                </button>
              </div>
              <div className="space-y-2">
                {wallets.map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center gap-3 p-3.5 hover:bg-bento-bg rounded-[1.5rem] transition-colors"
                  >
                    <div
                      className="w-10 h-10 rounded-2xl flex items-center justify-center shadow-inner border border-white flex-shrink-0"
                      style={{
                        backgroundColor: `${w.color}20`,
                        color: w.color,
                      }}
                    >
                      {w.icon === "Wallet" ? (
                        <WalletIcon size={17} />
                      ) : (
                        <CreditCard size={17} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-slate-800 truncate">
                        {w.name}
                      </p>
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                        {w.type}
                      </p>
                    </div>
                    <p className="text-sm font-black text-slate-900 tabular-nums flex-shrink-0">
                      {fmtRp(w.balance)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="pt-5 mt-5 border-t border-slate-100">
                <h3 className="font-bold text-base mb-4 flex items-center gap-2">
                  <Target size={17} className="text-indigo-600" />
                  Savings Goals
                </h3>
                <div className="space-y-4">
                  {goals.map((g) => (
                    <div key={g.id} className="flex flex-col gap-1.5">
                      <div className="flex justify-between text-xs font-black uppercase tracking-widest text-slate-500">
                        <p className="truncate flex-1 mr-2">{g.name}</p>
                        <p className="text-bento-primary flex-shrink-0">
                          {Math.min(
                            100,
                            (g.current_amount / g.target_amount) * 100
                          ).toFixed(0)}
                          %
                        </p>
                      </div>
                      <div className="w-full h-2.5 bg-bento-surface rounded-full overflow-hidden border border-white">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{
                            width: `${Math.min(100, (g.current_amount / g.target_amount) * 100)}%`,
                          }}
                          className="h-full rounded-full"
                          style={{ backgroundColor: g.color }}
                        />
                      </div>
                    </div>
                  ))}
                  {goals.length === 0 && (
                    <div className="p-5 bg-bento-surface rounded-3xl border border-dashed border-bento-accent/30 text-center">
                      <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">
                        Belum ada target
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Recent Activity & Upcoming Bills */}
            <section className="md:col-span-4 md:row-span-4 bg-white rounded-2xl p-5 lg:p-7 border border-bento-border shadow-sm flex flex-col">
              <div className="flex justify-between items-center mb-5">
                <h3 className="font-bold text-lg">Recent Activity</h3>
                <button
                  onClick={() => setActiveTab("transactions")}
                  className="text-bento-primary text-[10px] font-black uppercase tracking-widest hover:underline"
                >
                  View All
                </button>
              </div>
              <div className="space-y-4 flex-1 overflow-y-auto pr-1 custom-scrollbar min-h-[180px]">
                {transactions.slice(0, 10).map((t) => {
                  const IconComp =
                    ICON_MAP[t.category_icon || "Utensils"] || Utensils;
                  return (
                    <div key={t.id} className="flex justify-between items-start">
                      <div className="flex gap-3 flex-1 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-bento-surface flex items-center justify-center text-slate-500 flex-shrink-0">
                          <IconComp size={14} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-800 truncate">
                            {t.description}
                          </p>
                          <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                            {t.category_name || "—"} • {t.wallet_name || "—"}
                          </p>
                        </div>
                      </div>
                      <p
                        className={cn(
                          "text-sm font-black tabular-nums flex-shrink-0 ml-2",
                          t.type === "expense"
                            ? "text-red-500"
                            : "text-emerald-600"
                        )}
                      >
                        {t.type === "expense" ? "-" : "+"}
                        {fmtRp(t.amount)}
                      </p>
                    </div>
                  );
                })}
                {transactions.length === 0 && (
                  <div className="text-center py-6">
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">
                      Belum ada transaksi
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-5 pt-5 border-t border-slate-100">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="font-bold text-base">Upcoming Bills</h3>
                  <span className="bg-red-50 text-red-600 text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest">
                    {
                      recurringBills.filter(
                        (b) => b.last_processed_month !== currentMonthStr
                      ).length
                    }{" "}
                    Due
                  </span>
                </div>
                <div className="space-y-2.5 max-h-[200px] overflow-y-auto pr-1 custom-scrollbar">
                  {recurringBills
                    .filter((b) => b.last_processed_month !== currentMonthStr)
                    .sort((a, b) => a.due_date - b.due_date)
                    .map((bill) => (
                      <div
                        key={bill.id}
                        className="p-3.5 rounded-3xl border bg-bento-surface border-bento-accent/10 flex items-center gap-3"
                      >
                        <div className="w-8 h-8 bg-white rounded-xl shadow-sm flex items-center justify-center text-slate-400 flex-shrink-0">
                          <CreditCard size={15} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-black text-slate-800 truncate">{bill.name}</p>
                          <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                            Tgl {bill.due_date}
                          </p>
                        </div>
                        <p className="text-sm font-black text-slate-900 tabular-nums flex-shrink-0">
                          {fmtRp(bill.amount)}
                        </p>
                      </div>
                    ))}
                  {recurringBills.filter((b) => b.last_processed_month !== currentMonthStr).length === 0 && (
                    <div className="flex items-center gap-2 p-3 rounded-2xl bg-emerald-50">
                      <CheckCircle2 size={14} className="text-emerald-500 flex-shrink-0" />
                      <p className="text-xs font-bold text-emerald-700">Semua tagihan bulan ini sudah selesai!</p>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Visual Insights */}
            <section className="md:col-span-4 md:row-span-4 bg-bento-text rounded-2xl p-5 lg:p-7 text-white flex flex-col shadow-2xl shadow-slate-900/20 overflow-hidden">
              <div className="flex justify-between items-center mb-5">
                <h3 className="font-bold text-lg text-white/90">
                  Visual Insights
                </h3>
                <PieChartIcon
                  size={20}
                  className="text-bento-accent opacity-50"
                />
              </div>
              <div className="flex-1 flex flex-col">
                <div style={{ height: 220 }}>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart
                      data={chartData}
                      margin={{ top: 5, right: 5, bottom: 5, left: 5 }}
                    >
                      <XAxis
                        dataKey="name"
                        tick={{
                          fill: "#D0BCFF",
                          fontSize: 10,
                          fontWeight: 700,
                        }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Bar
                        dataKey="amount"
                        radius={[10, 10, 10, 10]}
                        maxBarSize={55}
                      >
                        {chartData.map((_, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={index === 0 ? "#D0BCFF" : "#6750A4"}
                          />
                        ))}
                      </Bar>
                      <Tooltip
                        cursor={{ fill: "rgba(255,255,255,0.05)" }}
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            return (
                              <div className="bg-white/90 backdrop-blur-md p-3 border border-slate-100 rounded-2xl shadow-xl text-xs font-black text-slate-800">
                                Rp{" "}
                                {Number(payload[0].value).toLocaleString(
                                  "id-ID"
                                )}
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-2 gap-3 mt-4">
                  <div className="bg-white/5 p-4 rounded-3xl border border-white/5">
                    <p className="text-[10px] font-black text-white/40 uppercase tracking-widest mb-1">
                      Savings Rate
                    </p>
                    <p
                      className={cn(
                        "text-2xl font-black tabular-nums",
                        savingsRate >= 20
                          ? "text-bento-accent"
                          : savingsRate >= 10
                            ? "text-yellow-400"
                            : "text-red-400"
                      )}
                    >
                      {savingsRate}%
                    </p>
                  </div>
                  <div className="bg-white/5 p-4 rounded-3xl border border-white/5">
                    <p className="text-[10px] font-black text-white/40 uppercase tracking-widest mb-1">
                      Hari Aktif
                    </p>
                    <p className="text-2xl font-black text-bento-accent tabular-nums">
                      {activeTransactionDays}
                    </p>
                  </div>
                </div>
                <div className="mt-4 bg-bento-primary/30 p-4 rounded-xl border border-bento-primary/40">
                  <p className="text-xs font-medium text-purple-100/90 leading-relaxed text-center">
                    {getInsightQuote()}
                  </p>
                </div>
              </div>
            </section>
          </main>
        )}

        {/* ═══════════════════════════════════════ TRANSACTIONS ══ */}
        {activeTab === "transactions" && (
          <main className="w-full py-4 pb-32">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">

              {/* Header + Filters */}
              <div className="flex flex-col gap-3 px-4">
                <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-bento-border shadow-sm">
                  <div>
                    <h3 className="text-xl font-black">Riwayat</h3>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">3 bulan terakhir</p>
                  </div>
                  <span className="text-xs font-bold text-slate-400 tabular-nums">{filteredTransactions.length} transaksi</span>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                  {([ ["all","Semua"], ["this_month","Bulan Ini"], ["recurring","Tagihan"] ] as const).map(([val, label]) => (
                    <button key={val} onClick={() => setTransactionFilter(val)}
                      className={cn("text-[10px] font-black px-4 py-2 rounded-full uppercase tracking-widest whitespace-nowrap transition-all",
                        transactionFilter === val ? "bg-bento-primary text-white" : "bg-white text-slate-400 border border-slate-100"
                      )}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* ── Tagihan Tab ── */}
              {transactionFilter === "recurring" ? (
                <div className="space-y-3 px-4 max-w-2xl">
                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3 space-y-2">
                    {([
                      [<CheckCircle2 size={13} className="text-emerald-500 mt-0.5 flex-shrink-0" />, <><span className="text-slate-800">Bayar</span> → masuk ke Riwayat + hilang bulan ini</>],
                      [<X size={13} className="text-slate-400 mt-0.5 flex-shrink-0" />, <><span className="text-slate-800">Abaikan</span> → hilang bulan ini, tidak masuk riwayat</>],
                      [<Calendar size={13} className="text-bento-primary mt-0.5 flex-shrink-0" />, "Bulan baru → semua tagihan muncul kembali otomatis"],
                    ] as [React.ReactNode, React.ReactNode][]).map(([icon, text], i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-slate-500 font-bold">{icon}<span>{text}</span></div>
                    ))}
                  </div>
                  {recurringBills.length === 0 && (
                    <div className="text-center py-10 bg-white rounded-xl border border-bento-border">
                      <p className="text-slate-400 font-bold text-sm">Belum ada tagihan rutin</p>
                      <button onClick={() => setShowAddModal("bill")} className="mt-3 text-xs font-black text-bento-primary">+ Tambah Tagihan</button>
                    </div>
                  )}
                  {recurringBills.filter(b => b.last_processed_month !== currentMonthStr).sort((a,b) => a.due_date - b.due_date).map(bill => {
                    const isOverdue = bill.due_date < new Date().getDate();
                    return (
                      <div key={bill.id} className={cn("bg-white p-4 rounded-xl flex items-center gap-3 border shadow-sm", isOverdue ? "border-red-100" : "border-slate-100")}>
                        <div className={cn("h-10 w-10 rounded-xl flex items-center justify-center text-white flex-shrink-0", isOverdue ? "bg-red-400" : "bg-amber-400")}>
                          <CreditCard size={16} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-black text-slate-800 text-sm truncate">{bill.name}</p>
                          <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Tgl {bill.due_date}{isOverdue ? " · ⚠ Lewat" : ""}</p>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-sm font-black text-slate-800 tabular-nums whitespace-nowrap">Rp {fmtRp(bill.amount)}</p>
                          <div className="flex gap-1 mt-1 justify-end">
                            <button onClick={() => openPayConfirm(bill)} disabled={loadingId === `pay-${bill.id}` || loadingId === `dismiss-${bill.id}`}
                              className="text-[10px] font-black text-white bg-[#6750A4] px-2.5 py-1 rounded-full hover:bg-[#4F378B] disabled:opacity-60 flex items-center gap-1">
                              {loadingId === `pay-${bill.id}` ? <div className="h-3 w-3 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Bayar"}
                            </button>
                            <button onClick={() => handleDismissBill(bill)} disabled={loadingId === `pay-${bill.id}` || loadingId === `dismiss-${bill.id}`}
                              className="text-[10px] font-black text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full hover:bg-slate-200 disabled:opacity-60 flex items-center gap-1">
                              {loadingId === `dismiss-${bill.id}` ? <div className="h-3 w-3 border-2 border-slate-400/30 border-t-slate-500 rounded-full animate-spin" /> : "Abaikan"}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {recurringBills.filter(b => b.last_processed_month === currentMonthStr).length > 0 && (
                    <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3 flex items-center gap-3">
                      <CheckCircle2 size={14} className="text-emerald-500 flex-shrink-0" />
                      <p className="text-xs font-bold text-emerald-700">
                        {recurringBills.filter(b => b.last_processed_month === currentMonthStr).length} tagihan sudah dibayar/diabaikan — muncul kembali bulan depan.
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* ── Mobile: Compact list ── */}
                  <div className="block lg:hidden space-y-2 px-3">
                    {filteredTransactions.length === 0 && (
                      <div className="text-center py-10 bg-white rounded-xl border border-bento-border">
                        <p className="text-slate-400 font-bold text-sm">Belum ada transaksi</p>
                      </div>
                    )}
                    {filteredTransactions.map((t) => (
                      <div key={t.id} className="bg-white p-3 rounded-xl flex items-center gap-3 border border-slate-100 shadow-sm">
                        <div className={cn("h-9 w-9 rounded-xl flex items-center justify-center flex-shrink-0",
                          t.type === "expense" ? "bg-red-50 text-red-400" : "bg-emerald-50 text-emerald-500")}>
                          {t.is_recurring ? <Zap size={14} /> : <CreditCard size={14} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-slate-800 text-sm truncate leading-tight">{t.description || "Tanpa Deskripsi"}</p>
                          <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                            {t.date}{t.category_name ? ` · ${t.category_name}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <p className={cn("text-sm font-black tabular-nums whitespace-nowrap", t.type === "expense" ? "text-red-500" : "text-emerald-600")}>
                            {t.type === "expense" ? "-" : "+"}Rp {fmtRp(t.amount)}
                          </p>
                          <button onClick={() => openEditTransaction(t)} className="p-1 rounded-lg hover:bg-indigo-50 text-indigo-300 hover:text-indigo-500"><Pencil size={12} /></button>
                          <button onClick={() => handleDeleteTransaction(t.id)} disabled={loadingId === t.id} className="p-1 rounded-lg hover:bg-red-50 text-slate-300 hover:text-red-400">
                            {loadingId === t.id ? <div className="h-3 w-3 border-2 border-slate-200 border-t-red-400 rounded-full animate-spin" /> : <Trash2 size={12} />}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* ── Desktop: Cash Flow Timeline + sidebar list ── */}
                  <div className="hidden lg:flex gap-5 px-4">
                    {/* Timeline Chart */}
                    <div className="flex-1 bg-white rounded-2xl border border-bento-border shadow-sm p-6">
                      {transactionFilter === "all" ? (
                        <>
                          <div className="mb-5">
                            <h4 className="font-black text-lg">Ringkasan per Bulan</h4>
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Pemasukan vs Pengeluaran · 3 Bulan Terakhir</p>
                          </div>
                          {monthlyChartData.length > 0 ? (
                            <div style={{ width: "99%", minHeight: "350px" }}>
                              <ResponsiveContainer width="100%" height={350}>
                                <BarChart data={monthlyChartData} barGap={4} barCategoryGap="35%">
                                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                                  <XAxis dataKey="label" tick={{ fontSize: 12, fontWeight: 700, fill: "#94a3b8" }} tickLine={false} axisLine={false} />
                                  <YAxis tick={{ fontSize: 10, fontWeight: 700, fill: "#94a3b8" }} tickLine={false} axisLine={false} width={56}
                                    tickFormatter={(v: number) => v >= 1_000_000 ? `${(v/1_000_000).toFixed(1)}jt` : v >= 1_000 ? `${(v/1_000).toFixed(0)}rb` : String(v)} />
                                  <Tooltip
                                    content={({ active, payload, label: lbl }: any) => {
                                      if (!active || !payload?.length) return null;
                                      return (
                                        <div className="bg-white rounded-2xl shadow-xl border border-slate-100 p-4 min-w-[180px]">
                                          <p className="font-black text-slate-700 text-sm mb-3">{lbl}</p>
                                          {payload.map((p: any) => (
                                            <div key={p.name} className="flex justify-between gap-4 text-xs mb-1">
                                              <span className="font-bold" style={{ color: p.fill }}>{p.name}</span>
                                              <span className="font-black tabular-nums text-slate-700">Rp {Number(p.value).toLocaleString("id-ID")}</span>
                                            </div>
                                          ))}
                                          <div className="mt-2 pt-2 border-t border-slate-100 flex justify-between text-xs">
                                            <span className="font-bold text-slate-400">Net</span>
                                            <span className={cn("font-black tabular-nums", (payload[0]?.value - payload[1]?.value) >= 0 ? "text-emerald-600" : "text-red-500")}>
                                              {(payload[0]?.value - payload[1]?.value) >= 0 ? "+" : ""}Rp {Math.abs(payload[0]?.value - payload[1]?.value).toLocaleString("id-ID")}
                                            </span>
                                          </div>
                                        </div>
                                      );
                                    }}
                                  />
                                  <Bar dataKey="income" name="Pemasukan" fill="#10b981" radius={[6,6,0,0]} maxBarSize={60} />
                                  <Bar dataKey="expense" name="Pengeluaran" fill="#ef4444" radius={[6,6,0,0]} maxBarSize={60} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          ) : (
                            <div className="h-[350px] grid place-items-center">
                              <p className="text-slate-400 font-bold text-sm">Belum ada transaksi</p>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <div className="mb-5">
                            <h4 className="font-black text-lg">Cash Flow Timeline</h4>
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Pemasukan vs Pengeluaran per hari · {format(new Date(), "MMMM yyyy")}</p>
                          </div>
                          {dailyChartData.length > 0 ? (
                            <div style={{ width: "99%", minHeight: "350px" }}>
                              <ResponsiveContainer width="100%" height={350}>
                                <BarChart data={dailyChartData} barGap={2} barCategoryGap="30%">
                                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                                  <XAxis dataKey="label" tick={{ fontSize: 11, fontWeight: 700, fill: "#94a3b8" }} tickLine={false} axisLine={false} />
                                  <YAxis tick={{ fontSize: 10, fontWeight: 700, fill: "#94a3b8" }} tickLine={false} axisLine={false} width={56}
                                    tickFormatter={(v: number) => v >= 1_000_000 ? `${(v/1_000_000).toFixed(1)}jt` : v >= 1_000 ? `${(v/1_000).toFixed(0)}rb` : String(v)} />
                                  <Tooltip
                                    content={({ active, payload, label: lbl }: any) => {
                                      if (!active || !payload?.length) return null;
                                      const dayStr = `${currentMonthStr}-${String(lbl).padStart(2, "0")}`;
                                      const dayTxs = filteredTransactions.filter(t => t.date === dayStr);
                                      return (
                                        <div className="bg-white rounded-2xl shadow-xl border border-slate-100 p-4 max-w-[260px]">
                                          <p className="font-black text-slate-700 text-sm mb-2">Tgl {lbl} {format(new Date(), "MMMM")}</p>
                                          <div className="space-y-1 max-h-44 overflow-y-auto">
                                            {dayTxs.map(t => (
                                              <div key={t.id} className="flex justify-between gap-3 text-xs">
                                                <span className="text-slate-600 truncate">{t.description || "—"}</span>
                                                <span className={cn("font-black tabular-nums whitespace-nowrap flex-shrink-0", t.type === "expense" ? "text-red-500" : "text-emerald-500")}>
                                                  {t.type === "expense" ? "-" : "+"}Rp {fmtRp(t.amount)}
                                                </span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      );
                                    }}
                                  />
                                  <Bar dataKey="income" name="Pemasukan" fill="#10b981" radius={[4,4,0,0]} />
                                  <Bar dataKey="expense" name="Pengeluaran" fill="#ef4444" radius={[4,4,0,0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          ) : (
                            <div className="h-[350px] grid place-items-center">
                              <p className="text-slate-400 font-bold text-sm">Belum ada transaksi bulan ini</p>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {/* Transaction Sidebar */}
                    <div className="w-80 space-y-2 max-h-[500px] overflow-y-auto pr-1 custom-scrollbar flex-shrink-0">
                      {filteredTransactions.length === 0 && (
                        <div className="text-center py-10 bg-white rounded-xl border border-bento-border">
                          <p className="text-slate-400 font-bold text-sm">Belum ada transaksi</p>
                        </div>
                      )}
                      {filteredTransactions.map((t) => (
                        <div key={t.id} className="bg-white p-3 rounded-xl flex items-center gap-3 border border-slate-100 shadow-sm">
                          <div className={cn("h-8 w-8 rounded-lg flex items-center justify-center flex-shrink-0",
                            t.type === "expense" ? "bg-red-50 text-red-400" : "bg-emerald-50 text-emerald-500")}>
                            {t.is_recurring ? <Zap size={13} /> : <CreditCard size={13} />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-bold text-slate-800 text-xs truncate">{t.description || "—"}</p>
                            <p className="text-[8px] font-bold text-slate-400 uppercase">{t.date}</p>
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <p className={cn("text-xs font-black tabular-nums whitespace-nowrap", t.type === "expense" ? "text-red-500" : "text-emerald-600")}>
                              {t.type === "expense" ? "-" : "+"}Rp {fmtRp(t.amount)}
                            </p>
                            <button onClick={() => openEditTransaction(t)} className="p-1 rounded hover:bg-indigo-50 text-indigo-200 hover:text-indigo-400"><Pencil size={11} /></button>
                            <button onClick={() => handleDeleteTransaction(t.id)} disabled={loadingId === t.id} className="p-1 rounded hover:bg-red-50 text-slate-200 hover:text-red-400">
                              {loadingId === t.id ? <div className="h-2.5 w-2.5 border border-slate-200 border-t-red-400 rounded-full animate-spin" /> : <Trash2 size={11} />}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          </main>
        )}

        {/* ════════════════════════════════════════════ WALLETS ══ */}
        {activeTab === "wallets" && (
          <main className="w-full py-4 pb-32">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-6"
            >
              {/* Header */}
              <div className="flex justify-between items-center px-4">
                <h3 className="text-2xl font-black">Dompet Saya</h3>
                <div className="flex gap-2">
                  <button
                    onClick={() => setShowAddModal("transfer")}
                    className="flex items-center gap-2 bg-indigo-50 text-indigo-600 px-4 py-2 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-indigo-100 transition-colors shadow-sm"
                  >
                    <ArrowRightLeft size={13} />
                    Transfer
                  </button>
                  <button
                    onClick={() => setShowAddModal("wallet")}
                    className="flex items-center gap-2 bg-bento-primary text-white px-4 py-2 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-[#4F378B] transition-colors shadow-sm"
                  >
                    <Plus size={13} />
                    Tambah
                  </button>
                </div>
              </div>

              {/* Horizontal scroll cards */}
              <div className="flex gap-4 overflow-x-auto pb-4 px-4 no-scrollbar">
                {wallets.map((w) => {
                  const walletTxs = transactions.filter((t) => t.wallet_id === w.id);
                  return (
                    <div
                      key={w.id}
                      className="flex-shrink-0 w-72 bg-white rounded-2xl p-5 border border-bento-border shadow-sm flex flex-col"
                    >
                      {/* Card header */}
                      <div className="flex items-center justify-between mb-5">
                        <div className="flex items-center gap-3">
                          <div
                            className="w-12 h-12 rounded-2xl grid place-items-center shadow-inner flex-shrink-0"
                            style={{ backgroundColor: `${w.color}20`, color: w.color }}
                          >
                            {w.icon === "Wallet" ? <WalletIcon size={22} /> : <CreditCard size={22} />}
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-black text-sm text-slate-800 truncate">{w.name}</h4>
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">{w.type}</p>
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <button
                            onClick={() => openEditWallet(w)}
                            className="p-1.5 text-slate-300 hover:text-bento-primary hover:bg-bento-surface rounded-xl transition-colors flex-shrink-0"
                            title="Ubah dompet"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            onClick={() => handleDeleteWallet(w.id)}
                            className="p-1.5 text-slate-300 hover:text-red-400 hover:bg-red-50 rounded-xl transition-colors flex-shrink-0"
                            title="Hapus dompet"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {/* Balance — whitespace-nowrap agar Rp tidak terpisah */}
                      <div className="mb-5">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Saldo</p>
                        <p className="text-xl font-black text-slate-900 tabular-nums whitespace-nowrap">
                          Rp {w.balance.toLocaleString("id-ID")}
                        </p>
                        {w.is_default === 1 && (
                          <span className="text-[9px] font-black uppercase text-indigo-500 tracking-tighter">
                            Dompet Utama
                          </span>
                        )}
                      </div>

                      {/* Recent transactions — scrollable */}
                      <div className="border-t border-slate-100 pt-4 flex-1">
                        <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-3">
                          Transaksi Terakhir
                        </p>
                        <div className="space-y-2 max-h-52 overflow-y-auto pr-1 custom-scrollbar">
                          {walletTxs.slice(0, 10).map((t) => (
                            <div key={t.id} className="flex justify-between items-center py-1.5 border-b border-slate-50 last:border-0">
                              <div className="min-w-0 flex-1">
                                <p className="text-[11px] font-bold text-slate-700 truncate">
                                  {t.description || "Tanpa Deskripsi"}
                                </p>
                                <p className="text-[9px] text-slate-400 tabular-nums">{t.date}</p>
                              </div>
                              <span className={cn(
                                "text-[11px] font-black tabular-nums ml-2 flex-shrink-0 whitespace-nowrap",
                                t.type === "income" ? "text-emerald-500" : "text-rose-500"
                              )}>
                                {t.type === "income" ? "+" : "-"}Rp {fmtRp(t.amount)}
                              </span>
                            </div>
                          ))}
                          {walletTxs.length === 0 && (
                            <p className="text-center text-[10px] font-bold text-slate-300 py-4">
                              Belum ada transaksi
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {wallets.length === 0 && (
                  <div className="text-center py-12 bg-white rounded-2xl border border-bento-border w-full">
                    <WalletIcon size={40} className="mx-auto text-slate-200 mb-3" />
                    <p className="text-slate-400 font-bold text-sm">Belum ada dompet</p>
                  </div>
                )}
              </div>
            </motion.div>
          </main>
        )}

        {/* ══════════════════════════════════════════ REPORTS ══ */}
        {activeTab === "reports" && (
          <main className="w-full py-4 pb-32">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-6"
            >
              {/* Header */}
              <div className="flex flex-wrap justify-between items-center gap-4 bg-white p-4 lg:p-6 rounded-2xl border border-bento-border shadow-sm">
                <div>
                  <h3 className="text-2xl font-black">Financial Insights</h3>
                  <p className="text-slate-400 text-[10px] font-bold uppercase tracking-widest">
                    Laporan & Smart Insights
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={reportMonth}
                    onChange={(e) => {
                      setReportMonth(e.target.value);
                      setReportInsights("");
                    }}
                    className="bg-slate-50 border border-slate-200 rounded-xl text-xs font-black px-4 py-2.5 text-slate-700 focus:ring-2 focus:ring-bento-primary/20 cursor-pointer"
                  >
                    {monthOptions.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={generateInsights}
                    className="h-11 px-6 bg-[#6750A4] text-white rounded-2xl font-black text-xs uppercase tracking-widest flex items-center gap-2 shadow-lg shadow-bento-primary/20 hover:bg-[#4F378B] active:scale-95 transition-all"
                  >
                    <TrendingUp size={15} />
                    Smart Insights
                  </button>
                </div>
              </div>

              {/* Summary Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  {
                    label: "Total Pemasukan",
                    value: `Rp ${reportMonthIncome.toLocaleString("id-ID")}`,
                    color: "text-emerald-600",
                    bg: "bg-emerald-50",
                    border: "border-emerald-100",
                  },
                  {
                    label: "Total Pengeluaran",
                    value: `Rp ${reportMonthExpense.toLocaleString("id-ID")}`,
                    color: "text-red-600",
                    bg: "bg-red-50",
                    border: "border-red-100",
                  },
                  {
                    label: "Net Cashflow",
                    value: `Rp ${(reportMonthIncome - reportMonthExpense).toLocaleString("id-ID")}`,
                    color:
                      reportMonthIncome - reportMonthExpense >= 0
                        ? "text-emerald-600"
                        : "text-red-600",
                    bg: "bg-slate-50",
                    border: "border-slate-100",
                  },
                  {
                    label: "Savings Rate",
                    value:
                      reportMonthIncome > 0 ? `${reportSavingsRate}%` : "—",
                    color: "text-bento-primary",
                    bg: "bg-bento-surface",
                    border: "border-bento-accent/30",
                  },
                ].map((card, i) => (
                  <div
                    key={i}
                    className={cn(
                      "p-4 rounded-xl border",
                      card.bg,
                      card.border
                    )}
                  >
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">
                      {card.label}
                    </p>
                    <p
                      className={cn(
                        "text-base font-black tabular-nums truncate",
                        card.color
                      )}
                    >
                      {card.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Smart Insights */}
              {reportInsights && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="bg-bento-surface p-5 lg:p-8 rounded-xl border border-bento-accent/30"
                >
                  <div className="flex items-center gap-3 mb-5">
                    <div className="h-10 w-10 bg-[#6750A4] text-white rounded-xl grid place-items-center shadow-lg shadow-bento-primary/20">
                      <TrendingUp size={20} />
                    </div>
                    <div>
                      <h4 className="text-lg font-black text-slate-900">Smart Insights</h4>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Analisa otomatis dari data transaksimu</p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    {reportInsights.split("\n\n").filter(Boolean).map((line, i) => (
                      <div key={i} className="bg-white rounded-2xl px-5 py-4 border border-bento-accent/20 shadow-sm">
                        <div className="text-sm font-medium text-slate-700 leading-relaxed [&_strong]:font-black [&_strong]:text-slate-900"><Markdown>{line}</Markdown></div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* Charts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Pie Chart */}
                <section className="bg-white p-5 lg:p-8 rounded-xl border border-slate-100 shadow-sm">
                  <div className="flex justify-between items-center mb-6">
                    <h4 className="font-black text-lg">Alokasi Pengeluaran</h4>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      {reportMonth}
                    </span>
                  </div>
                  {categories
                    .filter((c) => c.type === "expense")
                    .some(
                      (c) =>
                        transactions
                          .filter(
                            (t) =>
                              t.category_id === c.id &&
                              t.date.startsWith(reportMonth)
                          )
                          .reduce((a, t) => a + t.amount, 0) > 0
                    ) ? (
                    <div style={{ height: 320 }}>
                      <ResponsiveContainer width="100%" height={320}>
                        <PieChart>
                          <Pie
                            data={categories
                              .filter((c) => c.type === "expense")
                              .map((c) => ({
                                name: c.name,
                                value: transactions
                                  .filter(
                                    (t) =>
                                      t.category_id === c.id &&
                                      t.date.startsWith(reportMonth)
                                  )
                                  .reduce((acc, t) => acc + t.amount, 0),
                                color: c.color,
                              }))
                              .filter((d) => d.value > 0)}
                            cx="50%"
                            cy="45%"
                            innerRadius={65}
                            outerRadius={105}
                            paddingAngle={6}
                            dataKey="value"
                          >
                            {categories
                              .filter((c) => c.type === "expense")
                              .map((entry, index) => (
                                <Cell
                                  key={`cell-${index}`}
                                  fill={entry.color}
                                />
                              ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              borderRadius: "16px",
                              border: "none",
                              boxShadow: "0 10px 30px rgba(0,0,0,0.1)",
                              fontWeight: "bold",
                              fontSize: "12px",
                            }}
                            formatter={(value: number) =>
                              `Rp ${value.toLocaleString("id-ID")}`
                            }
                          />
                          <Legend
                            formatter={(value) => (
                              <span style={{ fontSize: 11, fontWeight: 700 }}>
                                {value}
                              </span>
                            )}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="h-[320px] grid place-items-center">
                      <p className="text-slate-400 font-bold text-sm">
                        Belum ada pengeluaran di bulan ini
                      </p>
                    </div>
                  )}
                </section>

                {/* Budget Monitoring */}
                <section className="bg-white p-5 lg:p-8 rounded-xl border border-slate-100 shadow-sm">
                  <div className="flex justify-between items-center mb-6">
                    <h4 className="font-black text-lg">Monitoring Budget</h4>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      vs Target
                    </span>
                  </div>
                  <div className="space-y-6">
                    {categories.filter(
                      (c) => c.type === "expense" && c.budget_limit > 0
                    ).length === 0 && (
                      <div className="text-center py-8">
                        <p className="text-slate-400 font-bold text-sm">
                          Belum ada budget limit.
                        </p>
                        <p className="text-slate-400 text-xs mt-1">
                          Tambah limit di Goals → Kategori & Budget.
                        </p>
                      </div>
                    )}
                    {categories
                      .filter((c) => c.type === "expense" && c.budget_limit > 0)
                      .map((c) => {
                        const spent = transactions
                          .filter(
                            (t) =>
                              t.category_id === c.id &&
                              t.date.startsWith(reportMonth)
                          )
                          .reduce((acc, t) => acc + t.amount, 0);
                        const perc = Math.min(
                          (spent / c.budget_limit) * 100,
                          100
                        );
                        return (
                          <div key={c.id} className="space-y-2">
                            <div className="flex justify-between items-baseline gap-3">
                              <span className="font-black text-sm text-slate-700 truncate flex-1">
                                {c.name}
                              </span>
                              <span
                                className={cn(
                                  "text-xs font-black tabular-nums flex-shrink-0",
                                  perc > 90
                                    ? "text-rose-600"
                                    : "text-slate-500"
                                )}
                              >
                                {fmtRp(spent)} / {fmtRp(c.budget_limit)}
                              </span>
                            </div>
                            <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${perc}%` }}
                                className={cn(
                                  "h-full rounded-full transition-all duration-700",
                                  perc >= 100
                                    ? "bg-red-600"
                                    : perc > 80
                                      ? "bg-orange-500"
                                      : "bg-bento-primary"
                                )}
                              />
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[10px] text-slate-400 font-bold">
                                {perc.toFixed(0)}% terpakai
                              </span>
                              {perc >= 90 && (
                                <span className="text-[10px] text-rose-600 font-black uppercase">
                                  ⚠ Hampir habis
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </section>
              </div>
            </motion.div>
          </main>
        )}

        {/* ══════════════════════════════════════════════ GOALS ══ */}
        {activeTab === "goals" && (
          <main className="w-full py-4 pb-32">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6 px-4 lg:px-6 items-start"
            >
              {/* ── Column 1: Tujuan Hemat ── */}
              <section className="bg-white rounded-2xl border border-bento-border shadow-sm overflow-hidden">
                <div className="flex justify-between items-center px-5 pt-5 pb-3">
                  <div>
                    <h3 className="text-base font-black text-slate-900">Tujuan Hemat</h3>
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                      {goals.length} target aktif
                    </p>
                  </div>
                  <button
                    onClick={() => setShowAddModal("goal")}
                    className="h-9 w-9 bg-bento-primary text-white rounded-xl grid place-items-center shadow-md shadow-bento-primary/20 hover:bg-[#4F378B] transition-colors flex-shrink-0"
                  >
                    <Plus size={18} />
                  </button>
                </div>

                {goals.length === 0 ? (
                  <div className="text-center py-10 px-5">
                    <Target size={36} className="mx-auto text-slate-200 mb-3" />
                    <p className="text-slate-400 font-bold text-sm">Belum ada target tabungan</p>
                    <p className="text-slate-300 text-xs mt-1">Tekan + untuk mulai menabung</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-50">
                    {goals.map((g) => {
                      const pct = Math.min(100, g.target_amount > 0 ? (g.current_amount / g.target_amount) * 100 : 0);
                      const netMonthly = monthlyIncome - monthlyExpense;
                      const remaining = g.target_amount - g.current_amount;
                      const etaMonths = remaining <= 0 ? 0 : netMonthly > 0 ? Math.ceil(remaining / netMonthly) : null;
                      // SVG ring: r=32, circumference=2π×32≈201
                      const r = 32;
                      const circ = 2 * Math.PI * r;
                      const dash = circ - (pct / 100) * circ;
                      return (
                        <div key={g.id} className="px-5 py-4 flex items-start gap-4">
                          {/* Progress ring */}
                          <div className="flex-shrink-0 relative w-20 h-20">
                            <svg width="80" height="80" viewBox="0 0 80 80">
                              <circle cx="40" cy="40" r={r} fill="none" stroke="#f1f5f9" strokeWidth="8" />
                              <circle
                                cx="40" cy="40" r={r}
                                fill="none"
                                stroke={g.color}
                                strokeWidth="8"
                                strokeLinecap="round"
                                strokeDasharray={circ}
                                strokeDashoffset={dash}
                                transform="rotate(-90 40 40)"
                                style={{ transition: "stroke-dashoffset 0.7s ease" }}
                              />
                            </svg>
                            <div className="absolute inset-0 flex items-center justify-center">
                              <span className="text-xs font-black tabular-nums" style={{ color: g.color }}>
                                {pct.toFixed(0)}%
                              </span>
                            </div>
                          </div>
                          {/* Info */}
                          <div className="flex-1 min-w-0 pt-1">
                            <h4 className="font-black text-sm text-slate-900 truncate">{g.name}</h4>
                            <p className="text-[10px] text-slate-400 font-bold tabular-nums mt-0.5">
                              Rp {g.current_amount.toLocaleString("id-ID")}
                              <span className="text-slate-300"> / {g.target_amount.toLocaleString("id-ID")}</span>
                            </p>
                            {pct >= 100 ? (
                              <span className="inline-block mt-1.5 text-[9px] font-black bg-emerald-50 text-emerald-600 px-2 py-0.5 rounded-full uppercase tracking-widest">
                                Tercapai! 🎉
                              </span>
                            ) : etaMonths !== null ? (
                              <p className="text-[10px] text-slate-500 font-bold mt-1">
                                ~{etaMonths} bulan lagi
                              </p>
                            ) : (
                              <p className="text-[10px] text-amber-500 font-bold mt-1">
                                Catat income dulu
                              </p>
                            )}
                            {/* Add / delete row */}
                            {addToGoalId === g.id ? (
                              <div className="flex items-center gap-1.5 mt-2">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={addToGoalAmount}
                                  onChange={(e) => setAddToGoalAmount(formatAmountInput(e.target.value))}
                                  placeholder="Nominal"
                                  className="w-24 text-xs font-bold border border-slate-200 rounded-lg px-2 py-1 focus:ring-2 focus:ring-bento-primary/20 tabular-nums"
                                  autoFocus
                                />
                                <button
                                  onClick={() => handleAddToGoal(g.id)}
                                  disabled={loadingId === `goal-${g.id}`}
                                  className="text-[10px] font-black text-white bg-emerald-500 px-2 py-1 rounded-lg uppercase hover:bg-emerald-600 transition-colors disabled:opacity-60 flex items-center gap-1"
                                >{loadingId === `goal-${g.id}` ? <div className="h-3 w-3 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "OK"}</button>
                                <button
                                  onClick={() => { setAddToGoalId(null); setAddToGoalAmount(""); }}
                                  className="text-[10px] font-black text-slate-400 px-2 py-1 rounded-lg hover:bg-slate-50 transition-colors"
                                >✕</button>
                              </div>
                            ) : (
                              <div className="flex gap-1.5 mt-2">
                                <button
                                  onClick={() => setAddToGoalId(g.id)}
                                  className="text-[10px] font-black text-bento-primary border border-bento-accent/50 px-2.5 py-1 rounded-full uppercase tracking-widest hover:bg-bento-surface transition-colors"
                                >+ Dana</button>
                                <button
                                  onClick={() => openEditGoal(g)}
                                  className="p-1 text-slate-300 hover:text-bento-primary hover:bg-bento-surface rounded-lg transition-colors"
                                  title="Ubah target"
                                ><Pencil size={12} /></button>
                                <button
                                  onClick={() => handleDeleteGoal(g.id)}
                                  className="p-1 text-slate-300 hover:text-red-400 hover:bg-red-50 rounded-lg transition-colors"
                                ><Trash2 size={12} /></button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* ── Column 2: Tagihan Rutin ── */}
              <section className="bg-white rounded-2xl border border-bento-border shadow-sm overflow-hidden">
                <div className="flex justify-between items-center px-5 pt-5 pb-3">
                  <div>
                    <h3 className="text-base font-black text-slate-900">Tagihan Rutin</h3>
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                      {recurringBills.filter(b => b.last_processed_month !== currentMonthStr).length} belum dibayar
                    </p>
                  </div>
                  <button
                    onClick={() => setShowAddModal("bill")}
                    className="h-9 w-9 bg-indigo-600 text-white rounded-xl grid place-items-center shadow-md shadow-indigo-200 hover:bg-indigo-700 transition-colors flex-shrink-0"
                  >
                    <Plus size={18} />
                  </button>
                </div>

                {recurringBills.length === 0 ? (
                  <div className="text-center py-10 px-5">
                    <CreditCard size={36} className="mx-auto text-slate-200 mb-3" />
                    <p className="text-slate-400 font-bold text-sm">Belum ada tagihan rutin</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-50">
                    {recurringBills.map((bill) => {
                      const paid = bill.last_processed_month === currentMonthStr;
                      return (
                        <div
                          key={bill.id}
                          className={cn(
                            "px-4 py-3 flex items-center gap-3 transition-all",
                            paid ? "opacity-50 grayscale" : ""
                          )}
                        >
                          {/* Color stripe */}
                          <div
                            className="w-1 self-stretch rounded-full flex-shrink-0"
                            style={{ backgroundColor: bill.category_color || "#6750A4" }}
                          />
                          {/* Icon */}
                          <div className={cn(
                            "h-9 w-9 rounded-xl flex items-center justify-center flex-shrink-0",
                            paid ? "bg-emerald-50" : "bg-slate-50"
                          )}>
                            {paid
                              ? <CheckCircle2 size={16} className="text-emerald-500" />
                              : <CreditCard size={16} className="text-indigo-500" />
                            }
                          </div>
                          {/* Name + due */}
                          <div className="flex-1 min-w-0">
                            <p className="font-black text-sm text-slate-900 truncate">{bill.name}</p>
                            <p className="text-[10px] text-slate-400 font-bold">
                              Tgl {bill.due_date} · Rp {bill.amount.toLocaleString("id-ID")}
                            </p>
                          </div>
                          {/* Actions */}
                          <div className="flex items-center gap-1 flex-shrink-0">
                            {!paid && (
                              <button
                                onClick={() => openPayConfirm(bill)}
                                className="text-[9px] font-black text-indigo-600 uppercase tracking-widest px-2.5 py-1.5 bg-indigo-50 rounded-lg hover:bg-indigo-100 transition-colors whitespace-nowrap"
                              >
                                Bayar
                              </button>
                            )}
                            {paid && (
                              <span className="text-[8px] font-black bg-emerald-50 text-emerald-600 px-2 py-1 rounded-lg uppercase">
                                ✓ Done
                              </span>
                            )}
                            <button
                              onClick={() => handleDeleteBill(bill.id)}
                              className="p-1 text-slate-300 hover:text-red-400 hover:bg-red-50 rounded-lg transition-colors"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* ── Column 3: Anggaran Kategori ── */}
              <section className="bg-white rounded-2xl border border-bento-border shadow-sm overflow-hidden">
                <div className="flex justify-between items-center px-5 pt-5 pb-3">
                  <div>
                    <h3 className="text-base font-black text-slate-900">Anggaran Kategori</h3>
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                      bulan ini
                    </p>
                  </div>
                  <button
                    onClick={() => { setCategoryForm(f => ({ ...f, type: "expense" })); setShowAddModal("category-expense"); }}
                    className="h-9 w-9 bg-emerald-600 text-white rounded-xl grid place-items-center shadow-md shadow-emerald-200 hover:bg-emerald-700 transition-colors flex-shrink-0"
                  >
                    <Plus size={18} />
                  </button>
                </div>

                {categories.filter(c => c.type === "expense").length === 0 ? (
                  <div className="text-center py-10 px-5">
                    <LayoutGrid size={36} className="mx-auto text-slate-200 mb-3" />
                    <p className="text-slate-400 font-bold text-sm">Belum ada kategori pengeluaran</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-50">
                    {categories
                      .filter(c => c.type === "expense")
                      .map(c => {
                        const spent = transactions
                          .filter(t => t.category_id === c.id && t.date.startsWith(currentMonthStr))
                          .reduce((acc, t) => acc + t.amount, 0);
                        const hasBudget = c.budget_limit > 0;
                        const pct = hasBudget ? Math.min(100, (spent / c.budget_limit) * 100) : 0;
                        const isOver = hasBudget && pct > 80;
                        const barColor = isOver ? "#ef4444" : c.color;
                        return (
                          <div key={c.id} className="px-4 py-3 space-y-1.5">
                            <div className="flex items-center gap-2">
                              <div
                                className="w-7 h-7 rounded-lg grid place-items-center bg-slate-50 flex-shrink-0"
                                style={{ color: c.color }}
                              >
                                {ICON_MAP[c.icon]
                                  ? React.createElement(ICON_MAP[c.icon], { size: 13 })
                                  : <LayoutGrid size={13} />}
                              </div>
                              <span className="font-black text-xs text-slate-800 flex-1 truncate">{c.name}</span>
                              {hasBudget ? (
                                <span className={cn(
                                  "text-[10px] font-black tabular-nums flex-shrink-0",
                                  isOver ? "text-red-500" : "text-slate-500"
                                )}>
                                  {fmtRp(spent)}<span className="text-slate-300">/{fmtRp(c.budget_limit)}</span>
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold text-slate-400 tabular-nums flex-shrink-0">
                                  {fmtRp(spent)}
                                </span>
                              )}
                              {/* Edit & Delete */}
                              <button
                                onClick={() => openEditCategory(c)}
                                className="p-1 text-slate-300 hover:text-bento-primary hover:bg-bento-surface rounded-lg transition-colors flex-shrink-0"
                                title="Ubah kategori"
                              ><Pencil size={12} /></button>
                              <button
                                onClick={() => handleDeleteCategory(c.id)}
                                disabled={loadingId === c.id}
                                className="p-1 text-slate-300 hover:text-red-400 hover:bg-red-50 rounded-lg transition-colors flex-shrink-0"
                                title="Hapus kategori"
                              >{loadingId === c.id ? <div className="h-3 w-3 border-2 border-slate-200 border-t-red-400 rounded-full animate-spin" /> : <Trash2 size={12} />}</button>
                            </div>
                            {hasBudget && (
                              <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden ml-9">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${pct}%` }}
                                  transition={{ duration: 0.6, ease: "easeOut" }}
                                  className="h-full rounded-full"
                                  style={{ backgroundColor: barColor }}
                                />
                              </div>
                            )}
                            {!hasBudget && (
                              <p className="text-[9px] text-slate-300 font-bold ml-9">belum ada budget limit — klik ✏️ untuk set</p>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </section>
            </motion.div>
          </main>
        )}
      </div>

      {/* Floating Add Button */}
      <button
        onClick={() => setShowAddModal(true)}
        className="fixed bottom-28 right-6 w-14 h-14 bg-bento-primary text-white rounded-2xl shadow-2xl shadow-bento-primary/40 flex items-center justify-center active:scale-90 transition-transform z-20 group hover:scale-110"
      >
        <Plus
          size={28}
          className="group-hover:rotate-90 transition-transform duration-300"
        />
      </button>

      {/* Bottom Navigation */}
      <nav className="fixed bottom-6 left-1/2 -translate-x-1/2 h-20 bg-white/70 backdrop-blur-2xl border border-white/40 rounded-[2.5rem] shadow-[0_20px_50px_rgba(103,80,164,0.1)] flex items-center justify-around px-8 z-30 w-[90%] max-w-sm">
        {(
          [
            { id: "home", Icon: Home, label: "Home" },
            { id: "transactions", Icon: LayoutGrid, label: "History" },
            { id: "wallets", Icon: CreditCard, label: "Wallets" },
            { id: "goals", Icon: Target, label: "Goals" },
            { id: "reports", Icon: FileText, label: "Reports" },
          ] as const
        ).map(({ id, Icon, label }) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={cn(
              "p-3 transition-all rounded-2xl flex flex-col items-center gap-1",
              activeTab === id
                ? "bg-bento-primary text-white scale-110 shadow-lg shadow-bento-primary/20"
                : "text-slate-400 hover:bg-slate-50"
            )}
          >
            <Icon size={activeTab === id ? 22 : 24} />
            {activeTab === id && (
              <span className="text-[8px] font-black uppercase tracking-widest">
                {label}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* ═══════════════════════════════════════════════ MODALS ══ */}
      <AnimatePresence>
        {showAddModal && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => { setShowAddModal(false); setIsSubmitting(false); }}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-30"
            />
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="fixed inset-x-0 bottom-0 max-w-md mx-auto bg-white rounded-t-3xl p-6 z-40 shadow-2xl max-h-[90vh] overflow-y-auto"
            >
              <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-8" />

              {/* ── Transfer ── */}
              {showAddModal === "transfer" && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <h2 className="text-2xl font-bold">Transfer Dompet</h2>
                    <button
                      onClick={() => setShowAddModal(false)}
                      className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <form onSubmit={handleTransferSubmit} className="space-y-5">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Asal Dompet
                        </label>
                        <select
                          value={transferForm.from_wallet_id}
                          onChange={(e) =>
                            setTransferForm((f) => ({
                              ...f,
                              from_wallet_id: e.target.value,
                            }))
                          }
                          className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-bold text-sm"
                          required
                        >
                          <option value="">Pilih...</option>
                          {wallets.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Dompet Tujuan
                        </label>
                        <select
                          value={transferForm.to_wallet_id}
                          onChange={(e) =>
                            setTransferForm((f) => ({
                              ...f,
                              to_wallet_id: e.target.value,
                            }))
                          }
                          className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-bold text-sm text-indigo-600"
                          required
                        >
                          <option value="">Pilih...</option>
                          {wallets.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Nominal Transfer
                      </label>
                      <div className="flex items-center gap-2 m3-card h-16 px-5">
                        <span className="flex-shrink-0 font-bold text-slate-400 text-base">Rp</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={transferForm.amount}
                          onChange={(e) =>
                            setTransferForm((f) => ({
                              ...f,
                              amount: formatAmountInput(e.target.value),
                            }))
                          }
                          className="flex-1 bg-transparent outline-none text-2xl font-black tabular-nums min-w-0"
                          placeholder="0"
                          required
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Catatan
                      </label>
                      <input
                        type="text"
                        value={transferForm.description}
                        onChange={(e) =>
                          setTransferForm((f) => ({
                            ...f,
                            description: e.target.value,
                          }))
                        }
                        className="w-full m3-card font-medium h-14"
                        placeholder="Opsional..."
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full m3-button-primary h-16 text-base flex items-center justify-center gap-3 rounded-3xl font-black"
                    >
                      {isSubmitting ? (
                        <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        <><ArrowRightLeft size={20} /> Eksekusi Transfer</>
                      )}
                    </button>
                  </form>
                </div>
              )}

              {/* ── Add Transaction ── */}
              {(showAddModal === "transaction" || showAddModal === true) && (
                <>
                  <div className="flex justify-between items-center mb-6">
                    <h2 className="text-2xl font-bold">Catat Transaksi</h2>
                    <button
                      onClick={() => setShowAddModal(false)}
                      className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <form onSubmit={handleManualSubmit} className="space-y-5 pb-4">
                    <div className="grid grid-cols-2 gap-4">
                      <button
                        type="button"
                        onClick={() =>
                          setManualForm((f) => ({ ...f, type: "expense" }))
                        }
                        className={cn(
                          "m3-button py-4 border-2 font-bold",
                          manualForm.type === "expense"
                            ? "bg-red-50 border-red-500 text-red-700"
                            : "bg-white border-slate-100 text-slate-500"
                        )}
                      >
                        Pengeluaran
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setManualForm((f) => ({ ...f, type: "income" }))
                        }
                        className={cn(
                          "m3-button py-4 border-2 font-bold",
                          manualForm.type === "income"
                            ? "bg-emerald-50 border-emerald-500 text-emerald-700"
                            : "bg-white border-slate-100 text-slate-500"
                        )}
                      >
                        Pemasukan
                      </button>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Nominal
                      </label>
                      <div className="flex items-center gap-2 m3-card h-16 px-5">
                        <span className="flex-shrink-0 font-bold text-slate-400 text-base">Rp</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={manualForm.amount}
                          onChange={(e) =>
                            setManualForm((f) => ({
                              ...f,
                              amount: formatAmountInput(e.target.value),
                            }))
                          }
                          className="flex-1 bg-transparent outline-none text-2xl font-black tabular-nums min-w-0"
                          placeholder="0"
                          required
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Deskripsi
                      </label>
                      <input
                        type="text"
                        value={manualForm.description}
                        onChange={(e) =>
                          setManualForm((f) => ({
                            ...f,
                            description: e.target.value,
                          }))
                        }
                        className="w-full m3-card font-medium"
                        placeholder="Beli apa?"
                        required
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Kategori
                        </label>
                        <select
                          value={manualForm.category_id}
                          onChange={(e) =>
                            setManualForm((f) => ({
                              ...f,
                              category_id: e.target.value,
                            }))
                          }
                          className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm"
                        >
                          {categories
                            .filter((c) => c.type === manualForm.type)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Dompet
                        </label>
                        <select
                          value={manualForm.wallet_id}
                          onChange={(e) =>
                            setManualForm((f) => ({
                              ...f,
                              wallet_id: e.target.value,
                            }))
                          }
                          className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm"
                        >
                          {wallets.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Tanggal
                      </label>
                      <input
                        type="date"
                        value={manualForm.date}
                        onChange={(e) =>
                          setManualForm((f) => ({
                            ...f,
                            date: e.target.value,
                          }))
                        }
                        className="w-full m3-card font-medium"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full m3-button-primary h-16 text-base rounded-3xl font-black flex items-center justify-center gap-2"
                    >
                      {isSubmitting ? (
                        <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        <><CheckCircle2 size={20} /> Simpan Transaksi</>
                      )}
                    </button>
                  </form>
                </>
              )}

              {/* ── Add Category ── */}
              {(showAddModal === "category" || showAddModal === "category-expense") && (
                <>
                  <div className="flex justify-between items-center mb-5">
                    <h2 className="text-2xl font-bold">
                      {showAddModal === "category-expense" ? "Tambah Kategori Pengeluaran" : "Tambah Kategori"}
                    </h2>
                    <button
                      onClick={() => setShowAddModal(false)}
                      className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <div className="mb-5 p-4 bg-bento-surface rounded-2xl border border-bento-accent/30">
                    <p className="text-xs font-bold text-bento-primary">
                      {showAddModal === "category-expense"
                        ? "Kategori ini akan muncul di Anggaran Pengeluaran."
                        : "Maks. 3 kategori tambahan per tipe (di atas default)."}
                    </p>
                  </div>
                  <form onSubmit={handleCategorySubmit} className="space-y-5">
                    {showAddModal === "category" && (
                      <div className="grid grid-cols-2 gap-4">
                        <button
                          type="button"
                          onClick={() =>
                            setCategoryForm((f) => ({ ...f, type: "expense" }))
                          }
                          className={cn(
                            "m3-button py-4 border-2 font-bold",
                            categoryForm.type === "expense"
                              ? "bg-red-50 border-red-500 text-red-700"
                              : "bg-white border-slate-100 text-slate-500"
                          )}
                        >
                          Pengeluaran
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCategoryForm((f) => ({ ...f, type: "income" }))
                          }
                          className={cn(
                            "m3-button py-4 border-2 font-bold",
                            categoryForm.type === "income"
                              ? "bg-emerald-50 border-emerald-500 text-emerald-700"
                              : "bg-white border-slate-100 text-slate-500"
                          )}
                        >
                          Pemasukan
                        </button>
                      </div>
                    )}
                    {showAddModal === "category-expense" && (
                      <div className="flex items-center gap-2 px-1">
                        <div className="h-3 w-3 rounded-full bg-red-500" />
                        <span className="text-sm font-black text-red-600">Tipe: Pengeluaran (terkunci)</span>
                      </div>
                    )}
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Nama Kategori
                      </label>
                      <input
                        type="text"
                        value={categoryForm.name}
                        onChange={(e) =>
                          setCategoryForm((f) => ({
                            ...f,
                            name: e.target.value,
                          }))
                        }
                        className="w-full m3-card font-medium"
                        placeholder="Contoh: Investasi"
                        required
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Icon
                        </label>
                        <select
                          value={categoryForm.icon}
                          onChange={(e) =>
                            setCategoryForm((f) => ({
                              ...f,
                              icon: e.target.value,
                            }))
                          }
                          className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm"
                        >
                          {Object.keys(ICON_MAP).map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Warna
                        </label>
                        <input
                          type="color"
                          value={categoryForm.color}
                          onChange={(e) =>
                            setCategoryForm((f) => ({
                              ...f,
                              color: e.target.value,
                            }))
                          }
                          className="w-full h-[52px] rounded-2xl border border-slate-200 cursor-pointer p-1"
                        />
                      </div>
                    </div>
                    {categoryForm.type === "expense" && (
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Budget Bulanan (Opsional)
                        </label>
                        <div className="flex items-center gap-2 m3-card h-14 px-5">
                          <span className="flex-shrink-0 font-bold text-slate-400">Rp</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={categoryForm.budget_limit}
                            onChange={(e) =>
                              setCategoryForm((f) => ({
                                ...f,
                                budget_limit: formatAmountInput(e.target.value),
                              }))
                            }
                            className="flex-1 bg-transparent outline-none text-base font-black tabular-nums min-w-0"
                            placeholder="0"
                          />
                        </div>
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full m3-button-primary h-14 text-base rounded-3xl font-black flex items-center justify-center"
                    >
                      {isSubmitting ? <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Buat Kategori"}
                    </button>
                  </form>
                </>
              )}

              {/* ── Add Bill ── */}
              {showAddModal === "bill" && (
                <>
                  <div className="flex justify-between items-center mb-6">
                    <h2 className="text-2xl font-bold">Tambah Tagihan Rutin</h2>
                    <button
                      onClick={() => setShowAddModal(false)}
                      className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <form onSubmit={handleBillSubmit} className="space-y-5">
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Nama Tagihan
                      </label>
                      <input
                        type="text"
                        value={billForm.name}
                        onChange={(e) =>
                          setBillForm((f) => ({ ...f, name: e.target.value }))
                        }
                        className="w-full m3-card font-medium"
                        placeholder="Netflix, Listrik, dll"
                        required
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Nominal
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={billForm.amount}
                          onChange={(e) =>
                            setBillForm((f) => ({
                              ...f,
                              amount: formatAmountInput(e.target.value),
                            }))
                          }
                          className="w-full m3-card font-medium tabular-nums"
                          placeholder="0"
                          required
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Jatuh Tempo
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="31"
                          value={billForm.due_date}
                          onChange={(e) =>
                            setBillForm((f) => ({
                              ...f,
                              due_date: e.target.value,
                            }))
                          }
                          className="w-full m3-card font-medium"
                          placeholder="Tanggal 1–31"
                          required
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Kategori
                      </label>
                      <select
                        value={billForm.category_id}
                        onChange={(e) =>
                          setBillForm((f) => ({
                            ...f,
                            category_id: e.target.value,
                          }))
                        }
                        className="w-full m3-card font-medium appearance-none bg-slate-50 border-none text-sm"
                        required
                      >
                        <option value="">Pilih Kategori</option>
                        {categories
                          .filter((c) => c.type === "expense")
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full m3-button-primary h-14 text-base rounded-3xl font-black flex items-center justify-center"
                    >
                      {isSubmitting ? <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Simpan Tagihan"}
                    </button>
                  </form>
                </>
              )}

              {/* ── Add Wallet ── */}
              {showAddModal === "wallet" && (
                <>
                  <div className="flex justify-between items-center mb-6">
                    <h2 className="text-2xl font-bold">Tambah Dompet</h2>
                    <button
                      onClick={() => setShowAddModal(false)}
                      className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <form onSubmit={handleWalletSubmit} className="space-y-5">
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Nama Dompet
                      </label>
                      <input
                        type="text"
                        value={walletForm.name}
                        onChange={(e) =>
                          setWalletForm((f) => ({
                            ...f,
                            name: e.target.value,
                          }))
                        }
                        className="w-full m3-card font-medium"
                        placeholder="BCA, GoPay, Dompet Tunai..."
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Saldo Awal
                      </label>
                      <div className="flex items-center gap-2 m3-card h-16 px-5">
                        <span className="flex-shrink-0 font-bold text-slate-400 text-base">Rp</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={walletForm.balance}
                          onChange={(e) =>
                            setWalletForm((f) => ({
                              ...f,
                              balance: formatAmountInput(e.target.value),
                            }))
                          }
                          className="flex-1 bg-transparent outline-none text-xl font-black tabular-nums min-w-0"
                          placeholder="0"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Tipe
                        </label>
                        <select
                          value={walletForm.type}
                          onChange={(e) =>
                            setWalletForm((f) => ({
                              ...f,
                              type: e.target.value,
                            }))
                          }
                          className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm"
                        >
                          <option value="cash">Tunai</option>
                          <option value="bank">Bank</option>
                          <option value="ewallet">E-Wallet</option>
                          <option value="credit">Kartu Kredit</option>
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Icon
                        </label>
                        <select
                          value={walletForm.icon}
                          onChange={(e) =>
                            setWalletForm((f) => ({
                              ...f,
                              icon: e.target.value,
                            }))
                          }
                          className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm"
                        >
                          <option value="Wallet">Dompet</option>
                          <option value="CreditCard">Kartu</option>
                        </select>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Warna
                      </label>
                      <input
                        type="color"
                        value={walletForm.color}
                        onChange={(e) =>
                          setWalletForm((f) => ({
                            ...f,
                            color: e.target.value,
                          }))
                        }
                        className="w-full h-12 rounded-2xl border border-slate-200 cursor-pointer p-1"
                      />
                    </div>
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={walletForm.is_default}
                        onChange={(e) =>
                          setWalletForm((f) => ({
                            ...f,
                            is_default: e.target.checked,
                          }))
                        }
                        className="w-5 h-5 rounded accent-bento-primary"
                      />
                      <span className="text-sm font-bold text-slate-600">
                        Jadikan dompet utama
                      </span>
                    </label>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full m3-button-primary h-14 text-base rounded-3xl font-black flex items-center justify-center"
                    >
                      {isSubmitting ? <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Simpan Dompet"}
                    </button>
                  </form>
                </>
              )}

              {/* ── Add Goal ── */}
              {showAddModal === "goal" && (
                <>
                  <div className="flex justify-between items-center mb-6">
                    <h2 className="text-2xl font-bold">Buat Target Tabungan</h2>
                    <button
                      onClick={() => setShowAddModal(false)}
                      className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <form onSubmit={handleGoalSubmit} className="space-y-5">
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Nama Target
                      </label>
                      <input
                        type="text"
                        value={goalForm.name}
                        onChange={(e) =>
                          setGoalForm((f) => ({ ...f, name: e.target.value }))
                        }
                        className="w-full m3-card font-medium"
                        placeholder="DP Rumah, Liburan, Laptop Baru..."
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Target Nominal
                      </label>
                      <div className="flex items-center gap-2 m3-card h-16 px-5">
                        <span className="flex-shrink-0 font-bold text-slate-400 text-base">Rp</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={goalForm.target_amount}
                          onChange={(e) =>
                            setGoalForm((f) => ({
                              ...f,
                              target_amount: formatAmountInput(e.target.value),
                            }))
                          }
                          className="flex-1 bg-transparent outline-none text-2xl font-black tabular-nums min-w-0"
                          placeholder="0"
                          required
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                        Dana Sudah Terkumpul (Opsional)
                      </label>
                      <div className="flex items-center gap-2 m3-card h-14 px-5">
                        <span className="flex-shrink-0 font-bold text-slate-400 text-base">Rp</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={goalForm.current_amount}
                          onChange={(e) =>
                            setGoalForm((f) => ({
                              ...f,
                              current_amount: formatAmountInput(e.target.value),
                            }))
                          }
                          className="flex-1 bg-transparent outline-none text-xl font-black tabular-nums min-w-0"
                          placeholder="0"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Deadline
                        </label>
                        <input
                          type="date"
                          value={goalForm.deadline}
                          onChange={(e) =>
                            setGoalForm((f) => ({
                              ...f,
                              deadline: e.target.value,
                            }))
                          }
                          className="w-full m3-card font-medium"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase ml-2">
                          Warna
                        </label>
                        <input
                          type="color"
                          value={goalForm.color}
                          onChange={(e) =>
                            setGoalForm((f) => ({
                              ...f,
                              color: e.target.value,
                            }))
                          }
                          className="w-full h-[52px] rounded-2xl border border-slate-200 cursor-pointer p-1"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full m3-button-primary h-14 text-base rounded-3xl font-black flex items-center justify-center"
                    >
                      {isSubmitting ? <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Buat Target"}
                    </button>
                  </form>
                </>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ═══════════════════════════════════ EDIT TRANSACTION MODAL ══ */}
      <AnimatePresence>
        {editingTransaction && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEditingTransaction(null)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-30"
            />
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="fixed inset-x-0 bottom-0 max-w-md mx-auto bg-white rounded-t-3xl p-6 z-40 shadow-2xl max-h-[90vh] overflow-y-auto"
            >
              <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-6" />
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold">Edit Transaksi</h2>
                <button
                  onClick={() => setEditingTransaction(null)}
                  className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500"
                >
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleEditTransactionSubmit} className="space-y-5 pb-4">
                <div className="grid grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => setEditForm((f) => ({ ...f, type: "expense" }))}
                    className={cn(
                      "m3-button py-4 border-2 font-bold",
                      editForm.type === "expense"
                        ? "bg-red-50 border-red-500 text-red-700"
                        : "bg-white border-slate-100 text-slate-500"
                    )}
                  >
                    Pengeluaran
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditForm((f) => ({ ...f, type: "income" }))}
                    className={cn(
                      "m3-button py-4 border-2 font-bold",
                      editForm.type === "income"
                        ? "bg-emerald-50 border-emerald-500 text-emerald-700"
                        : "bg-white border-slate-100 text-slate-500"
                    )}
                  >
                    Pemasukan
                  </button>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 uppercase ml-2">Nominal</label>
                  <div className="flex items-center gap-2 m3-card h-16 px-5">
                    <span className="flex-shrink-0 font-bold text-slate-400 text-base">Rp</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editForm.amount}
                      onChange={(e) => setEditForm((f) => ({ ...f, amount: formatAmountInput(e.target.value) }))}
                      className="flex-1 bg-transparent outline-none text-2xl font-black tabular-nums min-w-0"
                      placeholder="0"
                      required
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 uppercase ml-2">Deskripsi</label>
                  <input
                    type="text"
                    value={editForm.description}
                    onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                    className="w-full m3-card font-medium"
                    placeholder="Deskripsi..."
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-400 uppercase ml-2">Kategori</label>
                    <select
                      value={editForm.category_id}
                      onChange={(e) => setEditForm((f) => ({ ...f, category_id: e.target.value }))}
                      className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm"
                    >
                      {categories
                        .filter((c) => c.type === editForm.type)
                        .map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-400 uppercase ml-2">Dompet</label>
                    <select
                      value={editForm.wallet_id}
                      onChange={(e) => setEditForm((f) => ({ ...f, wallet_id: e.target.value }))}
                      className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm"
                    >
                      {wallets.map((w) => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 uppercase ml-2">Tanggal</label>
                  <input
                    type="date"
                    value={editForm.date}
                    onChange={(e) => setEditForm((f) => ({ ...f, date: e.target.value }))}
                    className="w-full m3-card font-medium"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full m3-button-primary h-16 text-base rounded-3xl font-black flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <><CheckCircle2 size={20} /> Simpan Perubahan</>
                  )}
                </button>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ═══════════════════════════════ BAYAR TAGIHAN CONFIRM MODAL ══ */}
      <AnimatePresence>
        {payingBill && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setPayingBill(null)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-30"
            />
            <motion.div
              initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="fixed inset-x-0 bottom-0 max-w-md mx-auto bg-white rounded-t-3xl p-6 z-40 shadow-2xl"
            >
              <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-6" />
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold">Konfirmasi Pembayaran</h2>
                <button onClick={() => setPayingBill(null)} className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500">
                  <X size={18} />
                </button>
              </div>
              <div className="bg-bento-surface rounded-3xl p-5 mb-6 flex items-center justify-between">
                <div>
                  <p className="font-black text-slate-800">{payingBill.name}</p>
                  <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">Jatuh tempo tgl {payingBill.due_date}</p>
                </div>
                <p className="text-xl font-black text-slate-900 tabular-nums">Rp {fmtRp(payingBill.amount)}</p>
              </div>
              <div className="space-y-2 mb-6">
                <label className="text-xs font-bold text-slate-400 uppercase ml-2">Bayar dari Dompet</label>
                <select
                  value={payingWalletId}
                  onChange={(e) => setPayingWalletId(e.target.value)}
                  className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>{w.name} — Rp {fmtRp(w.balance)}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setPayingBill(null)} className="flex-1 h-14 bg-slate-100 rounded-3xl font-black text-slate-600 hover:bg-slate-200 transition-colors">
                  Batal
                </button>
                <button
                  onClick={confirmPay}
                  disabled={!payingWalletId}
                  className="flex-1 h-14 m3-button-primary rounded-3xl font-black flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <CheckCircle2 size={18} /> Bayar Sekarang
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ═══════════════════════════════ EDIT WALLET MODAL ══ */}
      <AnimatePresence>
        {showAddModal === "edit-wallet" && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/40 backdrop-blur-sm z-30"
              onClick={() => setShowAddModal(false)} />
            <motion.div initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="fixed inset-x-0 bottom-0 max-w-md mx-auto bg-white rounded-t-3xl p-6 z-40 shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold">Ubah Dompet</h2>
                <button onClick={() => setShowAddModal(false)}
                  className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500">
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleEditWalletSubmit} className="space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 uppercase ml-2">Nama Dompet</label>
                  <input type="text" value={editWalletForm.name}
                    onChange={e => setEditWalletForm(f => ({ ...f, name: e.target.value }))}
                    className="w-full m3-card font-medium" required />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-400 uppercase ml-2">Tipe</label>
                    <select value={editWalletForm.type}
                      onChange={e => setEditWalletForm(f => ({ ...f, type: e.target.value }))}
                      className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm">
                      <option value="cash">Tunai</option>
                      <option value="bank">Bank</option>
                      <option value="ewallet">E-Wallet</option>
                      <option value="credit">Kartu Kredit</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-400 uppercase ml-2">Icon</label>
                    <select value={editWalletForm.icon}
                      onChange={e => setEditWalletForm(f => ({ ...f, icon: e.target.value }))}
                      className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm">
                      <option value="Wallet">Dompet</option>
                      <option value="CreditCard">Kartu</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 uppercase ml-2">Warna</label>
                  <input type="color" value={editWalletForm.color}
                    onChange={e => setEditWalletForm(f => ({ ...f, color: e.target.value }))}
                    className="w-full h-12 rounded-2xl border border-slate-200 cursor-pointer p-1" />
                </div>
                <button type="submit" disabled={isSubmitting}
                  className="w-full m3-button-primary h-14 text-base rounded-3xl font-black flex items-center justify-center">
                  {isSubmitting ? <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Simpan Perubahan"}
                </button>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ═══════════════════════════════ EDIT GOAL MODAL ══ */}
      <AnimatePresence>
        {showAddModal === "edit-goal" && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/40 backdrop-blur-sm z-30"
              onClick={() => setShowAddModal(false)} />
            <motion.div initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="fixed inset-x-0 bottom-0 max-w-md mx-auto bg-white rounded-t-3xl p-6 z-40 shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold">Ubah Target Tabungan</h2>
                <button onClick={() => setShowAddModal(false)}
                  className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500">
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleEditGoalSubmit} className="space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 uppercase ml-2">Nama Target</label>
                  <input type="text" value={editGoalForm.name}
                    onChange={e => setEditGoalForm(f => ({ ...f, name: e.target.value }))}
                    className="w-full m3-card font-medium"
                    placeholder="DP Rumah, Liburan, Laptop Baru..." required />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 uppercase ml-2">Target Nominal</label>
                  <div className="flex items-center gap-2 m3-card h-16 px-5">
                    <span className="flex-shrink-0 font-bold text-slate-400 text-base">Rp</span>
                    <input type="text" inputMode="numeric" value={editGoalForm.target_amount}
                      onChange={e => setEditGoalForm(f => ({ ...f, target_amount: formatAmountInput(e.target.value) }))}
                      className="flex-1 bg-transparent outline-none text-2xl font-black tabular-nums min-w-0"
                      placeholder="0" required />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-400 uppercase ml-2">Deadline</label>
                    <input type="date" value={editGoalForm.deadline}
                      onChange={e => setEditGoalForm(f => ({ ...f, deadline: e.target.value }))}
                      className="w-full m3-card font-medium" />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-400 uppercase ml-2">Warna</label>
                    <input type="color" value={editGoalForm.color}
                      onChange={e => setEditGoalForm(f => ({ ...f, color: e.target.value }))}
                      className="w-full h-[52px] rounded-2xl border border-slate-200 cursor-pointer p-1" />
                  </div>
                </div>
                <button type="submit" disabled={isSubmitting}
                  className="w-full m3-button-primary h-14 text-base rounded-3xl font-black flex items-center justify-center">
                  {isSubmitting ? <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Simpan Perubahan"}
                </button>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ═══════════════════════════════ EDIT CATEGORY MODAL ══ */}
      <AnimatePresence>
        {showAddModal === "edit-category" && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/40 backdrop-blur-sm z-30"
              onClick={() => setShowAddModal(false)} />
            <motion.div initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="fixed inset-x-0 bottom-0 max-w-md mx-auto bg-white rounded-t-3xl p-6 z-40 shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold">Ubah Kategori</h2>
                <button onClick={() => setShowAddModal(false)}
                  className="h-10 w-10 bg-slate-100 rounded-full grid place-items-center text-slate-500">
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleEditCategorySubmit} className="space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 uppercase ml-2">Nama Kategori</label>
                  <input type="text" value={editCategoryForm.name}
                    onChange={e => setEditCategoryForm(f => ({ ...f, name: e.target.value }))}
                    className="w-full m3-card font-medium" required />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-400 uppercase ml-2">Icon</label>
                    <select value={editCategoryForm.icon}
                      onChange={e => setEditCategoryForm(f => ({ ...f, icon: e.target.value }))}
                      className="w-full m3-card py-4 appearance-none bg-slate-50 border-none font-medium text-sm">
                      {Object.keys(ICON_MAP).map(k => (
                        <option key={k} value={k}>{k}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-400 uppercase ml-2">Warna</label>
                    <input type="color" value={editCategoryForm.color}
                      onChange={e => setEditCategoryForm(f => ({ ...f, color: e.target.value }))}
                      className="w-full h-[52px] rounded-2xl border border-slate-200 cursor-pointer p-1" />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-400 uppercase ml-2">Budget Bulanan (Opsional)</label>
                  <div className="flex items-center gap-2 m3-card h-14 px-5">
                    <span className="flex-shrink-0 font-bold text-slate-400">Rp</span>
                    <input type="text" inputMode="numeric" value={editCategoryForm.budget_limit}
                      onChange={e => setEditCategoryForm(f => ({ ...f, budget_limit: formatAmountInput(e.target.value) }))}
                      className="flex-1 bg-transparent outline-none text-base font-black tabular-nums min-w-0"
                      placeholder="0 (kosongkan = tidak ada limit)" />
                  </div>
                </div>
                <button type="submit" disabled={isSubmitting}
                  className="w-full m3-button-primary h-14 text-base rounded-3xl font-black flex items-center justify-center">
                  {isSubmitting ? <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Simpan Perubahan"}
                </button>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Toast Notifications */}
      <div className="fixed top-6 right-6 z-50 flex flex-col gap-3 pointer-events-none max-w-xs w-full">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 60, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 60, scale: 0.9 }}
              className={cn(
                "pointer-events-auto flex items-center gap-3 px-5 py-4 rounded-2xl shadow-xl text-sm font-bold",
                toast.type === "error"
                  ? "bg-red-600 text-white"
                  : "bg-slate-900 text-white"
              )}
            >
              {toast.type === "error" ? (
                <AlertCircle size={16} className="flex-shrink-0" />
              ) : (
                <CheckCircle2
                  size={16}
                  className="text-emerald-400 flex-shrink-0"
                />
              )}
              <span>{toast.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
