import type { Session } from "neo4j-driver";
import { parseBirth } from "./relationshipConflicts";
import { canRespond, createTwinSuggestion } from "./linkSuggestions";

const PARENT_RELS = "FATHER_OF|MOTHER_OF|PARENT_OF";
const SIBLING_RELS = "SIBLING_OF|FULL_SIBLING_OF|HALF_SIBLING_OF";
/** Écart maximal entre deux jumeaux (naissance à cheval sur minuit). */
const MAX_DAYS_APART = 2;

const typeForSize = (n: number) => (n <= 2 ? "twin" : n === 3 ? "triplet" : n === 4 ? "quadruplet" : "quintuplet");

/** Tous les membres du groupe de naissance (la personne incluse). */
export async function twinGroup(session: Session, id: string): Promise<string[]> {
  const r = await session.run(
    `
    OPTIONAL MATCH (a:Person {id: $id})-[:TWIN_OF*1..5]-(t:Person)
    RETURN collect(DISTINCT t.id) AS others
    `,
    { id }
  );
  const others = ((r.records[0]?.get("others") as string[]) ?? []).filter((x) => x && x !== id);
  return [id, ...others];
}

async function refreshGroup(session: Session, ids: string[]): Promise<void> {
  if (ids.length < 2) {
    for (const id of ids) await clearTwin(session, id);
    return;
  }
  const multipleBirth = typeForSize(ids.length);
  for (const id of ids) {
    await session.run(
      `MATCH (p:Person {id: $id}) SET p.multipleBirth = $multipleBirth, p.twinIds = $others, p.updatedAt = datetime()`,
      { id, multipleBirth, others: ids.filter((x) => x !== id) }
    );
  }
}

async function clearTwin(session: Session, id: string): Promise<void> {
  await session.run(`MATCH (p:Person {id: $id}) SET p.multipleBirth = null, p.twinIds = null, p.birthRank = null`, { id });
}

/** Relie a et b (et tout leur groupe) : jumeaux → triplés → quadruplés… */
export async function linkTwins(session: Session, a: string, b: string): Promise<void> {
  const ids = [...new Set([...(await twinGroup(session, a)), ...(await twinGroup(session, b))])];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const [lo, hi] = ids[i] < ids[j] ? [ids[i], ids[j]] : [ids[j], ids[i]];
      await session.run(
        `
        MATCH (x:Person {id: $lo}), (y:Person {id: $hi})
        MERGE (x)-[r:TWIN_OF]->(y)
        ON CREATE SET r.createdAt = datetime()
        `,
        { lo, hi }
      );
    }
  }
  await refreshGroup(session, ids);
}

/** Retire une personne de son groupe de naissance multiple. */
export async function unlinkTwin(session: Session, id: string): Promise<void> {
  const group = await twinGroup(session, id);
  await session.run(`MATCH (:Person {id: $id})-[r:TWIN_OF]-() DELETE r`, { id });
  await clearTwin(session, id);
  await refreshGroup(session, group.filter((x) => x !== id));
}

/** Contrôles : frères/sœurs, mêmes parents, dates de naissance compatibles. Renvoie un message d'erreur ou null. */
async function validateTwins(session: Session, a: string, b: string): Promise<string | null> {
  if (a === b) return "Choisis une autre personne.";

  const r = await session.run(
    `
    MATCH (x:Person {id: $a}), (y:Person {id: $b})
    OPTIONAL MATCH (px:Person)-[:${PARENT_RELS}]->(x)
    WITH x, y, collect(DISTINCT px.id) AS pa
    OPTIONAL MATCH (py:Person)-[:${PARENT_RELS}]->(y)
    RETURN x.birthDate AS da, y.birthDate AS db, pa, collect(DISTINCT py.id) AS pb
    `,
    { a, b }
  );
  const rec = r.records[0];
  if (!rec) return "Personne introuvable.";
  const pa = (rec.get("pa") as string[]).filter(Boolean);
  const pb = (rec.get("pb") as string[]).filter(Boolean);
  const shared = pa.filter((x) => pb.includes(x));

  const declared = await session.run(
    `MATCH (:Person {id: $a})-[:${SIBLING_RELS}]-(:Person {id: $b}) RETURN 1 LIMIT 1`,
    { a, b }
  );
  if (declared.records.length === 0 && shared.length === 0) {
    return "Ce ne sont pas encore des frères et sœurs dans l'arbre : ajoute d'abord ce lien de fratrie.";
  }
  if (pa.length >= 2 && pb.length >= 2 && shared.length < 2) {
    return "Des jumeaux ont les mêmes parents : ces deux personnes ont des parents différents dans l'arbre.";
  }

  const ba = parseBirth(rec.get("da") as string | null);
  const bb = parseBirth(rec.get("db") as string | null);
  if (ba && bb) {
    if (ba.time !== undefined && bb.time !== undefined) {
      if (Math.abs(ba.time - bb.time) / 86_400_000 > MAX_DAYS_APART) {
        return "Des jumeaux naissent le même jour (au plus 2 jours d'écart) : les dates de naissance ne correspondent pas.";
      }
    } else if (ba.year !== bb.year) {
      return "Des jumeaux naissent la même année : les dates de naissance ne correspondent pas.";
    }
  }

  if ((await twinGroup(session, a)).includes(b)) return "Ces deux personnes sont déjà marquées comme jumeaux.";
  return null;
}

export type TwinResult =
  | { ok: true; status: "linked" | "pending"; message: string }
  | { ok: false; status: number; message: string };

/**
 * Marque deux personnes comme jumeaux (ou triplés…).
 * - Un parent peut le déclarer directement.
 * - Un des jumeaux le propose : l'autre jumeau confirme (s'il a un compte), sinon le lien est créé directement.
 */
export async function proposeTwins(session: Session, actorId: string, personId: string, twinId: string): Promise<TwinResult> {
  const error = await validateTwins(session, personId, twinId);
  if (error) return { ok: false, status: 400, message: error };

  const isTwin = actorId === personId || actorId === twinId;
  const parentCheck = await session.run(
    `MATCH (:Person {id: $actor})-[:${PARENT_RELS}]->(c:Person) WHERE c.id IN [$a, $b] RETURN 1 LIMIT 1`,
    { actor: actorId, a: personId, b: twinId }
  );
  const isParent = parentCheck.records.length > 0;
  if (!isTwin && !isParent) {
    return { ok: false, status: 403, message: "Seuls les jumeaux eux-mêmes ou leurs parents peuvent faire cette déclaration." };
  }

  if (isParent) {
    await linkTwins(session, personId, twinId);
    return { ok: true, status: "linked", message: "Naissance multiple enregistrée." };
  }

  const other = actorId === personId ? twinId : personId;
  if (await canRespond(session, other)) {
    const created = await createTwinSuggestion(session, actorId, other);
    return {
      ok: true,
      status: "pending",
      message: created ? "Demande envoyée : l'autre personne doit confirmer." : "Une demande est déjà en attente de confirmation."
    };
  }
  await linkTwins(session, personId, twinId);
  return { ok: true, status: "linked", message: "Naissance multiple enregistrée." };
}

/** Qui peut retirer quelqu'un d'un groupe : la personne elle-même ou un de ses parents. */
export async function canEditTwins(session: Session, actorId: string, personId: string): Promise<boolean> {
  if (actorId === personId) return true;
  const r = await session.run(`MATCH (:Person {id: $actor})-[:${PARENT_RELS}]->(:Person {id: $personId}) RETURN 1 LIMIT 1`, {
    actor: actorId,
    personId
  });
  return r.records.length > 0;
}
