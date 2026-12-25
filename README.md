# Livsy

Real-time audience engagement platform for live polls, word clouds, moderated anonymous Q&A, timed quizzes, live reactions, stage display, CSV reports, and AI-powered session insights.

## Requirements

- **Node.js 20+**
- **PostgreSQL 14+** (local install, Docker, Neon, Supabase, or Cloud SQL)
- **Google Gemini API key** (optional — required only for AI Insights, AI Question Grouping, and AI moderation check)
- **Firebase project** with Google Sign-In enabled (`firebase-applet-config.json` is already included)

## Local Setup (after cloning from GitHub)

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Create your `.env` file**

   Copy `.env.example` to `.env`:

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

   Then fill in `.env`:
   - `DATABASE_URL` — your PostgreSQL connection string (for example `postgresql://postgres:yourpassword@localhost:5432/livsy`). If you leave `DATABASE_URL` blank, fill in `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, and `SQL_ADMIN_PASSWORD` instead.
   - `GEMINI_API_KEY` — your Gemini API key from Google AI Studio (optional; all non-AI features work without it).
   - `APP_URL` — `http://localhost:3000`
   - `PUBLIC_APP_URL` — optional HTTPS URL if you want phones to scan QR codes pointing to a deployed URL or tunnel (like ngrok/Cloudflare Tunnel).

3. **Create the PostgreSQL database**

   ```sql
   CREATE DATABASE livsy;
   ```

4. **Push the database schema**

   ```bash
   npm run db:push
   ```

5. **Allow `localhost` in Firebase Authentication**

   In the [Firebase Console](https://console.firebase.google.com/), open your project (`total-synthesis-3lhpf` in `firebase-applet-config.json`), go to **Authentication → Settings → Authorized domains**, and make sure `localhost` is listed (plus your custom domain when you deploy).

6. **Run the app locally (development)**

   ```bash
   npm run dev
   ```

   Open `http://localhost:3000` in your browser.

## Production Build & Run

```bash
npm run build
NODE_ENV=production npm start
```

On Windows PowerShell:

```powershell
npm run build
$env:NODE_ENV="production"; npm start
```

## Available Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Starts Express + WebSocket server with Vite middleware |
| `npm run build` | Builds the React frontend into `dist/` |
| `npm start` | Runs the server (serve built `dist/` when `NODE_ENV=production`) |
| `npm run db:push` | Pushes Drizzle schema changes to PostgreSQL |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |

## Notes for Deployment

- Never commit your `.env` file (it is already ignored in `.gitignore`).
- Set `NODE_ENV=production`, `DATABASE_URL` (or `SQL_*`), `GEMINI_API_KEY`, `APP_URL`, and `PUBLIC_APP_URL` in your hosting platform's environment variables.
- Optionally set `SESSION_COOKIE_SECRET` in production to keep signed moderation cookies valid across server restarts (otherwise a secure random key is generated in memory on startup).
- Add your production domain to **Firebase Console → Authentication → Settings → Authorized domains**.
