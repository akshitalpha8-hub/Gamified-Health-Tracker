import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithCustomToken, signInWithPopup,
  GoogleAuthProvider, GithubAuthProvider, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { API_BASE } from "./config.js";

// ---- Fill this in with your Firebase project's web config ----
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

let pendingEmail = "";

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
function show(el) { el.classList.remove("hidden"); }
function hide(el) { el.classList.add("hidden"); }

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  show(el);
  clearTimeout(toast._t);
  toast._t = setTimeout(() => hide(el), 2200);
}

async function apiFetch(path, options = {}) {
  const user = auth.currentUser;
  const idToken = user ? await user.getIdToken() : null;
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json();
}

// ---------- Login view wiring ----------
$("send-otp-btn").addEventListener("click", async () => {
  const email = $("email-input").value.trim();
  if (!email) return;
  try {
    await apiFetchNoAuth("/auth/send-otp", { method: "POST", body: JSON.stringify({ email }) });
    pendingEmail = email;
    $("otp-email-echo").textContent = email;
    hide($("otp-step-email"));
    show($("otp-step-code"));
    hideError();
  } catch (err) {
    showError(err.message);
  }
});

$("verify-otp-btn").addEventListener("click", async () => {
  const code = $("code-input").value.trim();
  if (!code) return;
  try {
    const { token } = await apiFetchNoAuth("/auth/verify-otp", {
      method: "POST",
      body: JSON.stringify({ email: pendingEmail, code }),
    });
    await signInWithCustomToken(auth, token);
  } catch (err) {
    showError(err.message);
  }
});

$("back-to-email-btn").addEventListener("click", () => {
  hide($("otp-step-code"));
  show($("otp-step-email"));
  hideError();
});

$("google-btn").addEventListener("click", async () => {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (err) {
    showError(err.message);
  }
});

$("github-btn").addEventListener("click", async () => {
  try {
    await signInWithPopup(auth, new GithubAuthProvider());
  } catch (err) {
    showError(err.message);
  }
});

$("logout-btn").addEventListener("click", () => signOut(auth));

function showError(msg) {
  const el = $("login-error");
  el.textContent = msg;
  show(el);
}
function hideError() { hide($("login-error")); }

async function apiFetchNoAuth(path, options) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json();
}

// ---------- Auth state ----------
onAuthStateChanged(auth, async (user) => {
  if (user) {
    hide($("login-view"));
    show($("app-view"));
    $("user-email").textContent = user.email || "";
    await loadHabits();
    await loadFriends();
  } else {
    show($("login-view"));
    hide($("app-view"));
    $("email-input").value = "";
    $("code-input").value = "";
    hide($("otp-step-code"));
    show($("otp-step-email"));
  }
});

// ---------- Habits ----------
const EMOJIS = ["💪", "📚", "💧", "🧘", "🏃", "🎯", "🌱", "😴"];

async function loadHabits() {
  const habits = await apiFetch("/habits");
  renderHabits(habits);
}

function renderHabits(habits) {
  const list = $("habit-list");
  list.innerHTML = "";
  $("empty-habits").classList.toggle("hidden", habits.length > 0);

  const today = new Date().toISOString().slice(0, 10);
  habits.forEach((h) => {
    const checkedInToday = h.lastCheckIn === today;
    const li = document.createElement("li");
    li.className = "habit-card" + (checkedInToday ? " checked-in" : "");
    li.innerHTML = `
      <div class="habit-left">
        <span class="habit-emoji">${h.emoji}</span>
        <div>
          <div class="habit-name">${escapeHtml(h.name)}</div>
          <div class="habit-meta">
            <span class="streak-pill">🔥 ${h.streak} day${h.streak === 1 ? "" : "s"}</span>
            ${h.best > h.streak ? `<span style="margin-left:6px">best ${h.best}</span>` : ""}
          </div>
        </div>
      </div>
      <div class="habit-actions">
        <button class="btn checkin-btn ${checkedInToday ? "done" : ""}" data-id="${h.id}">
          ${checkedInToday ? "Done today ✓" : "Check in"}
        </button>
        <button class="delete-btn" data-delete="${h.id}" title="Delete habit">✕</button>
      </div>`;
    list.appendChild(li);
  });

  list.querySelectorAll(".checkin-btn:not(.done)").forEach((btn) => {
    btn.addEventListener("click", () => checkIn(btn.dataset.id, btn));
  });
  list.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", () => deleteHabit(btn.dataset.delete));
  });
}

async function checkIn(id, btn) {
  try {
    const { habit, already } = await apiFetch(`/habits/${id}/checkin`, { method: "POST" });
    if (!already) {
      btn.classList.add("pulse");
      toast(`🔥 ${habit.streak}-day streak on "${habit.name}"!`);
    }
    await loadHabits();
    await loadFriends();
  } catch (err) {
    toast(err.message);
  }
}

async function deleteHabit(id) {
  await apiFetch(`/habits/${id}`, { method: "DELETE" });
  await loadHabits();
}

$("add-habit-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("new-habit-name");
  const name = input.value.trim();
  if (!name) return;
  const emoji = EMOJIS[Math.floor(Math.random() * EMOJIS.length)];
  await apiFetch("/habits", { method: "POST", body: JSON.stringify({ name, emoji }) });
  input.value = "";
  await loadHabits();
});

// ---------- Friends ----------
async function loadFriends() {
  const { friends, incomingRequests } = await apiFetch("/friends");
  renderFriends(friends, incomingRequests);
}

function renderFriends(friends, requests) {
  const lb = $("leaderboard-list");
  lb.innerHTML = "";
  $("empty-friends").classList.toggle("hidden", friends.length > 0);
  friends.forEach((f, i) => {
    const li = document.createElement("li");
    li.className = "leaderboard-row";
    li.innerHTML = `<span class="rank">#${i + 1}</span><span class="lb-name">${escapeHtml(f.email || "Player")}</span><span class="lb-streak">🔥 ${f.totalStreak}</span>`;
    lb.appendChild(li);
  });

  const reqBlock = $("requests-block");
  const reqList = $("requests-list");
  reqList.innerHTML = "";
  if (requests && requests.length) {
    show(reqBlock);
    requests.forEach((uid) => {
      const li = document.createElement("li");
      li.className = "request-row";
      li.innerHTML = `<span>New friend request</span><button class="accept-btn" data-uid="${uid}">Accept</button>`;
      reqList.appendChild(li);
    });
    reqList.querySelectorAll(".accept-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await apiFetch("/friends/accept", { method: "POST", body: JSON.stringify({ uid: btn.dataset.uid }) });
        await loadFriends();
      });
    });
  } else {
    hide(reqBlock);
  }
}

$("invite-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("invite-email");
  const email = input.value.trim();
  if (!email) return;
  try {
    await apiFetch("/friends/invite", { method: "POST", body: JSON.stringify({ email }) });
    toast(`Invite sent to ${email}`);
    input.value = "";
  } catch (err) {
    toast(err.message);
  }
});

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}
