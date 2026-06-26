# Panduan Migrasi Zync ke Google Apps Script (GAS) & Google Sheets

Dokumen ini menjelaskan langkah-langkah untuk memindahkan database SQL ke Google Sheets dan mengubah backend menjadi Google Apps Script.

## Langkah 1: Siapkan Spreadsheet
1. Buat Google Spreadsheet baru.
2. Buat 5 sheet (Tab) dengan nama dan kolom (Header di baris 1) berikut:
   - **wallets**: `id`, `name`, `balance`, `icon`, `type`, `color`, `is_default`
   - **categories**: `id`, `name`, `icon`, `color`, `type`, `budget_limit`
   - **transactions**: `id`, `amount`, `description`, `type`, `category_id`, `wallet_id`, `recurring_id`, `date`, `is_recurring`
   - **recurring**: `id`, `name`, `amount`, `due_date`, `category_id`, `last_processed_month`, `is_active`
   - **goals**: `id`, `name`, `target_amount`, `current_amount`, `deadline`, `color`

## Langkah 2: Deploy Google Apps Script
1. Di Spreadsheet anda, klik **Extensions > Apps Script**.
2. Hapus semua kode yang ada dan tempelkan kode dari file `gas_backend.js` (lihat di bawah).
3. Ganti `YOUR_GEMINI_API_KEY` dengan API Key anda.
4. Klik **Deploy > New Deployment**.
5. Pilih **Type: Web App**.
6. **Execute as:** Me.
7. **Who has access:** Anyone.
8. Salin **Web App URL** yang muncul.

## Langkah 3: Update Frontend
1. Buka file `src/App.tsx` di project React anda.
2. Cari variabel `const GAS_URL = "..."`.
3. Tempelkan URL yang anda salin tadi di sana.

## Langkah 4: Isi Data Awal (Opsional)
Anda bisa mengisi data awal langsung di Google Sheets agar aplikasi tidak kosong saat pertama kali dibuka. Pastikan ID unik (bisa gunakan string acak).

---

## Kode Backend (gas_backend.js)
Gunakan kode ini di editor Apps Script anda:

```javascript
const SS = SpreadsheetApp.getActiveSpreadsheet();

function doGet(e) {
  const action = e.parameter.action;
  try {
    const data = getSheetData(action.replace('get', '').toLowerCase());
    return successResponse(data);
  } catch (err) {
    return errorResponse(err.message);
  }
}

function doPost(e) {
  const params = JSON.parse(e.postData.contents);
  const { action, data } = params;
  
  try {
    switch (action) {
      case 'addTransaction': return addTransaction(data);
      case 'addCategory': return addRow('categories', data);
      case 'addBill': return addRow('recurring', data);
      case 'transferBalance': return transferBalance(data);
      case 'magicAI': return processMagicAI(data);
      case 'analyzeAI': return analyzeFinancials(data);
      default: return errorResponse("Action not found");
    }
  } catch (err) {
    return errorResponse(err.message);
  }
}

function getSheetData(name) {
  const sheet = SS.getSheetByName(name);
  const rows = sheet.getDataRange().getValues();
  const headers = rows.shift();
  return rows.map(row => {
    let obj = {};
    headers.forEach((h, i) => obj[h] = row[i]);
    return obj;
  });
}

function addRow(sheetName, data) {
  const sheet = SS.getSheetByName(sheetName);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const id = data.id || Utilities.getUuid();
  const newRow = headers.map(h => h === 'id' ? id : (data[h] || ""));
  sheet.appendRow(newRow);
  return successResponse({ id, status: 'success' });
}

function addTransaction(data) {
  const res = addRow('transactions', data);
  updateWalletBalance(data.wallet_id, data.amount, data.type);
  if (data.recurring_id) {
    updateRecurringStatus(data.recurring_id);
  }
  return res;
}

function transferBalance(data) {
  const date = new Date().toISOString().slice(0, 10);
  // 1. Expense from source
  addRow('transactions', {
    amount: data.amount,
    description: "Transfer Out: " + (data.description || ""),
    type: 'expense',
    wallet_id: data.from_wallet_id,
    date: date
  });
  updateWalletBalance(data.from_wallet_id, data.amount, 'expense');

  // 2. Income to destination
  addRow('transactions', {
    amount: data.amount,
    description: "Transfer In: " + (data.description || ""),
    type: 'income',
    wallet_id: data.to_wallet_id,
    date: date
  });
  updateWalletBalance(data.to_wallet_id, data.amount, 'income');
  
  return successResponse({ status: 'success' });
}

function updateWalletBalance(walletId, amount, type) {
  const sheet = SS.getSheetByName('wallets');
  const rows = sheet.getDataRange().getValues();
  const multiplier = type === 'expense' ? -1 : 1;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][0] == walletId) {
      sheet.getRange(i + 1, 3).setValue(Number(rows[i][2]) + (Number(amount) * multiplier));
      break;
    }
  }
}

function updateRecurringStatus(id) {
  const sheet = SS.getSheetByName('recurring');
  const rows = sheet.getDataRange().getValues();
  const currentMonth = new Date().toISOString().slice(0, 7);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][0] == id) {
      sheet.getRange(i + 1, 6).setValue(currentMonth);
      break;
    }
  }
}

async function processMagicAI(data) {
  const API_KEY = "YOUR_GEMINI_API_KEY";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${API_KEY}`;
  
  const prompt = `Ekstrak data transaksi dari kalimat: "${data.text}".
  Kategori tersedia: ${JSON.stringify(data.categories.map(c => ({id: c.id, name: c.name})))}
  Dompet tersedia: ${JSON.stringify(data.wallets.map(w => ({id: w.id, name: w.name})))}
  Format JSON: {"amount": number, "description": string, "type": "expense"|"income", "category_id": string, "wallet_id": string}`;

  const payload = { contents: [{ parts: [{ text: prompt }] }] };
  const res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload) });
  const result = JSON.parse(res.getContentText());
  const text = result.candidates[0].content.parts[0].text.replace(/```json/g, '').replace(/```/g, '');
  return successResponse({ parsed: JSON.parse(text) });
}

function analyzeFinancials(data) {
  const API_KEY = "YOUR_GEMINI_API_KEY";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${API_KEY}`;
  const prompt = `Analisa singkat (Bahasa Indonesia): Pendapatan Rp${data.totalIncome}, Pengeluaran Rp${data.totalExpense}.`;
  
  const payload = { contents: [{ parts: [{ text: prompt }] }] };
  const res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload) });
  const result = JSON.parse(res.getContentText());
  return successResponse({ analysis: result.candidates[0].content.parts[0].text });
}

function successResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function errorResponse(msg) {
  return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: msg })).setMimeType(ContentService.MimeType.JSON);
}
```
