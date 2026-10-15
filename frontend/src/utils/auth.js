// ---------------------------------------------------------------------------
// Equinex front-end account store.
//
// There is no backend yet, so accounts live in this browser's localStorage.
// Every function here has the same shape a real API call would have, so when
// the backend team is ready you only need to replace the bodies of
// signUp / login / logout / updateCurrentUser / changePassword with fetch()
// calls - no page needs to change.
// ---------------------------------------------------------------------------

const USERS_KEY = "equinex-users";
const SESSION_KEY = "equinex-session";

export const AUTH_EVENT = "equinex-auth-change";

// The login lasts until the browser/tab is closed, so the site always opens on
// the Login page. Only "Remember me" keeps it in localStorage.
const getSessionId = () =>
  sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);

const startSession = (id, remember) => {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, id);
};

const readJSON = (key, fallback) => {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
};

const notify = () => window.dispatchEvent(new Event(AUTH_EVENT));

// Passwords are never stored in plain text (SHA-256 + app salt).
// NOTE: a real backend must hash with bcrypt/argon2 - this is only a stand-in.
async function hashPassword(password) {
  const text = `equinex:${password}`;
  if (window.crypto?.subtle) {
    const bytes = new TextEncoder().encode(text);
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return btoa(unescape(encodeURIComponent(text)));
}

const getUsers = () => {
  const users = readJSON(USERS_KEY, []);
  return Array.isArray(users) ? users : [];
};

const saveUsers = (users) =>
  localStorage.setItem(USERS_KEY, JSON.stringify(users));

// Never hand the password hash to the UI.
const publicUser = (user) => {
  if (!user) return null;
  // eslint-disable-next-line no-unused-vars
  const { passwordHash, ...safe } = user;
  return safe;
};

const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

export function getCurrentUser() {
  const id = getSessionId();
  if (!id) return null;
  return publicUser(getUsers().find((user) => user.id === id));
}

export const isLoggedIn = () => getCurrentUser() !== null;

export const getFirstName = (user) =>
  String(user?.fullName || "").trim().split(/\s+/)[0] || "there";

export async function signUp(details) {
  const email = normalizeEmail(details.email);
  const users = getUsers();

  if (users.some((user) => user.email === email)) {
    return { ok: false, error: "An account with this email already exists. Please log in." };
  }

  const { password, confirmPassword, ...profile } = details;
  void confirmPassword;

  const user = {
    ...profile,
    id:
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    fullName: String(details.fullName || "").trim(),
    email,
    passwordHash: await hashPassword(password),
    createdAt: new Date().toISOString(),
  };

  saveUsers([...users, user]);
  startSession(user.id, false);
  notify();
  return { ok: true, user: publicUser(user) };
}

export async function login(email, password, remember = false) {
  const user = getUsers().find((item) => item.email === normalizeEmail(email));
  const hash = await hashPassword(password);

  if (!user || user.passwordHash !== hash) {
    return { ok: false, error: "Incorrect email or password." };
  }

  startSession(user.id, remember);
  notify();
  return { ok: true, user: publicUser(user) };
}

export function logout() {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  notify();
}

export function updateCurrentUser(changes) {
  const id = getSessionId();
  const users = getUsers();
  const index = users.findIndex((user) => user.id === id);
  if (index === -1) return { ok: false, error: "You are not logged in." };

  if (changes.email !== undefined) {
    const email = normalizeEmail(changes.email);
    if (users.some((user, i) => i !== index && user.email === email)) {
      return { ok: false, error: "That email is already used by another account." };
    }
    changes = { ...changes, email };
  }

  users[index] = { ...users[index], ...changes };
  saveUsers(users);
  notify();
  return { ok: true, user: publicUser(users[index]) };
}

export async function changePassword(currentPassword, newPassword) {
  const id = getSessionId();
  const users = getUsers();
  const index = users.findIndex((user) => user.id === id);
  if (index === -1) return { ok: false, error: "You are not logged in." };

  if (users[index].passwordHash !== (await hashPassword(currentPassword))) {
    return { ok: false, error: "Your current password is incorrect." };
  }

  users[index].passwordHash = await hashPassword(newPassword);
  saveUsers(users);
  return { ok: true };
}

// ----- per-user storage helpers --------------------------------------------
// History, calendar notes, snapshots etc. are saved separately for every
// account, so two people using the same browser never see each other's data.

export function userKey(base) {
  const id = getSessionId() || "guest";
  return `${base}:${id}`;
}

export function readUserJSON(base, fallback) {
  return readJSON(userKey(base), fallback);
}

export function writeUserJSON(base, value) {
  localStorage.setItem(userKey(base), JSON.stringify(value));
}

export function removeUserKey(base) {
  localStorage.removeItem(userKey(base));
}
