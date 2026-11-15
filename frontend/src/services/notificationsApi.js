import { getToken, logout } from "../utils/auth";

const API = "http://localhost:5000/api/notifications";

async function call(path = "", method = "GET") {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${getToken()}` },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) logout();
  if (!res.ok) throw new Error(data.message || "Request failed");
  return data;
}

export const fetchNotifications = () => call();
export const markNotificationRead = (id) => call(`/${id}/read`, "PATCH");
export const markAllNotificationsRead = () => call("/read-all", "PATCH");