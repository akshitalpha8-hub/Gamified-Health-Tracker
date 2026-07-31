# Habit Quest

A playful, game-like habit tracker: daily check-ins, streaks, and a friends leaderboard.
Login is email OTP (6-digit code) or Google / GitHub, via Firebase Auth.

**Deploy target:** frontend on GitHub Pages, backend on Render.

## 1. Firebase setup (one-time, ~5 min)

1. Create a project at https://console.firebase.google.com
2. **Authentication → Sign-in method** → enable **Google** and **GitHub** (GitHub needs a Client ID/Secret from a GitHub OAuth App — Firebase's UI walks you through it).
3. **Project settings → General → Your apps → Web app** → copy the config object into `public/app.js` (replace the `firebaseConfig` placeholder).
4. **Project settings → Service accounts** → "Generate new private key" → you'll paste this JSON into Render as a secret file (step 2 below).
5. **Authentication → Settings → Authorized domains** → add your GitHub Pages domain once you have it (e.g. `yourname.github.io`), or Google/GitHub popups will fail.

## 2. Backend → Render

Repo includes `render.yaml`, so you can deploy via **Render → New → Blueprint**, point it at this repo, and it reads the config automatically. Or set up manually:

- **Root Directory:** `server`
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Environment variables:**
  ```
  SMTP_HOST=smtp.gmail.com
  SMTP_PORT=587
  SMTP_USER=youraddress@gmail.com
  SMTP_PASS=your-app-password
  SMTP_FROM=Habit Quest <youraddress@gmail.com>
  CLIENT_ORIGIN=https://yourname.github.io
  GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/serviceAccountKey.json
  ```
- **Secret Files:** add `serviceAccountKey.json` (Environment tab → Secret Files) with the full contents of the Firebase service account key from step 1.4 above.

Once deployed you'll get a URL like `https://habit-quest-api.onrender.com`.

## 3. Frontend → GitHub Pages

1. Push this repo to GitHub.
2. In `public/config.js`, set:
   ```js
   export const API_BASE = "https://habit-quest-api.onrender.com/api";
   ```
   (use your actual Render URL from step 2)
3. Repo → **Settings → Pages → Source: GitHub Actions**.
4. Push to `main` — `.github/workflows/deploy-pages.yml` builds and deploys the `public/` folder automatically. Your site will be at `https://<username>.github.io/<repo>/`.
5. Go back to Firebase (step 1.5) and Render (`CLIENT_ORIGIN`) and make sure both list this exact Pages URL.

## Local development

```bash
cd server
npm install
cp .env.example .env   # fill in SMTP + point GOOGLE_APPLICATION_CREDENTIALS at your key
npm start               # http://localhost:4000
```
```bash
cd public
npx serve .              # or: python3 -m http.server 5173
```
Set `public/config.js` back to `http://localhost:4000/api` while developing locally, and `CLIENT_ORIGIN` in `.env` to your local frontend URL.

## How it works

- **Login**: OTP → `POST /api/auth/send-otp` emails a code → `POST /api/auth/verify-otp` returns a Firebase custom token → client calls `signInWithCustomToken`. Google/GitHub sign in directly client-side via Firebase popups.
- **All `/api/habits` and `/api/friends` routes** require a Firebase ID token (`Authorization: Bearer <token>`), verified server-side with `firebase-admin`.
- **Data storage**: a single `server/data.json` file (auto-created) — no database to install. Swap in Postgres/Mongo later if you need it to scale past a prototype. Note: Render's free tier filesystem is ephemeral on redeploys, so data resets then — fine for a prototype, upgrade to a real DB before real users.
- **Streaks**: checking in today after checking in yesterday increments the streak; missing a day resets it to 1.
- **Friends**: invite by email (must already have signed in once), they get a pending request, accepting adds you to each other's leaderboard sorted by total streak across all habits.

## File map

```
render.yaml                        Render deploy config
.github/workflows/deploy-pages.yml GitHub Pages deploy workflow
server/
  server.js                        all API routes
  package.json
  .env.example
public/
  index.html                       login + dashboard markup
  style.css                        playful/game-style theme
  config.js                        backend URL (only file to edit per environment)
  app.js                           Firebase auth + API calls + rendering
```
