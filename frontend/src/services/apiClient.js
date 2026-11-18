import { getAuthHeaders } from "../utils/auth";

const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "http://localhost:5000").replace(/\/$/, "");

export async function apiRequest(path, { auth = false, ...options } = {}) {
  const headers = auth ? getAuthHeaders() : { "Content-Type": "application/json" };
  const response = await fetch(`${API_BASE}/api${path}`, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || `Request failed (${response.status}).`);
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  return payload;
}
