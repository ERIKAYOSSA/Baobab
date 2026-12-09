import type { Person } from "../../components/tree/types";
import type { ApiPerson, FamilyTreeEdge, FamilyTreeNode, FamilyTreeResult, MaritalStatus } from "./types";

const PARENT_TYPES = new Set(["PARENT_OF", "FATHER_OF", "MOTHER_OF"]);
const SPOUSE_TYPES = new Set(["HUSBAND_OF", "WIFE_OF", "MARRIED_TO"]);
const CO_WIFE_TYPES = new Set(["CO_WIFE_OF"]);
const SIBLING_TYPES = new Set(["SIBLING_OF", "FULL_SIBLING_OF", "HALF_SIBLING_OF"]);

function yearOf(date?: string | null): string | undefined {
  if (!date) return undefined;
  const m = String(date).match(/^(\d{4})/);
  return m?.[1];
}

function toGender(g?: string | null): "f" | "m" {
  return g === "female" ? "f" : "m";
}

function uniqueIds(ids: string[]): string[] {
  return ids.filter((id, i, arr) => arr.indexOf(id) === i);
}

function displayName(p: Pick<ApiPerson, "firstName" | "lastName">): string {
  return [p.firstName, p.lastName].filter(Boolean).join(" ").trim() || "Sans nom";
}

function mapProfileFields(p: ApiPerson): Partial<Person> {
  return {
    nickname: p.nickname ?? undefined,
    honorifics: p.honorifics?.length ? [...p.honorifics] : undefined,
    title: p.socialTitle ?? undefined,
    headOfFamily: p.headOfFamily ?? undefined,
    maritalStatus: (p.maritalStatus as MaritalStatus | null | undefined) ?? undefined,
    residence: p.residence ?? p.village ?? undefined,
    burialPlace: p.burialPlace ?? undefined,
    ethnicity: p.ethnicity ?? undefined,
    multipleBirth: p.multipleBirth ?? undefined,
    birthRank: p.birthRank ?? undefined,
    twinIds: p.twinIds?.length ? [...p.twinIds] : undefined,
    birthNote: p.birthNote ?? undefined,
    photoUrl: p.photoUrl ?? undefined,
  };
}

export function personFromApi(p: ApiPerson, extras: Partial<Person> = {}): Person {
  const birth = yearOf(p.birthDate);
  const death = yearOf(p.deathDate);
  return {
    id: p.id,
    name: displayName(p),
    birth,
    birthDate: p.birthDate ?? undefined,
    death,
    deathDate: p.deathDate ?? undefined,
    status: death ? "deceased" : "alive",
    verified: Boolean(p.phone || p.hasPhone),
    gender: toGender(p.gender),
    ...mapProfileFields(p),
    ...extras,
  };
}

type ParentSlots = { fatherId?: string; motherId?: string; contested: Array<{ id: string; label?: string }> };

/**
 * Père et mère d'une personne. Si un rôle n'a aucun lien officiel mais une version contestée
 * (la famille n'est pas d'accord), on l'affiche quand même, marquée « contesté » : elle ne disparaît plus.
 * La version défendue par le consultant passe en premier.
 */
function resolveParents(edges: FamilyTreeEdge[], id: string, meId: string): ParentSlots {
  let fatherId: string | undefined;
  let motherId: string | undefined;

  for (const e of edges) {
    if (!PARENT_TYPES.has(e.type) || e.toPersonId !== id || e.official === false) continue;
    if (e.type === "FATHER_OF") fatherId = e.fromPersonId;
    else if (e.type === "MOTHER_OF") motherId = e.fromPersonId;
    else if (!fatherId) fatherId = e.fromPersonId;
    else if (!motherId && e.fromPersonId !== fatherId) motherId = e.fromPersonId;
  }

  const contested: ParentSlots["contested"] = [];
  const disputed = edges
    .filter((e) => PARENT_TYPES.has(e.type) && e.toPersonId === id && e.official === false)
    .sort((a, b) => Number(b.partyPersonId === meId) - Number(a.partyPersonId === meId));
  for (const e of disputed) {
    if (e.fromPersonId === fatherId || e.fromPersonId === motherId) continue;
    if (e.type === "FATHER_OF" ? !fatherId : e.type === "MOTHER_OF" ? false : !fatherId) {
      fatherId = e.fromPersonId;
      contested.push({ id: e.fromPersonId, label: e.uiLabel });
    } else if (e.type === "MOTHER_OF" ? !motherId : e.type === "PARENT_OF" ? !motherId : false) {
      motherId = e.fromPersonId;
      contested.push({ id: e.fromPersonId, label: e.uiLabel });
    }
  }
  return { fatherId, motherId, contested };
}

export function mapFamilyTreeToPeople(tree: FamilyTreeResult): {
  people: Person[];
  meId: string;
  familyName: string;
} {
  const meId = String(tree.root.id);
  const edges = tree.edges ?? [];
  const nodes = tree.nodes?.length ? tree.nodes : [tree.root];

  const contestedLabels = new Map<string, string>();
  for (const n of nodes) {
    for (const c of resolveParents(edges, String(n.id), meId).contested) contestedLabels.set(c.id, c.label ?? "");
  }
  const people = nodes.map((node) => mapNode(node, edges, meId, contestedLabels));
  const familyName = tree.root.lastName?.trim() || "Ma famille";

  return { people, meId, familyName };
}

function mapNode(
  node: FamilyTreeNode,
  edges: FamilyTreeEdge[],
  meId: string,
  contestedLabels: Map<string, string>,
): Person {
  const id = String(node.id);
  const { fatherId, motherId } = resolveParents(edges, id, meId);

  const spouseIds = uniqueIds(
    edges
      .filter((e) => SPOUSE_TYPES.has(e.type) && (e.fromPersonId === id || e.toPersonId === id))
      .map((e) => (e.fromPersonId === id ? e.toPersonId : e.fromPersonId)),
  );
  const coWifeIds = uniqueIds(
    edges
      .filter((e) => CO_WIFE_TYPES.has(e.type) && (e.fromPersonId === id || e.toPersonId === id))
      .map((e) => (e.fromPersonId === id ? e.toPersonId : e.fromPersonId)),
  );

  const provisionalEdge = edges.find((e) => e.provisional && e.provisionalPersonId === id);
  const siblingIds = uniqueIds(
    edges
      .filter((e) => SIBLING_TYPES.has(e.type) && (e.fromPersonId === id || e.toPersonId === id))
      .map((e) => (e.fromPersonId === id ? e.toPersonId : e.fromPersonId)),
  );

  const birth = yearOf(node.birthDate);
  const death = yearOf(node.deathDate);
  const profile = mapProfileFields(node);

  return {
    id,
    name: id === meId ? `Toi (${displayName(node)})` : displayName(node),
    birth,
    birthDate: node.birthDate ?? undefined,
    death,
    deathDate: node.deathDate ?? undefined,
    status: death ? "deceased" : "alive",
    verified: Boolean(node.phone || node.hasPhone),
    gender: toGender(node.gender),
    fatherId,
    motherId,
    spouseIds: spouseIds.length ? spouseIds : undefined,
    coWifeIds: coWifeIds.length ? coWifeIds : undefined,
    siblingIds: siblingIds.length ? siblingIds : undefined,
    provisional: provisionalEdge ? true : undefined,
    awaitingFrom: provisionalEdge?.awaitingFrom?.length ? provisionalEdge.awaitingFrom : undefined,
    awaitingYou: provisionalEdge?.awaitingYou ? true : undefined,
    contested: contestedLabels.has(id) ? true : undefined,
    contestedLabel: contestedLabels.get(id) || undefined,
    createdBy: node.createdBy ?? undefined,
    unclaimed: node.accountStatus === "unclaimed",
    ...profile,
    maritalStatus: profile.maritalStatus ?? (spouseIds.length ? "married" : undefined),
  };
}

export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "Utilisateur", lastName: "Baobab" };
  if (parts.length === 1) return { firstName: parts[0], lastName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}
