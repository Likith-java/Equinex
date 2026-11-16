// ---------------------------------------------------------------------------
// Equinex front-end auth, connected to the Node/Express/MongoDB backend.
// Signup and login call the backend; the session (token + user) is kept in
// sessionStorage, or localStorage when "Keep me signed in" is checked.
// ---------------------------------------------------------------------------

const API_URL = "http://localhost:5000/api/auth";
const SESSION_KEY = "equinex-session";
const TOKEN_KEY = "equinex-token";
const USER_KEY = "equinex-user";

export const AUTH_EVENT = "equinex-auth-change";

const notify = () => window.dispatchEvent(new Event(AUTH_EVENT));

const readJSON = (key, fallback) => {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
};

// ----- session helpers --------------------------------------------------------
const getSessionId = () =>
  sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);

const clearSession = () => {
  [sessionStorage, localStorage].forEach((store) => {
    store.removeItem(SESSION_KEY);
    store.removeItem(TOKEN_KEY);
    store.removeItem(USER_KEY);
  });
};

const startSession = (user, token, remember) => {
  clearSession();
  const store = remember ? localStorage : sessionStorage;
  store.setItem(SESSION_KEY, user.id);
  store.setItem(TOKEN_KEY, token);
  store.setItem(USER_KEY, JSON.stringify(user));
};

export const getToken = () =>
  sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);

export function getCurrentUser() {
  const raw = sessionStorage.getItem(USER_KEY) || localStorage.getItem(USER_KEY);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export const isLoggedIn = () => getCurrentUser() !== null && Boolean(getToken());

export const getFirstName = (user) =>
  String(user?.fullName || "").trim().split(/\s+/)[0] || "there";

// ----- phone rule -------------------------------------------------------------
export const PHONE_ERROR = "Phone number must be exactly 10 digits.";
export const validatePhone = (phone) =>
  /^[0-9]{10}$/.test(String(phone || "")) ? "" : PHONE_ERROR;

// ----- username rules ---------------------------------------------------------
export const USERNAME_HINT =
  "Username: 4-20 characters, starts with a letter, only letters, numbers and underscores (_). Must be unique.";

export function validateUsername(username) {
  const value = String(username || "").trim();
  if (value.length < 4 || value.length > 20) return "Username must be 4-20 characters long.";
  if (!/^[A-Za-z]/.test(value)) return "Username must start with a letter.";
  if (!/^[A-Za-z0-9_]+$/.test(value)) {
    return "Username can only contain letters, numbers and underscores (_).";
  }
  return "";
}

// ----- password rules ---------------------------------------------------------
export const PASSWORD_HINT =
  "Min. 8 characters, starting with a capital letter, including a number and at least one special character.";

export function validatePassword(password) {
  const value = String(password || "");
  if (value.length < 8) return "Password must be at least 8 characters long.";
  if (!/^[A-Z]/.test(value)) return "Password must begin with a capital letter (A-Z).";
  if (!/[0-9]/.test(value)) return "Password must include at least one number.";
  if (!/[^A-Za-z0-9]/.test(value)) return "Password must include at least one special character (e.g. !, @, #, or $).";
  return "";
}

// ----- signup -----------------------------------------------------------------
export async function signUp(details) {
  try {
    const res = await fetch(`${API_URL}/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(details),
    });
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.message || "Signup failed." };

    // Account created, so log the user in right away.
    return await login(details.email, details.password, false);
  } catch {
    return { ok: false, error: "Cannot reach the server. Is the backend running?" };
  }
}

// ----- login ------------------------------------------------------------------
// "identifier" can be either the account's email address or its username.
export async function login(identifier, password, remember = false) {
  try {
    const res = await fetch(`${API_URL}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password, rememberMe: remember }),
    });
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.message || "Login failed." };

    startSession(data.user, data.token, remember);
    notify();
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: "Cannot reach the server. Is the backend running?" };
  }
}

export function logout() {
  clearSession();
  notify();
}


export async function updateCurrentUser(changes) {
  if (!getCurrentUser()) return { ok: false, error: "You are not logged in." };

  try {
    const res = await fetch(`${API_URL}/profile`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify(changes),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.message || "Could not save your profile." };

    // Keep the saved session copy in sync with the database
    const store = sessionStorage.getItem(USER_KEY) ? sessionStorage : localStorage;
    store.setItem(USER_KEY, JSON.stringify(data.user));
    notify();
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: "Cannot reach the server. Is the backend running?" };
  }
}

export async function changePassword(currentPassword, newPassword) {
  try {
    const res = await fetch(`${API_URL}/change-password`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.message || "Could not update password." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Cannot reach the server. Is the backend running?" };
  }
}

// ----- per-user storage helpers -----------------------------------------------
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