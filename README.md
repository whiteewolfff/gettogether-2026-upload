# GET TOGETHER 2026 – Event Photo & Video Upload Website
**99 Years of Legacy: The Prelude to a Century · Lokal ng Maliwalo**

A public, no-login website where attendees upload photos and videos from the Year-End Get Together.
Every file is stored privately and delivered automatically to **your Telegram chat/group** through the Telegram Bot API.

---------------------------------------------------------------------

## 1. Architecture

```
 Visitor phone/laptop                       Your server (one Node process + PostgreSQL + a persistent disk)
┌───────────────────┐  1. POST /api/submissions        ┌──────────────────────────────────────────────┐
│ Next.js page      │ ───────────────────────────────▶ │ validates names/sizes/types, CAPTCHA, limits │
│  - drag & drop    │  2. PUT  /api/uploads/:id (4 MB  │ streams every chunk to the private disk      │
│  - previews       │     chunks, resumable, retried)  │ (never buffered in RAM)                      │
│  - live status    │  3. POST /api/uploads/:id/complete│ checks real file bytes, SHA-256, de-dupes    │
│  - 2 countdowns   │ ◀── polls /api/submissions/:id ─ │ → status "queued" (safely accepted)          │
└───────────────────┘                                  │                                              │
                                                       │  Background worker (starts with the server)  │
                                                       │  PostgreSQL queue (FOR UPDATE SKIP LOCKED)   │
                                                       │  → albums (≤10 photos/videos) or single files│
                                                       │  → retries with back-off, honours 429        │
                                                       │  → oversize files: signed private link       │
                                                       └───────────────┬──────────────────────────────┘
                                                                       ▼
                                                            Telegram Bot API → your chat / group
```

* **Frontend**: Next.js (App Router) + Tailwind, royal-blue/gold theme, one tiny client bundle, no heavy libraries.
* **Queue**: the `media_files` table *is* the queue (statuses `uploading → processing → queued → sending → sent | failed`).
  The worker is started by `src/instrumentation.ts`, so visitors can close the browser after files are "queued".
* **Storage**: private folder `STORAGE_DIR` (never served statically). Originals are kept unless you enable the retention policy.
* **Why not Vercel/Netlify?** Serverless platforms cap request bodies (~4.5 MB), time out long requests, have no persistent disk and cannot run a
  background worker. This project needs a **long-running Node server with a persistent disk** (VPS, Railway, Render, Fly.io, DigitalOcean…).

### Honest limits (read this)
| Topic | Reality |
|---|---|
| Telegram per-file limit | Standard Bot API: **50 MB** upload (photos-as-photos 10 MB). Bigger files are **not** dropped: the original stays in storage and a **private, time-limited download link** is posted to Telegram instead (`DOWNLOAD_LINK_TTL_HOURS`, default 72 h). |
| Bigger direct uploads | Run a [self-hosted Telegram Bot API server](https://github.com/tdlib/telegram-bot-api) and set `TELEGRAM_API_BASE_URL` + `TELEGRAM_MAX_UPLOAD_MB=2000`. |
| Files per submission | No small cap (default safety limit 1000 per batch; visitors can send more batches). Real limit = your disk space. The site refuses new uploads when free disk < `MIN_FREE_DISK_MB`. |
| Size per file | Default 4 GB (`MAX_FILE_SIZE_MB`). Uploads are chunked and resumable. If you put Cloudflare in front, its free plan allows 100 MB per *request* – our chunks are 4 MB, so this is fine. |
| Rate limiting | In-memory per process (fine for a single instance, which is what the worker design expects). |
| Multiple instances | Run **one** instance (the queue worker assumes this). If you must scale web instances, set `WORKER_ENABLED=false` on all but one **and** share the same disk. |

---------------------------------------------------------------------

## 2. What you must provide (I never invent credentials)

| Variable | Where to get it |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Chat with **@BotFather** → `/newbot` → copy the token. |
| `TELEGRAM_CHAT_ID` | See "Telegram setup" below. |
| `DATABASE_URL` | Your PostgreSQL connection string (the host usually provides it). |
| `APP_URL` | Your final public `https://…` address. |
| `SIGNING_SECRET` | Run `openssl rand -hex 32`. |
| *(optional)* `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Free at dash.cloudflare.com → Turnstile → Add widget. Enables the CAPTCHA. |
| *(optional)* `TELEGRAM_CONTACT_USERNAME` | Your Telegram @username (no @) – shows an "Open Telegram" button under the QR code. |

Copy `.env.example` to `.env` and fill it in. **Never commit `.env`.** None of these values reach the browser (the Turnstile *site* key is public by design).

### Telegram setup
1. In Telegram open **@BotFather** → `/newbot` → choose name/username → copy the **token**.
2. Create a **private group** for the uploads (or use a 1-to-1 chat) and **add your bot** to it. In a group, make the bot an admin (or at least allow it to post/send media).
3. Send any message in the group.
4. Open `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` in a browser and find `"chat":{"id":-100123456789,…}`. That number (including the minus sign) is `TELEGRAM_CHAT_ID`.
   For a private 1-to-1 chat: press **Start** on your bot, send it a message, then use `getUpdates` the same way (positive number).
5. Forum/topic groups: set `TELEGRAM_MESSAGE_THREAD_ID` to the topic id (`message_thread_id` in `getUpdates`).
6. To change the destination later: edit `TELEGRAM_CHAT_ID` (and thread id), restart. Files still waiting in the queue go to the new destination.

If the token/chat is wrong, **no files are lost**: they stay "Queued" (retrying every 5 minutes without using up attempts) until you fix the setting.

### Your Telegram QR code image
Save the **original** QR image you supplied as `public/telegram-qr.png` (jpg/webp also work, name `telegram-qr.*`).
It is displayed exactly as-is (no cropping, filters or redrawing). Until the file exists, the page shows a neutral placeholder.
*(The image file itself was not accessible to the build tooling, so it must be copied in by you.)*
Also double-check the username printed in your QR image before setting `TELEGRAM_CONTACT_USERNAME`.

---------------------------------------------------------------------

## 3. Run locally
```bash
npm install
cp .env.example .env        # fill in DATABASE_URL + Telegram values
npm run build && npm start  # tables are created automatically at start-up (drizzle/ migrations)
# or: npm run dev
```
The first start applies the SQL in `drizzle/` automatically. You can also run `npx drizzle-kit push`.

**Testing without a real bot:** `node scripts/mock-telegram.mjs` starts a fake Bot API on :8081.
Start the app with `TELEGRAM_API_BASE_URL=http://127.0.0.1:8081 TELEGRAM_BOT_TOKEN=1:test TELEGRAM_CHAT_ID=1` and upload files –
the mock prints every request (use `FAIL_FIRST=2` to simulate Telegram 429 errors and watch retries).

## 4. Deploy to production (Railway / Render / Fly.io / any VPS)
1. Push this repo to GitHub.
2. Create a **Web Service** from the repo (Node 20+). Build: `npm install && npm run build`. Start: `npm start`.
3. Add a **PostgreSQL** database and set `DATABASE_URL`.
4. Attach a **persistent volume/disk** (size ≥ the expected media, e.g. 20–50 GB) mounted at e.g. `/data` and set `STORAGE_DIR=/data/uploads`.
5. Set all variables from section 2 (`APP_URL` = the https URL you are given or your custom domain).
6. HTTPS is provided automatically by these platforms (on a VPS use Caddy or nginx + Let's Encrypt; behind a proxy keep `X-Forwarded-For` so rate limiting sees real IPs; allow request bodies ≥ 8 MB and long timeouts).
7. Point an uptime monitor (UptimeRobot, Better Stack) at `https://YOUR-URL/api/health`.
8. Share the one public URL / QR code with attendees. No accounts needed.

## 5. Changing event dates, limits and behaviour
All in environment variables (restart afterwards) – see `.env.example`:

| Want to change… | Variable |
|---|---|
| Event date/time (keep the UTC offset!) | `EVENT_TIMESTAMP=2026-12-28T17:00:00-05:00` |
| How the event time is printed | `EVENT_DISPLAY_TIMEZONE`, `EVENT_TIMEZONE_LABEL` |
| Road to Centennial target | `CENTENNIAL_TIMESTAMP=2027-05-08T00:00:00+08:00`, `CENTENNIAL_TIMEZONE` |
| Telegram destination | `TELEGRAM_CHAT_ID`, `TELEGRAM_MESSAGE_THREAD_ID` |
| Max file size / Telegram direct limit | `MAX_FILE_SIZE_MB`, `TELEGRAM_MAX_UPLOAD_MB` |
| Delete files after delivery | `RETENTION_AFTER_DELIVERY_HOURS` (`-1` keep forever, `0` immediately, `N` hours later) |

Countdowns use absolute timestamps (not the visitor's time zone) and correct for a wrong device clock using the server clock.
The Manila equivalent of the event is calculated automatically (5:00 PM EST = December 29, 2026 – 6:00 AM Asia/Manila).

## 6. Security summary
* Bot token and all secrets live only in server environment variables; error logs are scrubbed of the token.
* File names, extensions, MIME and the **real file bytes (magic numbers)** are validated; originals are stored under random IDs (no path traversal).
* Rate limiting per IP, honeypot field, optional Cloudflare Turnstile CAPTCHA, SHA-256 de-duplication, idempotent "complete" and "retry" endpoints (no double delivery).
* Media is private: no gallery, storage is not web-accessible; the only download path is an HMAC-signed, expiring link used for oversize files.
* Consent notice is shown next to the send button.

## 7. Monitoring & troubleshooting
* `GET /api/health` → DB status, whether Telegram is configured, queue counts by status, free disk.
* Server logs: lines prefixed `[gt26]` (delivery started, album delivered, errors – never credentials).
* Files stuck in `queued`: Telegram not configured/wrong chat id (check `/api/health`), or waiting for back-off.
* Files `failed`: visitors see a **Retry** button; or in SQL: `update media_files set status='queued', attempts=0 where status='failed';`
* Delivery is "at least once": in the rare event of a crash exactly between Telegram accepting a file and the database update, one file could be sent twice.

## 8. Project map
```
src/app/page.tsx              page (hero, upload, countdowns, Telegram QR)
src/components/Uploader.tsx   drag & drop, previews, chunked resumable upload, live status
src/components/Countdown.tsx  real-time countdowns
src/app/api/…                 submissions, uploads (chunks + complete), files/retry, download (signed), health
src/lib/worker.ts             queue worker, retries, albums, retention
src/lib/telegram.ts           Telegram Bot API client (streams files from disk)
src/config/event.ts           event dates (env driven)
drizzle/                      SQL migrations (applied automatically at start)
```
