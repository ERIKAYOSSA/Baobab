import { apiRequest } from "./client";

export type OriginKind = "seeking_parent" | "seeking_child" | "seeking_relative";

export type OriginRelation = "sibling" | "grandparent" | "grandchild" | "uncle_aunt" | "nephew_niece" | "cousin" | "other";

export type OriginNotice = {
  id: string;
  kind: OriginKind;
  relation?: OriginRelation;
  birthDate: string;
  birthPlace: string;
  summary: string;
  /** Les pistes web ne sont proposées que pour les autres membres de la famille. */
  webLeadsAllowed: boolean;
  createdAt: string;
};

export type OriginSignal =
  | "birth_date"
  | "birth_month"
  | "birth_year"
  | "birth_country"
  | "birth_city"
  | "parent_first_name"
  | "parent_last_name"
  | "parent_birth"
  | "parent_origin"
  | "rel_first_name"
  | "rel_last_name"
  | "rel_birth"
  | "rel_city"
  | "rel_country"
  | "rel_shared";

export type OriginMatch = {
  id: string;
  /** Ce que JE cherche : parent, child, sibling, cousin… */
  looking: string;
  level: "strong" | "possible";
  signals: OriginSignal[];
  status: "waiting_you" | "waiting_other" | "connected" | "closed";
  /** Seulement quand les deux personnes ont accepté. */
  otherFirstName?: string;
  conversationId?: string;
  createdAt: string;
};

export type OriginOverview = { notices: OriginNotice[]; matches: OriginMatch[] };

export type OriginNoticeInput = {
  kind: OriginKind;
  relation?: OriginRelation;
  birthDate?: string;
  birthCountry?: string;
  birthRegion?: string;
  birthCity?: string;
  targetRole?: "mother" | "father" | "either";
  myRole?: "mother" | "father";
  childSex?: "male" | "female";
  firstNames?: string[];
  lastNames?: string[];
  parentBirth?: string;
  originCountry?: string;
  targetCountry?: string;
  targetCity?: string;
  contextNames?: string[];
  note?: string;
};

export type OriginWebLead = { title: string; url: string; host: string; kind: string; note: string };

type Wrapped<T> = { ok: true; data: T };

export const getOriginSearches = () => apiRequest<Wrapped<OriginOverview>>("/origin-search", { auth: true });

export const createOriginSearch = (input: OriginNoticeInput) =>
  apiRequest<Wrapped<OriginOverview & { id: string; matchesFound: number }>>("/origin-search", {
    method: "POST",
    auth: true,
    body: input,
  });

export const deleteOriginSearch = (id: string) =>
  apiRequest<Wrapped<OriginOverview>>(`/origin-search/${id}`, { method: "DELETE", auth: true });

export const respondToOriginMatch = (id: string, accept: boolean) =>
  apiRequest<Wrapped<OriginOverview>>(`/origin-search/matches/${id}/respond`, {
    method: "POST",
    auth: true,
    body: { accept },
  });

/** Élargir la recherche d'un proche non trouvé dans Baobab (sources généalogiques publiques, jusqu'à une minute). */
export const searchWebForPerson = (input: {
  query: string;
  country?: string;
  city?: string;
  birthYear?: string;
  confirmNotListed?: boolean;
}) =>
  apiRequest<Wrapped<{ leads: OriginWebLead[] }>>("/origin-search/web-search", {
    method: "POST",
    auth: true,
    body: { ...input, confirm: true },
  });

/** Pistes sur des sources généalogiques publiques (jusqu'à une minute). Rien n'est enregistré. */
export const findOriginWebLeads = (id: string) =>
  apiRequest<Wrapped<{ leads: OriginWebLead[] }>>(`/origin-search/${id}/web-leads`, {
    method: "POST",
    auth: true,
    body: { confirm: true },
  });
