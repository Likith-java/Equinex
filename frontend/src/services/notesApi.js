import { getToken } from "../utils/auth";

const API = "http://localhost:5000/api/notes";

async function call(path = "", options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getToken()}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Request failed");
  return data;
}

export const fetchNotes = () => call();
export const createNote = (note) => call("", { method: "POST", body: JSON.stringify(note) });
export const updateNote = (id, note) => call(`/${id}`, { method: "PUT", body: JSON.stringify(note) });
export const removeNote = (id) => call(`/${id}`, { method: "DELETE" });