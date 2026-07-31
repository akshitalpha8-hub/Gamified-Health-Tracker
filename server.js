require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

// ---------- Firebase Admin ----------
// Uses GOOGLE_APPLICATION_CREDENTIALS from .env (path to your service account json)
admin.initializeApp({ credential: admin.credential.applicationDefault() });

// ---------- Tiny JSON "database" ----------
// Good enough for a small app / prototype. Swap for Postgres/Mongo later if you outgrow it.
const DB_PATH = path.join(__dirname, 'data.json');
function readDB() {
  if (!fs.existsSync(DB_PATH)) return { users: {}, otps: {} };
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}
function writeDB(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}
function getUser(db, uid) {
  if (!db.users[uid]) {
    db.users[uid] = { habits: [], friends: [], incomingRequests: [], email: null };
  }
  return db.users[uid];
}

// ---------- Mailer (for OTP codes) ----------
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: false,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
});

async function sendOtpEmail(email, code) {
  await transporter.sendMail({
    from: process.env.SMTP_FROM,
    to: email,
    subject: `${code} is your Habit Quest code`,
    text: `Your sign-in code is ${code}. It expires in 10 minutes.`,
    html: `<p style="font-size:16px">Your Habit Quest sign-in code:</p>
           <p style="font-size:32px;font-weight:700;letter-spacing:4px">${code}</p>
           <p style="color:#888">Expires in 10 minutes. Ignore this email if you didn't request it.</p>`,
  });
}

// ---------- App ----------
const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
app.use(express.json());

// --- Auth: request an OTP code by email ---
app.post('/api/auth/send-otp', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'email is required' });

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const db = readDB();
  db.otps[email] = { code, expires: Date.now() + 10 * 60 * 1000 };
  writeDB(db);

  try {
    await sendOtpEmail(email, code);
    res.json({ ok: true });
  } catch (err) {
    console.error('OTP email failed:', err.message);
    res.status(500).json({ error: 'Could not send email. Check SMTP settings in .env' });
  }
});

// --- Auth: verify the code, return a Firebase custom token to sign in with ---
app.post('/api/auth/verify-otp', async (req, res) => {
  const { email, code } = req.body;
  if (!email || !code) return res.status(400).json({ error: 'email and code are required' });

  const db = readDB();
  const record = db.otps[email];
  if (!record || record.code !== code || Date.now() > record.expires) {
    return res.status(401).json({ error: 'Invalid or expired code' });
  }
  delete db.otps[email];
  writeDB(db);

  try {
    let userRecord;
    try {
      userRecord = await admin.auth().getUserByEmail(email);
    } catch {
      userRecord = await admin.auth().createUser({ email, emailVerified: true });
    }
    const token = await admin.auth().createCustomToken(userRecord.uid);
    res.json({ token });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not create sign-in token' });
  }
});

// --- Middleware: verify Firebase ID token on every /api/* route below ---
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!idToken) return res.status(401).json({ error: 'Missing Authorization header' });
  try {
    const decoded = await admin.auth().verifyIdToken(idToken);
    req.uid = decoded.uid;
    req.email = decoded.email;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' });
  }
}
app.use('/api/habits', requireAuth);
app.use('/api/friends', requireAuth);
app.use('/api/me', requireAuth);

// --- Me ---
app.get('/api/me', (req, res) => {
  const db = readDB();
  const user = getUser(db, req.uid);
  user.email = req.email;
  writeDB(db);
  res.json({ uid: req.uid, email: req.email });
});

// --- Habits ---
function dateKey(d = new Date()) {
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}
function daysBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}

app.get('/api/habits', (req, res) => {
  const db = readDB();
  res.json(getUser(db, req.uid).habits);
});

app.post('/api/habits', (req, res) => {
  const { name, emoji } = req.body;
  if (!name) return res.status(400).json({ error: 'name is required' });
  const db = readDB();
  const user = getUser(db, req.uid);
  const habit = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    emoji: emoji || '✨',
    streak: 0,
    best: 0,
    lastCheckIn: null,
  };
  user.habits.push(habit);
  writeDB(db);
  res.status(201).json(habit);
});

app.post('/api/habits/:id/checkin', (req, res) => {
  const db = readDB();
  const user = getUser(db, req.uid);
  const habit = user.habits.find((h) => h.id === req.params.id);
  if (!habit) return res.status(404).json({ error: 'Habit not found' });

  const today = dateKey();
  if (habit.lastCheckIn === today) {
    return res.json({ habit, already: true });
  }
  const gap = habit.lastCheckIn ? daysBetween(habit.lastCheckIn, today) : null;
  habit.streak = gap === 1 ? habit.streak + 1 : 1;
  habit.best = Math.max(habit.best, habit.streak);
  habit.lastCheckIn = today;

  writeDB(db);
  res.json({ habit, already: false });
});

app.delete('/api/habits/:id', (req, res) => {
  const db = readDB();
  const user = getUser(db, req.uid);
  user.habits = user.habits.filter((h) => h.id !== req.params.id);
  writeDB(db);
  res.json({ ok: true });
});

// --- Friends & leaderboard ---
app.get('/api/friends', (req, res) => {
  const db = readDB();
  const user = getUser(db, req.uid);
  const friends = user.friends.map((uid) => {
    const f = getUser(db, uid);
    const totalStreak = f.habits.reduce((sum, h) => sum + h.streak, 0);
    return { uid, email: f.email, totalStreak, habitCount: f.habits.length };
  });
  friends.sort((a, b) => b.totalStreak - a.totalStreak);
  res.json({ friends, incomingRequests: user.incomingRequests });
});

app.post('/api/friends/invite', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'email is required' });
  try {
    const target = await admin.auth().getUserByEmail(email);
    if (target.uid === req.uid) return res.status(400).json({ error: "That's you!" });
    const db = readDB();
    const targetUser = getUser(db, target.uid);
    if (!targetUser.incomingRequests.includes(req.uid)) {
      targetUser.incomingRequests.push(req.uid);
    }
    writeDB(db);
    res.json({ ok: true });
  } catch {
    res.status(404).json({ error: 'No Habit Quest user with that email yet' });
  }
});

app.post('/api/friends/accept', (req, res) => {
  const { uid: fromUid } = req.body;
  const db = readDB();
  const user = getUser(db, req.uid);
  const other = getUser(db, fromUid);
  user.incomingRequests = user.incomingRequests.filter((id) => id !== fromUid);
  if (!user.friends.includes(fromUid)) user.friends.push(fromUid);
  if (!other.friends.includes(req.uid)) other.friends.push(req.uid);
  writeDB(db);
  res.json({ ok: true });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Habit Quest API running on http://localhost:${PORT}`));
