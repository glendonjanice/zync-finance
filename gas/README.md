# Zync - Google Apps Script Setup Guide

Aplikasi Zync memakai Google Apps Script sebagai Web App UI + API, dan Google Sheets sebagai database.

## 1. Persiapan Google Sheet
Buat Google Sheet baru dan siapkan Tab (Sheet) berikut dengan baris pertama sebagai Header:

Gunakan nama tab huruf kecil berikut agar cocok dengan `gas/Code.gs`.

### Tab: `transactions`
- Headers: `id`, `amount`, `description`, `type`, `category_id`, `wallet_id`, `recurring_id`, `date`, `is_recurring`, `created_at`

### Tab: `wallets`
- Headers: `id`, `name`, `balance`, `icon`, `type`, `color`, `is_default`, `created_at`
- Isi saldo awal (contoh: id="W1", name="Dompet", balance=0, ...)

### Tab: `categories`
- Headers: `id`, `name`, `icon`, `color`, `type`, `budget_limit`

### Tab: `recurring`
- Headers: `id`, `name`, `amount`, `due_date`, `category_id`, `last_processed_month`, `is_active`

### Tab: `goals`
- Headers: `id`, `name`, `target_amount`, `current_amount`, `deadline`, `color`

## 2. Setup Google Apps Script
1. Di Google Sheet Anda, klik **Extensions** > **Apps Script**.
2. Salin isi file `gas/Code.gs` ke file `Code.gs` di editor Apps Script.
3. Buat file HTML baru bernama `App`, lalu salin isi file `gas/App.html` ke file tersebut.
4. Ganti `YOUR_SPREADSHEET_ID_HERE` dengan ID Google Sheet Anda (ada di URL: `https://docs.google.com/spreadsheets/d/[ID_DISINI]/edit`).
5. Ganti `YOUR_GEMINI_API_KEY` dengan API Key dari Google AI Studio, atau lebih aman simpan di **Project Settings > Script properties** dengan nama `GEMINI_API_KEY`.

## 3. Deploy
1. Klik **Deploy** > **New Deployment**.
2. Pilih type **Web App**.
3. Set **Execute as** ke "Me".
4. Set **Who has access** ke "Anyone with Google Account" atau sesuaikan.
5. Klik **Deploy** dan copy URL Web App yang muncul.

## 4. Build UI Untuk Apps Script
Jika UI React berubah, jalankan:

```bash
npm run build:gas
```

Command ini akan membuat ulang `gas/App.html` berisi CSS dan JavaScript inline, sehingga bisa ditempel langsung ke file HTML Apps Script.

## 5. Preview Lokal Opsional
Untuk preview lokal yang tetap memakai API Apps Script, set URL web app di `.env.local`:

```env
VITE_GAS_URL="https://script.google.com/macros/s/DEPLOYMENT_ID/exec"
```

Lalu jalankan `npm run build` atau `npm run dev`.

Catatan sinkronisasi: web akan membaca ulang data dari Google Sheets setiap 15 detik. Jadi perubahan langsung di Sheet akan muncul otomatis di dashboard tanpa reload manual, dengan jeda pendek.
