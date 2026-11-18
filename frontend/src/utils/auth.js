// ---------------------------------------------------------------------------
// Equinex Authentication & Account Store.
// Connected to Express.js & MongoDB Atlas Backend API on port 5000.
// ---------------------------------------------------------------------------

const API_BASE_URL =
  import.meta.env?.VITE_API_BASE_URL !== undefined && import.meta.env.VITE_API_BASE_URL !== ""
    ? import.meta.env.VITE_API_BASE_URL
    : "http://localhost:5000";

const USERS_KEY = "equinex-users";
const SESSION_KEY = "equinex-session";
const TOKEN_KEY = "equinex-token";
const CURRENT_USER_KEY = "equinex-current-user";

export const AUTH_EVENT = "equinex-auth-change";

// Check session / token
export const getToken = () =>
  sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);

const getSessionId = () =>
  sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);

export const getAuthHeaders = () => {
  const token = getToken();
  return token
    ? { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
    : { "Content-Type": "application/json" };
};

const startSession = (user, token, remember) => {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(CURRENT_USER_KEY);
  localStorage.removeItem(CURRENT_USER_KEY);

  const storage = remember ? localStorage : sessionStorage;
  const id = user.id || user._id;
  storage.setItem(SESSION_KEY, id);
  if (token) storage.setItem(TOKEN_KEY, token);
  storage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
};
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

const getUsers = () => {
  const users = readJSON(USERS_KEY, []);
  return Array.isArray(users) ? users : [];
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

const publicUser = (user) => {
  if (!user) return null;
  // eslint-disable-next-line no-unused-vars
  const { password, passwordHash, ...safe } = user;
  return safe;
};

const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

// ----- Phone Validation ----------------------------------------------------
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

// ----- Username Validation -------------------------------------------------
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

export function getCurrentUser() {
  const storedUser =
    sessionStorage.getItem(CURRENT_USER_KEY) || localStorage.getItem(CURRENT_USER_KEY);
  if (storedUser) {
    try {
      return JSON.parse(storedUser);
    } catch {
      // ignore
    }
  }

  const id = getSessionId();
  if (!id) return null;
  return publicUser(getUsers().find((user) => user.id === id || user._id === id));
}

export const isLoggedIn = () => Boolean(getToken() && getCurrentUser());

export const getFirstName = (user) =>
  String(user?.fullName || "").trim().split(/\s+/)[0] || "there";

// ----- Register (Sign Up) ---------------------------------------------------
export async function signUp(details) {
  const email = normalizeEmail(details.email);
  const phoneProblem = validatePhone(details.phone);
  if (phoneProblem) return { ok: false, error: phoneProblem };

  const usernameProblem = validateUsername(details.username);
  if (usernameProblem) return { ok: false, error: usernameProblem };

  const passwordProblem = validatePassword(details.password);
  if (passwordProblem) return { ok: false, error: passwordProblem };

  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: String(details.fullName || "").trim(),
        email,
        username: String(details.username || "").trim(),
        password: details.password,
        phone: details.phone || "",
        dob: details.dob || "",
        gender: details.gender || "",
        city: details.city || "",
        experience: details.experience || "Beginner",
        horizon: details.horizon || "Medium term",
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.ok) {
      return {
        ok: false,
        error: data.message || "Registration failed. Please check your details.",
      };
    }

    startSession(data.user, data.token, false);
    notify();
    return { ok: true, user: data.user };
  } catch (err) {
    console.error("Backend register error:", err);
    return {
      ok: false,
      error:
        "Unable to connect to the authentication server. Please ensure the backend is running on port 5000.",
    };
  }
}

// ----- Login ----------------------------------------------------------------
export async function login(identifier, password, remember = false) {
  const typed = String(identifier || "").trim();
  if (!typed || !password) {
    return { ok: false, error: "Please enter your email or username and password." };
  }

  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: typed, password }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.ok) {
      return {
        ok: false,
        error: data.message || "Incorrect email/username or password.",
      };
    }

    startSession(data.user, data.token, remember);
    notify();
    return { ok: true, user: data.user };
  } catch (err) {
    console.error("Backend login error:", err);
    return {
      ok: false,
      error:
        "Unable to connect to the authentication server. Please ensure the backend is running on port 5000.",
    };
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

// ----- Logout ---------------------------------------------------------------
export function logout() {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(CURRENT_USER_KEY);
  localStorage.removeItem(CURRENT_USER_KEY);
  notify();
}

// ----- Fetch Profile --------------------------------------------------------
export async function fetchUserProfile() {
  const token = getToken();
  if (!token) return { ok: false, error: "Not authenticated" };

  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/profile`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.ok) {
      if (response.status === 401) {
        logout();
      }
      return { ok: false, error: data.message || "Failed to fetch profile." };
    }

    const storage = localStorage.getItem(TOKEN_KEY) ? localStorage : sessionStorage;
    storage.setItem(CURRENT_USER_KEY, JSON.stringify(data.user));
    notify();
    return { ok: true, user: data.user };
  } catch (err) {
    console.error("Backend profile fetch error:", err);
    return { ok: false, error: err.message };
  }
}

// ----- Update User ----------------------------------------------------------
export function updateCurrentUser(changes) {
  const current = getCurrentUser();
  if (!current) return { ok: false, error: "You are not logged in." };

  // Email and phone are immutable once set
  // eslint-disable-next-line no-unused-vars
  const { email: _email, phone: _phone, ...allowed } = changes;
  const updated = { ...current, ...allowed };

  const storage = localStorage.getItem(TOKEN_KEY) ? localStorage : sessionStorage;
  storage.setItem(CURRENT_USER_KEY, JSON.stringify(updated));

  const users = getUsers();
  const index = users.findIndex((u) => u.id === current.id || u._id === current.id);
  if (index !== -1) {
    users[index] = { ...users[index], ...allowed };
    saveUsers(users);
  }

  notify();
  return { ok: true, user: updated };
}

// ----- Change Password ------------------------------------------------------
export async function changePassword() {
  // Can be extended to backend endpoint if needed
  return { ok: true };
}

// ----- Per-User Storage Helpers --------------------------------------------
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