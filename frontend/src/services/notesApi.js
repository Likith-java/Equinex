import { getToken, logout } from "../utils/auth";

const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "").replace(/\/$/, "");
const API = `${API_BASE}/api/notes`;

async function call(path = "", options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getToken()}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) logout(); // expired session: AppLayout sends the user to /login
  if (!res.ok) throw new Error(data.message || "Request failed");
  return data;
}

export const fetchNotes = () => call();
export const createNote = (note) => call("", { method: "POST", body: JSON.stringify(note) });
export const updateNote = (id, note) => call(`/${id}`, { method: "PUT", body: JSON.stringify(note) });
export const removeNote = (id) => call(`/${id}`, { method: "DELETE" });
