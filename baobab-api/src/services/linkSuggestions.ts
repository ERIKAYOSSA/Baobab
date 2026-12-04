import { randomUUID } from "crypto";
import type { Session } from "neo4j-driver";
import { pushToPeople } from "./chatStream";
import { pushRequestEvent } from "./push";

/**
 * Suggestions de liens : quand un lien est confirmé entre deux personnes, les proches de l'une
 * qui n'ont encore aucun lien avec l'autre reçoivent la question « est-ce aussi ton père / ta sœur… ? ».
 * Répondre « oui » crée une VRAIE demande de lien (validation familiale habituelle) ; jamais de lien automatique.
 */

const FAMILY_RELS =
  "PARENT_OF|FATHER_OF|MOTHER_OF|HUSBAND_OF|WIFE_OF|MARRIED_TO|CO_WIFE_OF|SIBLING_OF|FULL_SIBLING_OF|HALF_SIBLING_OF|COUSIN_OF";
const PARENT_RELS = "FATHER_OF|MOTHER_OF|PARENT_OF";
const SIBLING_RELS = "SIBLING_OF|FULL_SIBLING_OF|HALF_SIBLING_OF";
const SPOUSE_RELS = "HUSBAND_OF|WIFE_OF|MARRIED_TO|CO_WIFE_OF";

const PARENT_TYPES = new Set(["FATHER_OF", "MOTHER_OF", "PARENT_OF"]);
const COUPLE_TYPES = new Set(["HUSBAND_OF", "WIFE_OF", "MARRIED_TO"]);
/** Limite de sécurité : jamais plus de notifications par lien créé. */
const MAX_PER_LINK = 15;

type Role = "parent" | "child" | "sibling";
type ViaRole = "sibling" | "parent" | "child" | "spouse";

type Raw = {
  targetId: string;
  subjectId: string;
  viaId: string;
  viaRole: ViaRole;
  /** Ce que « subject » serait pour « target ». */
  role: Role;
  typeHint?: string;
};

type Who = { id: string; firstName: string; lastName: string; gender: string | null };

const parentType = (gender: string | null | undefined, hint?: string) =>
  gender === "male" ? "FATHER_OF" : gender === "female" ? "MOTHER_OF" : hint && PARENT_TYPES.has(hint) ? hint : "PARENT_OF";

const idsOf = async (session: Session, query: string, params: Record<string, unknown>): Promise<string[]> => {
  const r = await session.run(query, params);
  return r.records.map((x) => x.get("id") as string);
};

const siblingsOf = (session: Session, id: string, exclude: string[]) =>
  idsOf(
    session,
    `MATCH (:Person {id: $id})-[:${SIBLING_RELS}]-(s:Person) WHERE NOT s.id IN $exclude RETURN DISTINCT s.id AS id`,
    { id, exclude: [id, ...exclude] }
  );

const childrenOf = (session: Session, id: string, exclude: string[]) =>
  idsOf(
    session,
    `MATCH (:Person {id: $id})-[:${PARENT_RELS}]->(c:Person) WHERE NOT c.id IN $exclude RETURN DISTINCT c.id AS id`,
    { id, exclude: [id, ...exclude] }
  );

const spousesOf = (session: Session, id: string, exclude: string[]) =>
  idsOf(
    session,
    `MATCH (:Person {id: $id})-[:${SPOUSE_RELS}]-(s:Person) WHERE NOT s.id IN $exclude RETURN DISTINCT s.id AS id`,
    { id, exclude: [id, ...exclude] }
  );

async function parentsOf(session: Session, id: string): Promise<Array<{ id: string; type: string }>> {
  const r = await session.run(
    `MATCH (p:Person)-[rel:${PARENT_RELS}]->(:Person {id: $id}) RETURN DISTINCT p.id AS id, type(rel) AS t`,
    { id }
  );
  return r.records.map((x) => ({ id: x.get("id") as string, type: x.get("t") as string }));
}

/** Liste brute des suggestions possibles pour un lien qui vient d'être confirmé. */
async function collect(session: Session, type: string, fromId: string, toId: string): Promise<Raw[]> {
  const out: Raw[] = [];

  if (PARENT_TYPES.has(type)) {
    // from = parent, to = enfant.
    for (const s of await siblingsOf(session, toId, [fromId])) {
      out.push({ targetId: s, subjectId: fromId, viaId: toId, viaRole: "sibling", role: "parent", typeHint: type });
    }
    for (const sp of await spousesOf(session, fromId, [toId])) {
      out.push({ targetId: sp, subjectId: toId, viaId: fromId, viaRole: "spouse", role: "child" });
    }
  } else if (type === "SIBLING_OF") {
    for (const [x, y] of [[fromId, toId], [toId, fromId]] as const) {
      for (const p of await parentsOf(session, x)) {
        if (p.id === y) continue;
        out.push({ targetId: p.id, subjectId: y, viaId: x, viaRole: "child", role: "child", typeHint: p.type });
      }
      for (const s of await siblingsOf(session, x, [y])) {
        out.push({ targetId: s, subjectId: y, viaId: x, viaRole: "sibling", role: "sibling" });
      }
    }
  } else if (COUPLE_TYPES.has(type)) {
    for (const [x, y] of [[fromId, toId], [toId, fromId]] as const) {
      for (const k of await childrenOf(session, x, [y])) {
        out.push({ targetId: k, subjectId: y, viaId: x, viaRole: "parent", role: "parent" });
      }
    }
  }
  return out;
}

/** Garde seulement ceux qui peuvent répondre et qui n'ont aucun lien (ni demande, ni suggestion) avec la personne. */
async function eligibleTargets(session: Session, subjectId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const r = await session.run(
    `
    UNWIND $ids AS rid
    MATCH (r:Person {id: rid})
    WHERE r.id <> $subjectId
      AND r.phone IS NOT NULL
      AND coalesce(r.vitalStatus, "alive") <> "deceased"
      AND NOT coalesce(r.accountStatus, "active") IN ["invited", "unclaimed"]
      AND NOT EXISTS { MATCH (r)-[:${FAMILY_RELS}]-(:Person {id: $subjectId}) }
      AND NOT EXISTS { MATCH (r)-[:SUGGESTED]->(:LinkSuggestion {subjectId: $subjectId}) }
      AND NOT EXISTS {
        MATCH (q:RelationshipRequest {status: "pending"})
        WHERE (q.fromPersonId = r.id AND q.toPersonId = $subjectId)
           OR (q.fromPersonId = $subjectId AND q.toPersonId = r.id)
      }
    RETURN r.id AS id
    `,
    { ids, subjectId }
  );
  return new Set(r.records.map((x) => x.get("id") as string));
}

// ---------- Formulation (français) ----------
const vowel = /^[aeiouyhàâéèêîôû]/i;
const poss = (word: string, gender: string | null | undefined) =>
  gender === "female" && !vowel.test(word) ? `ta ${word}` : `ton ${word}`;

function rolePhrase(role: Role, subject: Who, type: string): string {
  const g = subject.gender;
  if (role === "parent") return poss(type === "FATHER_OF" ? "père" : type === "MOTHER_OF" ? "mère" : "parent", g);
  if (role === "child") return poss(g === "male" ? "fils" : g === "female" ? "fille" : "enfant", g);
  return g === "male" ? "ton frère" : g === "female" ? "ta sœur" : "ton frère ou ta sœur";
}

function viaPhrase(via: ViaRole, who: Who): string {
  const g = who.gender;
  const word =
    via === "sibling"
      ? g === "male" ? "frère" : g === "female" ? "sœur" : "frère ou sœur"
      : via === "parent"
        ? g === "male" ? "père" : g === "female" ? "mère" : "parent"
        : via === "child"
          ? g === "male" ? "fils" : g === "female" ? "fille" : "enfant"
          : g === "male" ? "époux" : g === "female" ? "épouse" : "conjoint";
  const p = word === "frère ou sœur" ? "Ton frère ou ta sœur" : g === "female" && !vowel.test(word) ? `Ta ${word}` : `Ton ${word}`;
  return p;
}

const full = (p: Who) => `${p.firstName} ${p.lastName}`.trim();

/**
 * À appeler juste après la confirmation d'un lien. Ne lève jamais d'erreur vers l'appelant :
 * les suggestions sont un plus, elles ne doivent jamais bloquer la création du lien.
 */
export async function suggestToRelatives(session: Session, type: string, fromId: string, toId: string): Promise<number> {
  try {
    const raw = await collect(session, type, fromId, toId);
    if (raw.length === 0) return 0;

    const people = new Map<string, Who>();
    const found = await session.run(
      `MATCH (p:Person) WHERE p.id IN $ids RETURN p.id AS id, p.firstName AS fn, p.lastName AS ln, p.gender AS g`,
      { ids: [...new Set(raw.flatMap((x) => [x.targetId, x.subjectId, x.viaId]))] }
    );
    for (const rec of found.records) {
      people.set(rec.get("id") as string, {
        id: rec.get("id") as string,
        firstName: (rec.get("fn") as string) ?? "",
        lastName: (rec.get("ln") as string) ?? "",
        gender: (rec.get("g") as string | null) ?? null
      });
    }

    // Une seule suggestion par (destinataire, personne), et seulement pour ceux qui sont éligibles.
    const bySubject = new Map<string, Raw[]>();
    for (const item of raw) bySubject.set(item.subjectId, [...(bySubject.get(item.subjectId) ?? []), item]);
    const notified: string[] = [];

    for (const [subjectId, items] of bySubject) {
      const ok = await eligibleTargets(session, subjectId, [...new Set(items.map((i) => i.targetId))]);
      const done = new Set<string>();
      for (const item of items) {
        if (notified.length >= MAX_PER_LINK) break;
        if (!ok.has(item.targetId) || done.has(item.targetId)) continue;
        const target = people.get(item.targetId);
        const subject = people.get(item.subjectId);
        const via = people.get(item.viaId);
        if (!target || !subject || !via) continue;

        // Lien proposé, dans le bon sens et avec le bon type.
        let proposedType: string;
        let proposedFrom: string;
        let proposedTo: string;
        if (item.role === "parent") {
          proposedType = parentType(subject.gender, item.typeHint);
          proposedFrom = subject.id;
          proposedTo = target.id;
        } else if (item.role === "child") {
          proposedType = parentType(target.gender, item.typeHint);
          proposedFrom = target.id;
          proposedTo = subject.id;
        } else {
          proposedType = "SIBLING_OF";
          proposedFrom = target.id;
          proposedTo = subject.id;
        }

        const linked = via.gender === "female" ? "reliée" : via.gender === "male" ? "relié" : "relié(e)";
        const title = `${viaPhrase(item.viaRole, via)} ${full(via)} est maintenant ${linked} à ${full(subject)}.`;
        const question = `${full(subject)} est-${subject.gender === "female" ? "elle" : "il"} aussi ${rolePhrase(item.role, subject, proposedType)} ?`;

        await session.run(
          `
          MATCH (r:Person {id: $targetId})
          CREATE (s:LinkSuggestion {
            id: $id, targetId: $targetId, subjectId: $subjectId, viaId: $viaId,
            type: $type, fromPersonId: $from, toPersonId: $to,
            title: $title, question: $question, status: "pending", createdAt: datetime()
          })
          CREATE (r)-[:SUGGESTED]->(s)
          `,
          { id: randomUUID(), targetId: target.id, subjectId: subject.id, viaId: via.id, type: proposedType, from: proposedFrom, to: proposedTo, title, question }
        );
        done.add(item.targetId);
        notified.push(item.targetId);
      }
    }

    if (notified.length > 0) {
      pushToPeople(notified, "notify", { kind: "link_suggestion" });
      pushRequestEvent(notified, "link_suggestion");
    }
    return notified.length;
  } catch {
    return 0;
  }
}

type Brief = {
  id: string;
  firstName: string;
  lastName: string;
  village: string | null;
  photoUrl: string | null;
  gender: string | null;
};

/** Mes suggestions en attente (seulement des infos non sensibles : nom, village, photo). */
export async function listSuggestions(session: Session, personId: string) {
  const r = await session.run(
    `
    MATCH (me:Person {id: $personId})-[:SUGGESTED]->(s:LinkSuggestion {status: "pending"})
    WHERE NOT EXISTS { MATCH (me)-[:${FAMILY_RELS}]-(:Person {id: s.subjectId}) }
    OPTIONAL MATCH (subj:Person {id: s.subjectId})
    OPTIONAL MATCH (via:Person {id: s.viaId})
    RETURN s, subj, via, toString(s.createdAt) AS createdAt
    ORDER BY s.createdAt DESC
    LIMIT 30
    `,
    { personId }
  );
  const brief = (node: unknown): Brief | null => {
    const p = (node as { properties?: Record<string, unknown> } | null)?.properties;
    if (!p) return null;
    return {
      id: p.id as string,
      firstName: (p.firstName as string) ?? "",
      lastName: (p.lastName as string) ?? "",
      village: (p.village as string) ?? null,
      photoUrl: (p.photoUrl as string) ?? null,
      gender: (p.gender as string) ?? null
    };
  };
  return r.records
    .map((rec) => {
      const s = rec.get("s").properties as Record<string, unknown>;
      return {
        type: "link_suggestion" as const,
        id: s.id as string,
        title: s.title as string,
        question: s.question as string,
        relationshipType: s.type as string,
        fromPersonId: s.fromPersonId as string,
        toPersonId: s.toPersonId as string,
        subject: brief(rec.get("subj")),
        via: brief(rec.get("via")),
        createdAt: rec.get("createdAt") as string
      };
    })
    .filter((x) => x.subject && x.via);
}

export async function getPendingSuggestion(session: Session, id: string, personId: string) {
  const r = await session.run(
    `MATCH (:Person {id: $personId})-[:SUGGESTED]->(s:LinkSuggestion {id: $id, status: "pending"}) RETURN s`,
    { id, personId }
  );
  const s = r.records[0]?.get("s")?.properties as Record<string, unknown> | undefined;
  if (!s) return null;
  return {
    id: s.id as string,
    type: s.type as string,
    fromPersonId: s.fromPersonId as string,
    toPersonId: s.toPersonId as string
  };
}

export async function closeSuggestion(session: Session, id: string, status: "accepted" | "dismissed"): Promise<void> {
  await session.run(
    `MATCH (s:LinkSuggestion {id: $id}) SET s.status = $status, s.decidedAt = datetime()`,
    { id, status }
  );
}
