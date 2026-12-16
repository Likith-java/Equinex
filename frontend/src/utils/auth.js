// ---------------------------------------------------------------------------
// Equinex front-end authentication.
//
// Talks to the Node/Express/MongoDB backend. The backend is the source of
// truth; this file only keeps the current session (token + user) in the
// browser: sessionStorage by default, localStorage when "Keep me signed in"
// is ticked.
// ---------------------------------------------------------------------------

// ----- configuration ---------------------------------------------------------
// VITE_API_BASE_URL must NOT end in "/api" because "/api/auth" is added below.
const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || "http://localhost:5000";
const AUTH_URL = `${API_BASE_URL}/api/auth`;

const SESSION_KEY = "equinex-session";
const TOKEN_KEY = "equinex-token";
const USER_KEY = "equinex-user";

export const AUTH_EVENT = "equinex-auth-change";

const NETWORK_ERROR =
  "Unable to connect to the server. Please make sure the backend is running on port 5000.";

const notify = () => window.dispatchEvent(new Event(AUTH_EVENT));

// ----- session storage -------------------------------------------------------
export const getToken = () =>
  sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);

const getSessionId = () =>
  sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);

// The store that currently holds the session (localStorage if "remember me").
const activeStore = () => (localStorage.getItem(TOKEN_KEY) ? localStorage : sessionStorage);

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
  store.setItem(SESSION_KEY, user.id || user._id);
  store.setItem(TOKEN_KEY, token);
  store.setItem(USER_KEY, JSON.stringify(user));
};

export function getCurrentUser() {
  const raw = sessionStorage.getItem(USER_KEY) || localStorage.getItem(USER_KEY);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export const isLoggedIn = () => Boolean(getToken() && getCurrentUser());

export const getFirstName = (user) =>
  String(user?.fullName || "").trim().split(/\s+/)[0] || "there";

// ----- request helper --------------------------------------------------------
// Headers for API calls; adds the JWT when the user is logged in.
export const getAuthHeaders = () => {
  const token = getToken();
  return token
    ? { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
    : { "Content-Type": "application/json" };
};

// One place for fetch + JSON parsing + error handling.
// Always resolves to { ok: true, data } or { ok: false, status, error }.
async function request(path, { method = "GET", body, fallbackError }) {
  try {
    const response = await fetch(`${AUTH_URL}${path}`, {
      method,
      headers: getAuthHeaders(),
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.ok === false) {
      return {
        ok: false,
        status: response.status,
        error: data.message || data.error || `${fallbackError} (status ${response.status})`,
      };
    }
    return { ok: true, data };
  } catch (err) {
    console.error(`Auth request failed (${method} ${path}):`, err);
    return { ok: false, status: 0, error: NETWORK_ERROR };
  }
}

// ----- validation rules ------------------------------------------------------
const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

export const PHONE_ERROR = "Phone number must be exactly 10 digits.";
export const validatePhone = (phone) =>
  /^[0-9]{10}$/.test(String(phone || "")) ? "" : PHONE_ERROR;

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

export const PASSWORD_HINT =
  "Min. 8 characters, starting with a capital letter, including a number and at least one special character.";

export function validatePassword(password) {
  const value = String(password || "");
  if (value.length < 8) return "Password must be at least 8 characters long.";
  if (!/^[A-Z]/.test(value)) return "Password must begin with a capital letter (A-Z).";
  if (!/[0-9]/.test(value)) return "Password must include at least one number.";
  if (!/[^A-Za-z0-9]/.test(value)) {
    return "Password must include at least one special character (e.g. !, @, #, or $).";
  }
  return "";
}

// ----- sign up ---------------------------------------------------------------
export async function signUp(details) {
  const problem =
    validatePhone(details.phone) ||
    validateUsername(details.username) ||
    validatePassword(details.password);
  if (problem) return { ok: false, error: problem };

  const result = await request("/register", {
    method: "POST",
    fallbackError: "Registration failed. Please check your details.",
    body: {
      fullName: String(details.fullName || "").trim(),
      email: normalizeEmail(details.email),
      username: String(details.username || "").trim(),
      password: details.password,
      phone: details.phone || "",
      dob: details.dob || "",
      gender: details.gender || "",
      city: details.city || "",
      experience: details.experience || "Beginner",
      horizon: details.horizon || "Medium term",
    },
  });
  if (!result.ok) return result;

  startSession(result.data.user, result.data.token, false);
  notify();
  return { ok: true, user: result.data.user };
}

// ----- login -----------------------------------------------------------------
// "identifier" can be either the account's email address or its username.
export async function login(identifier, password, remember = false) {
  const typed = String(identifier || "").trim();
  if (!typed || !password) {
    return { ok: false, error: "Please enter your email or username and password." };
  }

  const result = await request("/login", {
    method: "POST",
    fallbackError: "Incorrect email/username or password.",
    body: { identifier: typed, password },
  });
  if (!result.ok) return result;

  startSession(result.data.user, result.data.token, remember);
  notify();
  return { ok: true, user: result.data.user };
}

// ----- logout ----------------------------------------------------------------
export function logout() {
  clearSession();
  notify();
}

// ----- profile ---------------------------------------------------------------
// Re-fetch the logged-in user from the database and refresh the saved copy.
export async function fetchUserProfile() {
  if (!getToken()) return { ok: false, error: "Not authenticated." };

  const result = await request("/profile", {
    fallbackError: "Failed to fetch profile.",
  });
  if (!result.ok) {
    if (result.status === 401) logout(); // token expired or invalid
    return result;
  }

  activeStore().setItem(USER_KEY, JSON.stringify(result.data.user));
  notify();
  return { ok: true, user: result.data.user };
}

// Save profile changes to the database. Email and phone cannot be changed.
export async function updateCurrentUser(changes) {
  if (!getCurrentUser()) return { ok: false, error: "You are not logged in." };

  // eslint-disable-next-line no-unused-vars
  const { email, phone, ...allowed } = changes;

  const result = await request("/profile", {
    method: "PUT",
    body: allowed,
    fallbackError: "Could not save your profile.",
  });
  if (!result.ok) return result;

  activeStore().setItem(USER_KEY, JSON.stringify(result.data.user));
  notify();
  return { ok: true, user: result.data.user };
}

export async function changePassword(currentPassword, newPassword) {
  const problem = validatePassword(newPassword);
  if (problem) return { ok: false, error: problem };

  const result = await request("/change-password", {
    method: "PUT",
    body: { currentPassword, newPassword },
    fallbackError: "Could not update password.",
  });
  return result.ok ? { ok: true } : result;
}

// ----- per-user storage helpers ----------------------------------------------
// History, calendar notes, snapshots etc. are saved separately for every
// account, so two people using the same browser never see each other's data.
export const userKey = (base) => `${base}:${getSessionId() || "guest"}`;

export function readUserJSON(base, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(userKey(base)));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

export const writeUserJSON = (base, value) =>
  localStorage.setItem(userKey(base), JSON.stringify(value));

export const removeUserKey = (base) => localStorage.removeItem(userKey(base));