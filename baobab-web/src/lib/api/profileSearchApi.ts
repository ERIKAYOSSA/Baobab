import { apiRequest } from "./client";

export type PublicInfoCategory = "origin_place" | "residence_place" | "name_variant";

export type PublicInfoItem = {
  id: string;
  category: PublicInfoCategory;
  value: string;
  sourceUrl: string;
  sourceTitle: string | null;
  confidence: "high" | "medium" | "low";
  status: "pending" | "confirmed" | "rejected";
};

export type PublicSearchStatus = {
  /** La recherche est configurée côté serveur. */
  available: boolean;
  consent: boolean;
  consentAt: string | null;
  lastRunAt: string | null;
  runsLeft: number;
  /** null = date de naissance non renseignée. */
  adult: boolean | null;
  items: PublicInfoItem[];
};

type Wrapped = { ok: true; data: PublicSearchStatus };

export const getPublicSearchStatus = () => apiRequest<Wrapped>("/profile-search", { auth: true });

export const setPublicSearchConsent = (granted: boolean) =>
  apiRequest<Wrapped>("/profile-search/consent", { method: "POST", auth: true, body: { granted } });

/** La recherche peut durer jusqu'à une minute. */
export const runPublicSearch = () => apiRequest<Wrapped>("/profile-search/run", { method: "POST", auth: true });

export const decidePublicInfo = (id: string, decision: "confirm" | "reject") =>
  apiRequest<Wrapped>(`/profile-search/items/${id}/decision`, { method: "POST", auth: true, body: { decision } });

export const deletePublicSearchData = () => apiRequest<Wrapped>("/profile-search", { method: "DELETE", auth: true });
