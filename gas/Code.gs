/**
 * Zync - Google Apps Script Backend
 * Deploy as Web App: Execute as Me, Anyone with Google Account
 *
 * WAJIB: Ganti SPREADSHEET_ID dengan ID Google Sheet kamu.
 * ID ada di URL: https://docs.google.com/spreadsheets/d/[ID_INI]/edit
 */

const SPREADSHEET_ID = "YOUR_SPREADSHEET_ID_HERE";

/**
 * ✏️  GANTI dengan namamu — tampil di header aplikasi
 *     Contoh: "Budi"  |  "Rina"  |  "Ahmad"
 */
const USER_NAME = "Nama Kamu";

/**
 * ✏️  PESAN HEADER — tampil berganti-ganti di atas
 *     Boleh diisi 1 pesan atau lebih. Hapus / tambah sesukanya.
 */
const USER_GREETINGS = [
  "Selamat datang di Zync Finance 👋",
  "Catat pengeluaran hari ini, kontrol keuangan masa depan ✨",
  "Keep and track your bills wisely 💡",
  "Finansialmu, kendalimu 🚀",
];

const SHEETS = {
  wallets:      ["id","name","balance","icon","type","color","is_default","created_at"],
  categories:   ["id","name","icon","color","type","budget_limit"],
  transactions: ["id","amount","description","type","category_id","wallet_id","recurring_id","date","is_recurring","created_at"],
  recurring:    ["id","name","amount","due_date","category_id","last_processed_month","is_active"],
  goals:        ["id","name","target_amount","current_amount","deadline","color"],
};

// ─────────────────────────────────────────────────────────
// ENTRY POINTS
// ─────────────────────────────────────────────────────────

function doGet(e) {
  try {
    var action = (e.parameter.action || "").trim();
    if (!action) {
      return HtmlService.createHtmlOutputFromFile("App")
        .setTitle("Zync - Dashboard Keuangan")
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }
    return jsonResponse(handleAction(action, null));
  } catch (err) {
    return jsonResponse({ status: "error", message: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents || "{}");
    return jsonResponse(handleAction(payload.action, payload.data || {}));
  } catch (err) {
    return jsonResponse({ status: "error", message: String(err && err.message ? err.message : err) });
  }
}

/**
 * handleAction — dipanggil oleh google.script.run dari HTML service
 * Cara resmi GAS HTML ↔ server-side, tidak pakai fetch/CORS
 */
function handleAction(action, data) {
  data = data || {};
  switch (action) {
    case "getWallets":      return getSheetData("wallets");
    case "getCategories":   return getCategoriesWithSeed();
    case "getGoals":        return getSheetData("goals");
    case "getRecurring":    return joinRecurringWithCategories();
    case "getTransactions":
      // TIDAK auto-process recurring — hanya ambil data transaksi
      return joinTransactionsWithAll();
    case "addTransaction":     return addTransaction(data);
    case "editTransaction":    return editTransaction(data);
    case "deleteTransaction":  return deleteTransaction(data);
    case "dismissBill":        return dismissBill(data);
    case "addCategory":        return addCategory(data);
    case "editCategory":       return editCategory(data);
    case "deleteCategory":     return deleteCategory(data);
    case "addBill":            return addRecurringBill(data);
    case "deleteBill":         return deleteRecurringBill(data);
    case "addWallet":          return addWallet(data);
    case "editWallet":         return editWallet(data);
    case "deleteWallet":       return deleteWallet(data);
    case "addGoal":            return addGoal(data);
    case "editGoal":           return editGoal(data);
    case "updateGoalAmount":   return updateGoalAmount(data);
    case "deleteGoal":         return deleteGoal(data);
    case "transferBalance":    return transferBalance(data);
    case "getConfig":          return getConfig();
    case "getAll":             return getAll();
    default:
      throw new Error("Unknown action: " + action);
  }
}

// ─────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────

function getConfig() {
  return {
    userName:  USER_NAME,
    greetings: USER_GREETINGS,
  };
}

/**
 * getAll — satu request untuk semua data awal.
 * Menggantikan 6 round-trip terpisah → drastis mengurangi cold-start.
 */
function getAll() {
  // Ambil categories dulu (bisa trigger seeding + rename)
  var cats    = getCategoriesWithSeed();
  var wallets = getSheetData("wallets");
  var goals   = getSheetData("goals");

  // Join menggunakan data yang sudah diambil (tidak perlu getSheet lagi)
  var catById    = {};
  cats.forEach(function(c)    { catById[String(c.id)]    = c; });
  var walletById = {};
  wallets.forEach(function(w) { walletById[String(w.id)] = w; });

  var txs = getSheetData("transactions")
    .sort(function(a, b) {
      if (a.date > b.date) return -1;
      if (a.date < b.date) return 1;
      return 0;
    })
    .map(function(tx) {
      var cat    = catById[String(tx.category_id)]  || {};
      var wallet = walletById[String(tx.wallet_id)] || {};
      return Object.assign({}, tx, {
        category_name:  cat.name    || "",
        category_icon:  cat.icon    || "",
        category_color: cat.color   || "",
        wallet_name:    wallet.name || "",
      });
    });

  var recurring = getSheetData("recurring").map(function(bill) {
    var cat = catById[String(bill.category_id)] || {};
    return Object.assign({}, bill, {
      category_name:  cat.name  || "",
      category_icon:  cat.icon  || "",
      category_color: cat.color || "",
    });
  });

  return {
    wallets:      wallets,
    transactions: txs,
    categories:   cats,
    goals:        goals,
    recurring:    recurring,
    config:       getConfig(),
  };
}

// ─────────────────────────────────────────────────────────
// SPREADSHEET HELPERS
// ─────────────────────────────────────────────────────────

function getSpreadsheet() {
  if (SPREADSHEET_ID && SPREADSHEET_ID !== "YOUR_SPREADSHEET_ID_HERE") {
    return SpreadsheetApp.openById(SPREADSHEET_ID);
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getSheet(name) {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(name) || ss.getSheetByName(capitalize(name));
  if (!sheet) throw new Error('Sheet "' + name + '" tidak ditemukan. Buat tab dengan nama persis "' + name + '".');
  ensureHeaders(sheet, SHEETS[name] || []);
  return sheet;
}

function ensureHeaders(sheet, expectedHeaders) {
  if (!expectedHeaders.length) return;
  var lastCol = Math.max(sheet.getLastColumn(), expectedHeaders.length);
  var current = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var hasHeader = current.some(function(v) { return String(v || "").trim(); });
  if (!hasHeader) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
  }
}

function getSheetData(name) {
  var sheet  = getSheet(name);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0].map(function(h) { return String(h).trim(); });
  return values.slice(1)
    .filter(function(row) { return row.some(function(v) { return v !== "" && v !== null; }); })
    .map(function(row) {
      var item = {};
      headers.forEach(function(h, i) { item[h] = normalizeCell(row[i]); });
      return item;
    });
}

function appendRow(name, data) {
  var sheet   = getSheet(name);
  var lastCol = Math.max(sheet.getLastColumn(), (SHEETS[name] || []).length);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
    .map(function(h) { return String(h).trim(); });
  var id  = data.id || Utilities.getUuid();
  var row = headers.map(function(h) {
    if (h === "id")         return id;
    if (h === "created_at") return data.created_at || new Date();
    return Object.prototype.hasOwnProperty.call(data, h) ? data[h] : "";
  });
  sheet.appendRow(row);
  return { id: id, status: "success" };
}

function deleteRowById(sheetName, id) {
  var sheet  = getSheet(sheetName);
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][0]) === String(id)) {
      sheet.deleteRow(i + 1);
      return;
    }
  }
  throw new Error("Data tidak ditemukan di sheet: " + sheetName);
}

// ─────────────────────────────────────────────────────────
// DEFAULT DATA SEEDING
// ─────────────────────────────────────────────────────────

function getCategoriesWithSeed() {
  var existing = getSheetData("categories");

  // 1. Hapus duplikat berdasarkan nama (simpan yang pertama)
  var seenNames = {};
  var dupIds = [];
  existing.forEach(function(c) {
    var key = String(c.name).trim().toLowerCase();
    if (seenNames[key]) {
      dupIds.push(String(c.id));
    } else {
      seenNames[key] = true;
    }
  });
  if (dupIds.length > 0) {
    dupIds.forEach(function(id) {
      try { deleteRowById("categories", id); } catch(e) {}
    });
    existing = getSheetData("categories");
    seenNames = {};
    existing.forEach(function(c) { seenNames[String(c.name).trim().toLowerCase()] = true; });
  }

  // 1b. Rename "Makanan" → "Gaya Hidup & Hiburan" kalau masih ada di sheet
  var sheet = getSheet("categories");
  var sheetVals = sheet.getDataRange().getValues();
  if (sheetVals.length > 1) {
    var hdr = sheetVals[0].map(function(h) { return String(h).trim(); });
    var nameCol = hdr.indexOf("name");
    var iconCol = hdr.indexOf("icon");
    var colorCol = hdr.indexOf("color");
    for (var ri = 1; ri < sheetVals.length; ri++) {
      var nm = String(sheetVals[ri][nameCol] || "").trim().toLowerCase();
      if (nm === "makanan") {
        sheet.getRange(ri + 1, nameCol + 1).setValue("Gaya Hidup & Hiburan");
        if (iconCol !== -1) sheet.getRange(ri + 1, iconCol + 1).setValue("Smile");
        if (colorCol !== -1) sheet.getRange(ri + 1, colorCol + 1).setValue("#FF9FF3");
      }
    }
    existing = getSheetData("categories");
    seenNames = {};
    existing.forEach(function(c) { seenNames[String(c.name).trim().toLowerCase()] = true; });
  }

  // 2. Tambah kategori default yang belum ada
  var defaults = [
    { name: "Makan & Minum",          icon: "Utensils",   color: "#FF6B6B", type: "expense", budget_limit: 0 },
    { name: "Transportasi",            icon: "Car",        color: "#4ECDC4", type: "expense", budget_limit: 0 },
    { name: "Kesehatan & Perawatan",   icon: "Activity",   color: "#45B7D1", type: "expense", budget_limit: 0 },
    { name: "Utilitas",                icon: "Laptop",     color: "#96CEB4", type: "expense", budget_limit: 0 },
    { name: "Cicilan",                 icon: "CreditCard", color: "#FFEAA7", type: "expense", budget_limit: 0 },
    { name: "Gaya Hidup & Hiburan",    icon: "Smile",      color: "#FF9FF3", type: "expense", budget_limit: 0 },
    { name: "Gaji",                    icon: "Briefcase",  color: "#6C5CE7", type: "income",  budget_limit: 0 },
    { name: "Freelance",               icon: "DollarSign", color: "#A29BFE", type: "income",  budget_limit: 0 },
    { name: "Bisnis",                  icon: "PiggyBank",  color: "#FD79A8", type: "income",  budget_limit: 0 },
  ];

  var added = false;
  defaults.forEach(function(cat) {
    if (!seenNames[cat.name.trim().toLowerCase()]) {
      appendRow("categories", {
        id: Utilities.getUuid(),
        name: cat.name,
        icon: cat.icon,
        color: cat.color,
        type: cat.type,
        budget_limit: cat.budget_limit,
      });
      added = true;
    }
  });

  return added ? getSheetData("categories") : existing;
}

// ─────────────────────────────────────────────────────────
// JOIN QUERIES
// ─────────────────────────────────────────────────────────

function joinTransactionsWithAll() {
  var txs     = getSheetData("transactions");
  var cats    = getSheetData("categories");
  var wallets = getSheetData("wallets");

  var catById    = {};
  cats.forEach(function(c)    { catById[String(c.id)]    = c; });
  var walletById = {};
  wallets.forEach(function(w) { walletById[String(w.id)] = w; });

  return txs
    .sort(function(a, b) {
      if (a.date > b.date) return -1;
      if (a.date < b.date) return 1;
      return 0;
    })
    .map(function(tx) {
      var cat    = catById[String(tx.category_id)]  || {};
      var wallet = walletById[String(tx.wallet_id)] || {};
      return Object.assign({}, tx, {
        category_name:  cat.name    || "",
        category_icon:  cat.icon    || "",
        category_color: cat.color   || "",
        wallet_name:    wallet.name || "",
      });
    });
}

function joinRecurringWithCategories() {
  var recurring = getSheetData("recurring");
  var cats      = getSheetData("categories");
  var catById   = {};
  cats.forEach(function(c) { catById[String(c.id)] = c; });
  return recurring.map(function(bill) {
    var cat = catById[String(bill.category_id)] || {};
    return Object.assign({}, bill, {
      category_name:  cat.name  || "",
      category_icon:  cat.icon  || "",
      category_color: cat.color || "",
    });
  });
}

// ─────────────────────────────────────────────────────────
// WALLET
// ─────────────────────────────────────────────────────────

function addWallet(data) {
  return appendRow("wallets", Object.assign({}, data, {
    balance:    Number(data.balance   || 0),
    is_default: data.is_default ? 1   : 0,
    created_at: new Date(),
  }));
}

function deleteWallet(data) {
  if (!data.id) throw new Error("id wajib diisi");
  deleteRowById("wallets", data.id);
  return { status: "success" };
}

function editWallet(data) {
  if (!data.id) throw new Error("id wajib diisi");
  var sheet  = getSheet("wallets");
  var values = sheet.getDataRange().getValues();
  if (values.length === 0) throw new Error("Sheet kosong");
  var hdr = values[0].map(function(h) { return String(h).trim(); });
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === String(data.id).trim()) {
      var fields = ["name", "icon", "color", "type"];
      fields.forEach(function(f) {
        var col = hdr.indexOf(f);
        if (col !== -1 && data[f] !== undefined) sheet.getRange(i + 1, col + 1).setValue(data[f]);
      });
      SpreadsheetApp.flush();
      return { status: "success" };
    }
  }
  throw new Error("Wallet tidak ditemukan");
}

function updateWalletBalance(walletId, amount, type) {
  if (!walletId) return;
  var sheet      = getSheet("wallets");
  var values     = sheet.getDataRange().getValues();
  if (values.length === 0) return;
  // Cari kolom "balance" secara dinamis — aman meski urutan kolom berubah
  var hdr        = values[0].map(function(h) { return String(h).trim(); });
  var balanceCol = hdr.indexOf("balance");
  if (balanceCol === -1) throw new Error("Kolom 'balance' tidak ditemukan di sheet wallets");
  var multiplier = type === "expense" ? -1 : 1;
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(walletId)) {
      var balance = Number(values[i][balanceCol] || 0);
      sheet.getRange(i + 1, balanceCol + 1).setValue(balance + Number(amount || 0) * multiplier);
      return;
    }
  }
}

// (fungsi getDefaultWalletId dihapus — tidak dipakai)

// ─────────────────────────────────────────────────────────
// TRANSACTIONS
// ─────────────────────────────────────────────────────────

function addTransaction(data) {
  var amount  = Number(data.amount || 0);
  var payload = Object.assign({}, data, {
    amount:       amount,
    date:         data.date || todayString(),
    created_at:   new Date(),
    is_recurring: data.is_recurring || (data.recurring_id ? true : false),
  });
  var result = appendRow("transactions", payload);
  updateWalletBalance(payload.wallet_id, amount, payload.type);
  if (payload.recurring_id) updateRecurringStatus(payload.recurring_id);
  return result;
}

function deleteTransaction(data) {
  if (!data.id) throw new Error("id wajib diisi");
  var all = getSheetData("transactions");
  var tx  = null;
  for (var i = 0; i < all.length; i++) {
    if (String(all[i].id) === String(data.id)) { tx = all[i]; break; }
  }
  if (!tx) throw new Error("Transaksi tidak ditemukan");
  // Balik efek saldo
  var reverseType = tx.type === "expense" ? "income" : "expense";
  updateWalletBalance(tx.wallet_id, Number(tx.amount || 0), reverseType);
  deleteRowById("transactions", data.id);
  return { status: "success" };
}

function editTransaction(data) {
  if (!data.id) throw new Error("id wajib diisi");
  var all = getSheetData("transactions");
  var old = null;
  for (var i = 0; i < all.length; i++) {
    if (String(all[i].id) === String(data.id)) { old = all[i]; break; }
  }
  if (!old) throw new Error("Transaksi tidak ditemukan");

  // Balik efek saldo lama
  updateWalletBalance(old.wallet_id, Number(old.amount || 0), old.type === "expense" ? "income" : "expense");
  // Terapkan efek saldo baru
  updateWalletBalance(data.wallet_id, Number(data.amount || 0), data.type);

  // Update baris di sheet
  var sheet   = getSheet("transactions");
  var values  = sheet.getDataRange().getValues();
  var headers = values[0].map(function(h) { return String(h).trim(); });
  var col = {};
  headers.forEach(function(h, idx) { col[h] = idx + 1; });
  for (var j = 1; j < values.length; j++) {
    if (String(values[j][0]) === String(data.id)) {
      if (col.amount)      sheet.getRange(j+1, col.amount).setValue(Number(data.amount));
      if (col.description) sheet.getRange(j+1, col.description).setValue(data.description || "");
      if (col.type)        sheet.getRange(j+1, col.type).setValue(data.type);
      if (col.category_id) sheet.getRange(j+1, col.category_id).setValue(data.category_id || "");
      if (col.wallet_id)   sheet.getRange(j+1, col.wallet_id).setValue(data.wallet_id);
      if (col.date)        sheet.getRange(j+1, col.date).setValue(data.date);
      return { status: "success" };
    }
  }
  throw new Error("Baris tidak ditemukan");
}

function dismissBill(data) {
  // Abaikan tagihan: tandai sebagai sudah diproses bulan ini tanpa buat transaksi
  if (!data.id) throw new Error("id wajib diisi");
  updateRecurringStatus(data.id);
  return { status: "success" };
}

// ─────────────────────────────────────────────────────────
// CATEGORIES
// ─────────────────────────────────────────────────────────

function editCategory(data) {
  if (!data.id) throw new Error("id wajib diisi");
  var sheet  = getSheet("categories");
  var values = sheet.getDataRange().getValues();
  if (values.length === 0) throw new Error("Sheet kosong");
  var hdr = values[0].map(function(h) { return String(h).trim(); });
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === String(data.id).trim()) {
      if (data.name         !== undefined) sheet.getRange(i + 1, hdr.indexOf("name") + 1).setValue(data.name);
      if (data.icon         !== undefined) sheet.getRange(i + 1, hdr.indexOf("icon") + 1).setValue(data.icon);
      if (data.color        !== undefined) sheet.getRange(i + 1, hdr.indexOf("color") + 1).setValue(data.color);
      if (data.budget_limit !== undefined) sheet.getRange(i + 1, hdr.indexOf("budget_limit") + 1).setValue(Number(data.budget_limit));
      SpreadsheetApp.flush();
      return { status: "success" };
    }
  }
  throw new Error("Kategori tidak ditemukan");
}

function deleteCategory(data) {
  if (!data.id) throw new Error("id wajib diisi");
  deleteRowById("categories", data.id);
  return { status: "success" };
}

function addCategory(data) {
  var type     = data.type || "expense";
  var existing = getSheetData("categories").filter(function(c) { return c.type === type; });
  if (existing.length >= 9) throw new Error("Maksimal 9 kategori per tipe.");
  return appendRow("categories", Object.assign({}, data, {
    budget_limit: Number(data.budget_limit || 0),
  }));
}

// ─────────────────────────────────────────────────────────
// RECURRING BILLS
// ─────────────────────────────────────────────────────────

function addRecurringBill(data) {
  return appendRow("recurring", Object.assign({}, data, {
    amount:    Number(data.amount   || 0),
    due_date:  Number(data.due_date || 1),
    is_active: data.is_active === false ? false : true,
  }));
}

function deleteRecurringBill(data) {
  if (!data.id) throw new Error("id wajib diisi");
  deleteRowById("recurring", data.id);
  return { status: "success" };
}

function updateRecurringStatus(id) {
  var sheet  = getSheet("recurring");
  var values = sheet.getDataRange().getValues();
  if (values.length === 0) return;

  var headers     = values[0].map(function(h) { return String(h).trim(); });
  var idColIndex  = headers.indexOf("id");
  if (idColIndex  === -1) idColIndex  = 0;
  var colIndex    = headers.indexOf("last_processed_month");
  if (colIndex    === -1) colIndex    = 5;

  var currentMonth = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM");
  var idStr = String(id).trim();

  for (var i = 1; i < values.length; i++) {
    if (String(values[i][idColIndex]).trim() === idStr) {
      sheet.getRange(i + 1, colIndex + 1).setValue(currentMonth);
      SpreadsheetApp.flush();
      return;
    }
  }
}

// ─────────────────────────────────────────────────────────
// GOALS
// ─────────────────────────────────────────────────────────

function addGoal(data) {
  if (!data.name || !data.target_amount) throw new Error("name dan target_amount wajib diisi");
  return appendRow("goals", Object.assign({}, data, {
    target_amount:  Number(data.target_amount  || 0),
    current_amount: Number(data.current_amount || 0),
    color: data.color || "#6750A4",
  }));
}

function updateGoalAmount(data) {
  if (!data.id || !data.amount) throw new Error("id dan amount wajib diisi");
  var sheet   = getSheet("goals");
  var values  = sheet.getDataRange().getValues();
  var headers = values[0].map(function(h) { return String(h).trim(); });
  var idCol   = headers.indexOf("id");
  var curCol  = headers.indexOf("current_amount");
  var tgtCol  = headers.indexOf("target_amount");
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][idCol]) === String(data.id)) {
      var current = Number(values[i][curCol] || 0);
      var target  = Number(values[i][tgtCol] || 0);
      sheet.getRange(i + 1, curCol + 1).setValue(Math.min(current + Number(data.amount), target));
      return { status: "success" };
    }
  }
  throw new Error("Goal tidak ditemukan");
}

function deleteGoal(data) {
  if (!data.id) throw new Error("id wajib diisi");
  deleteRowById("goals", data.id);
  return { status: "success" };
}

function editGoal(data) {
  if (!data.id) throw new Error("id wajib diisi");
  var sheet  = getSheet("goals");
  var values = sheet.getDataRange().getValues();
  if (values.length === 0) throw new Error("Sheet kosong");
  var hdr = values[0].map(function(h) { return String(h).trim(); });
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === String(data.id).trim()) {
      if (data.name          !== undefined) sheet.getRange(i + 1, hdr.indexOf("name") + 1).setValue(data.name);
      if (data.target_amount !== undefined) sheet.getRange(i + 1, hdr.indexOf("target_amount") + 1).setValue(Number(data.target_amount));
      if (data.deadline      !== undefined) sheet.getRange(i + 1, hdr.indexOf("deadline") + 1).setValue(data.deadline);
      if (data.color         !== undefined) sheet.getRange(i + 1, hdr.indexOf("color") + 1).setValue(data.color);
      SpreadsheetApp.flush();
      return { status: "success" };
    }
  }
  throw new Error("Goal tidak ditemukan");
}

// ─────────────────────────────────────────────────────────
// TRANSFER
// ─────────────────────────────────────────────────────────

function transferBalance(data) {
  var amount = Number(data.amount || 0);
  if (!data.from_wallet_id || !data.to_wallet_id) throw new Error("Dompet asal dan tujuan wajib dipilih");
  if (data.from_wallet_id === data.to_wallet_id)  throw new Error("Pilih dompet yang berbeda");
  if (amount <= 0) throw new Error("Jumlah transfer harus lebih dari 0");
  var desc = data.description || "Transfer";
  addTransaction({ amount: amount, description: "Transfer Keluar: " + desc, type: "expense", wallet_id: data.from_wallet_id, date: todayString() });
  addTransaction({ amount: amount, description: "Transfer Masuk: "  + desc, type: "income",  wallet_id: data.to_wallet_id,   date: todayString() });
  return { status: "success" };
}


// ─────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function normalizeCell(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }
  return value;
}

function todayString() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
}

function capitalize(v) {
  return v.charAt(0).toUpperCase() + v.slice(1);
}
