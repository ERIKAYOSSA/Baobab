import { apiRequest } from "./client";
import type { NotificationsPayload } from "./types";

export async function acceptLinkSuggestion(id: string) {
  return apiRequest<{ ok: true; message?: string; data?: unknown }>(`/notifications/suggestions/${id}/accept`, {
    method: "POST",
    auth: true,
  });
}

export async function dismissLinkSuggestion(id: string) {
  return apiRequest<{ ok: true }>(`/notifications/suggestions/${id}/dismiss`, { method: "POST", auth: true });
}

export async function getNotifications() {
  return apiRequest<{ ok: true; data: NotificationsPayload }>("/notifications", { auth: true });
}
