import { apiRequest } from "./client";

type Ok<T> = { ok: true; data: T };

export const getPushKey = () => apiRequest<Ok<{ enabled: boolean; key: string }>>("/push/key");

export const subscribePush = (body: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  lang: "fr" | "en";
}) => apiRequest<{ ok: true }>("/push/subscribe", { method: "POST", auth: true, body });

export const unsubscribePush = (endpoint: string) =>
  apiRequest<{ ok: true }>("/push/unsubscribe", { method: "POST", auth: true, body: { endpoint } });
