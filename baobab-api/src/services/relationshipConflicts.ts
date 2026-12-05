import { Session } from "neo4j-driver";
import type { UserRelationshipType } from "../schemas/relationship";

export type RelationshipConflict = {
  code: string;
  message: string;
};

const PARENT_TYPES: UserRelationshipType[] = ["FATHER_OF", "MOTHER_OF", "PARENT_OF"];
const SPOUSE_TYPES: UserRelationshipType[] = ["HUSBAND_OF", "WIFE_OF", "MARRIED_TO"];

function genderMismatch(
  type: UserRelationshipType,
  fromGender: string | null | undefined
): RelationshipConflict | null {
  if (!fromGender) return null;
  if (type === "FATHER_OF" && fromGender !== "male") {
    return { code: "GENDER_MISMATCH", message: "FATHER_OF requires a male parent" };
  }
  if (type === "MOTHER_OF" && fromGender !== "female") {
    return { code: "GENDER_MISMATCH", message: "MOTHER_OF requires a female parent" };
  }
  if (type === "HUSBAND_OF" && fromGender !== "male") {
    return { code: "GENDER_MISMATCH", message: "HUSBAND_OF requires a male person" };
  }
  if (type === "WIFE_OF" && fromGender !== "female") {
    return { code: "GENDER_MISMATCH", message: "WIFE_OF requires a female person" };
  }
  if (type === "CO_WIFE_OF" && fromGender !== "female") {
    return { code: "GENDER_MISMATCH", message: "CO_WIFE_OF requires a female person" };
  }
  return null;
}

async function detectBaseConflicts(
  session: Session,
  type: UserRelationshipType,
  fromPersonId: string,
  toPersonId: string
): Promise<RelationshipConflict[]> {
  const conflicts: RelationshipConflict[] = [];

  const persons = await session.run(
    `
    MATCH (a:Person {id: $fromPersonId}), (b:Person {id: $toPersonId})
    RETURN a.gender AS fromGender, b.gender AS toGender
    `,
    { fromPersonId, toPersonId }
  );

  if (persons.records.length === 0) return conflicts;

  const fromGender = persons.records[0].get("fromGender") as string | null;
  const genderConflict = genderMismatch(type, fromGender);
  if (genderConflict) conflicts.push(genderConflict);

  if (PARENT_TYPES.includes(type)) {
    const fatherCheck = await session.run(
      `
      MATCH (child:Person {id: $toPersonId})
      OPTIONAL MATCH (existing:Person)-[r:FATHER_OF]->(child)
      WHERE coalesce(r.official, true) = true
      RETURN existing.id AS existingId
      `,
      { toPersonId }
    );
    const existingFather = fatherCheck.records[0]?.get("existingId") as string | null;
    if (type === "FATHER_OF" && existingFather && existingFather !== fromPersonId) {
      conflicts.push({
        code: "DUPLICATE_FATHER",
        message: "This person already has a registered father"
      });
    }

    const motherCheck = await session.run(
      `
      MATCH (child:Person {id: $toPersonId})
      OPTIONAL MATCH (existing:Person)-[r:MOTHER_OF]->(child)
      WHERE coalesce(r.official, true) = true
      RETURN existing.id AS existingId
      `,
      { toPersonId }
    );
    const existingMother = motherCheck.records[0]?.get("existingId") as string | null;
    if (type === "MOTHER_OF" && existingMother && existingMother !== fromPersonId) {
      conflicts.push({
        code: "DUPLICATE_MOTHER",
        message: "This person already has a registered mother"
      });
    }

    const cycleCheck = await session.run(
      `
      MATCH (parent:Person {id: $fromPersonId}), (child:Person {id: $toPersonId})
      RETURN EXISTS { MATCH (child)-[:FATHER_OF|MOTHER_OF|PARENT_OF*1..10]->(parent) } AS wouldCycle
      `,
      { fromPersonId, toPersonId }
    );
    if (cycleCheck.records[0]?.get("wouldCycle") === true) {
      conflicts.push({
        code: "ANCESTRY_CYCLE",
        message: "This parent link would create an impossible ancestry cycle"
      });
    }
  }

  if (type === "SIBLING_OF") {
    const parentChild = await session.run(
      `
      MATCH (a:Person {id: $fromPersonId}), (b:Person {id: $toPersonId})
      RETURN EXISTS {
        MATCH (a)-[:FATHER_OF|MOTHER_OF|PARENT_OF]->(b)
      } OR EXISTS {
        MATCH (b)-[:FATHER_OF|MOTHER_OF|PARENT_OF]->(a)
      } AS parentChildRelation
      `,
      { fromPersonId, toPersonId }
    );
    if (parentChild.records[0]?.get("parentChildRelation") === true) {
      conflicts.push({
        code: "SIBLING_PARENT_CONFLICT",
        message: "A parent-child pair cannot also be siblings"
      });
    }
  }

  if (SPOUSE_TYPES.includes(type)) {
    const spouseCheck = await session.run(
      `
      MATCH (a:Person {id: $fromPersonId}), (b:Person {id: $toPersonId})
      RETURN EXISTS {
        MATCH (a)-[:HUSBAND_OF|WIFE_OF|MARRIED_TO]-(b)
      } AS alreadySpouses
      `,
      { fromPersonId, toPersonId }
    );
    if (spouseCheck.records[0]?.get("alreadySpouses") === true) {
      conflicts.push({
        code: "DUPLICATE_UNION",
        message: "These persons are already linked as spouses"
      });
    }
  }

  const pendingOpposite = await session.run(
    `
    MATCH (req:RelationshipRequest)
    WHERE req.status IN ['pending', 'contested']
      AND req.type = $type
      AND req.fromPersonId = $toPersonId
      AND req.toPersonId = $fromPersonId
    RETURN req.id AS id
    LIMIT 1
    `,
    { type, fromPersonId, toPersonId }
  );
  if (pendingOpposite.records.length > 0) {
    conflicts.push({
      code: "OPPOSITE_PENDING_REQUEST",
      message: "An opposite pending request already exists for this relationship"
    });
  }

  const contradictoryPending = await session.run(
    `
    MATCH (req:RelationshipRequest)
    WHERE req.status IN ['pending', 'contested']
      AND (
      (req.type IN ['FATHER_OF','MOTHER_OF','PARENT_OF'] AND $type IN ['FATHER_OF','MOTHER_OF','PARENT_OF'] AND req.toPersonId = $toPersonId AND req.fromPersonId <> $fromPersonId)
      OR (req.type = 'SIBLING_OF' AND $type IN ['FATHER_OF','MOTHER_OF','PARENT_OF'] AND ((req.fromPersonId = $toPersonId AND req.toPersonId = $fromPersonId) OR (req.fromPersonId = $fromPersonId AND req.toPersonId = $toPersonId)))
    )
    RETURN req.id AS id, req.type AS type
    LIMIT 1
    `,
    { type, fromPersonId, toPersonId }
  );
  if (contradictoryPending.records.length > 0) {
    const otherType = contradictoryPending.records[0].get("type") as string;
    conflicts.push({
      code: "CONTRADICTORY_PENDING",
      message: `A contradictory pending request exists (${otherType})`
    });
  }

  return conflicts;
}


// ---------- Âges et liens de sang impossibles ----------
const PARENT_RELS = "FATHER_OF|MOTHER_OF|PARENT_OF";
const SIBLING_RELS = "SIBLING_OF|FULL_SIBLING_OF|HALF_SIBLING_OF";
/** Écart minimal entre un parent et son enfant. */
export const MIN_PARENT_AGE_GAP_YEARS = 13;

/** Lit une date de naissance libre : « 1975 », « 1975-03-12 » ou « 12/03/1975 ». */
export function parseBirth(raw?: string | null): { year: number; time?: number } | null {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { year: +m[1], time: Date.UTC(+m[1], +m[2] - 1, +m[3]) };
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return { year: +m[3], time: Date.UTC(+m[3], +m[2] - 1, +m[1]) };
  m = s.match(/\b(1[89]\d{2}|20\d{2})\b/);
  return m ? { year: +m[1] } : null;
}

/** Vrai si le parent n'a pas au moins 13 ans de plus que l'enfant (ou est plus jeune que lui). */
export function parentTooYoung(parentBirth?: string | null, childBirth?: string | null): boolean {
  const p = parseBirth(parentBirth);
  const c = parseBirth(childBirth);
  if (!p || !c) return false;
  if (p.time !== undefined && c.time !== undefined) {
    return (c.time - p.time) / (365.25 * 86_400_000) < MIN_PARENT_AGE_GAP_YEARS;
  }
  return c.year - p.year < MIN_PARENT_AGE_GAP_YEARS;
}

const PARENT_TOO_YOUNG: RelationshipConflict = {
  code: "PARENT_TOO_YOUNG",
  message: "Un parent doit avoir au moins 13 ans de plus que son enfant."
};

async function anyRow(session: Session, query: string, params: Record<string, unknown>): Promise<boolean> {
  const r = await session.run(query, params);
  return r.records.length > 0;
}

/** a est un ancêtre de b (jusqu'à 6 générations, liens officiels). */
const isAncestor = (session: Session, a: string, b: string) =>
  anyRow(
    session,
    `
    MATCH p = (:Person {id: $a})-[:${PARENT_RELS}*1..6]->(:Person {id: $b})
    WHERE all(r IN relationships(p) WHERE coalesce(r.official, true) = true)
    RETURN 1 LIMIT 1
    `,
    { a, b }
  );

/** Frères/sœurs déclarés, ou ayant au moins un parent en commun. */
const areSiblings = (session: Session, a: string, b: string) =>
  anyRow(
    session,
    `
    MATCH (x:Person {id: $a}), (y:Person {id: $b})
    WHERE EXISTS { MATCH (x)-[:${SIBLING_RELS}]-(y) }
       OR EXISTS { MATCH (x)<-[:${PARENT_RELS}]-(:Person)-[:${PARENT_RELS}]->(y) }
    RETURN 1 LIMIT 1
    `,
    { a, b }
  );

/** x est le frère ou la sœur d'un parent de y (oncle ou tante). */
const isUncleOrAunt = (session: Session, x: string, y: string) =>
  anyRow(
    session,
    `
    MATCH (x:Person {id: $x}), (y:Person {id: $y})
    MATCH (p:Person)-[:${PARENT_RELS}]->(y)
    WHERE p.id <> $x
      AND ( EXISTS { MATCH (x)-[:${SIBLING_RELS}]-(p) }
         OR EXISTS { MATCH (g:Person)-[:${PARENT_RELS}]->(x), (g)-[:${PARENT_RELS}]->(p) } )
    RETURN 1 LIMIT 1
    `,
    { x, y }
  );

async function detectAgeAndBloodConflicts(
  session: Session,
  type: UserRelationshipType,
  from: string,
  to: string
): Promise<RelationshipConflict[]> {
  const out: RelationshipConflict[] = [];

  if (PARENT_TYPES.includes(type)) {
    const r = await session.run(
      `MATCH (a:Person {id: $from}), (b:Person {id: $to}) RETURN a.birthDate AS parentBirth, b.birthDate AS childBirth`,
      { from, to }
    );
    const rec = r.records[0];
    if (rec && parentTooYoung(rec.get("parentBirth") as string | null, rec.get("childBirth") as string | null)) {
      out.push(PARENT_TOO_YOUNG);
    }
    if (await isUncleOrAunt(session, from, to)) {
      out.push({
        code: "PARENT_IS_UNCLE_AUNT",
        message: "Cette personne est l'oncle ou la tante : elle ne peut pas être le parent."
      });
    }
  } else if (type === "SIBLING_OF") {
    if ((await isAncestor(session, from, to)) || (await isAncestor(session, to, from))) {
      out.push({
        code: "SIBLING_IS_ANCESTOR",
        message: "Un parent, un grand-parent ou un descendant ne peut pas être frère ou sœur."
      });
    }
    if ((await isUncleOrAunt(session, from, to)) || (await isUncleOrAunt(session, to, from))) {
      out.push({
        code: "SIBLING_IS_UNCLE_AUNT",
        message:
          "Le frère ou la sœur d'un parent est un oncle ou une tante : cette personne ne peut pas être un frère ou une sœur."
      });
    }
  } else if (SPOUSE_TYPES.includes(type)) {
    if ((await isAncestor(session, from, to)) || (await isAncestor(session, to, from))) {
      out.push({
        code: "SPOUSE_IS_ANCESTOR",
        message: "Un parent, un grand-parent, un enfant ou un petit-enfant ne peut pas être un conjoint."
      });
    }
    if (await areSiblings(session, from, to)) {
      out.push({ code: "SPOUSE_IS_SIBLING", message: "Un frère ou une sœur ne peut pas être un conjoint." });
    }
    if ((await isUncleOrAunt(session, from, to)) || (await isUncleOrAunt(session, to, from))) {
      out.push({ code: "SPOUSE_IS_UNCLE_AUNT", message: "Un oncle ou une tante ne peut pas être un conjoint." });
    }
  }
  return out;
}

/** Contrôle une nouvelle date de naissance contre les parents et enfants déjà liés. */
export async function checkBirthDateAgainstFamily(
  session: Session,
  personId: string,
  newBirthDate: string
): Promise<RelationshipConflict | null> {
  const r = await session.run(
    `
    MATCH (p:Person {id: $personId})
    OPTIONAL MATCH (par:Person)-[:${PARENT_RELS}]->(p)
    WITH p, collect(DISTINCT par.birthDate) AS parents
    OPTIONAL MATCH (p)-[:${PARENT_RELS}]->(ch:Person)
    RETURN parents, collect(DISTINCT ch.birthDate) AS children
    `,
    { personId }
  );
  const rec = r.records[0];
  if (!rec) return null;
  const parents = (rec.get("parents") as Array<string | null>).filter(Boolean) as string[];
  const children = (rec.get("children") as Array<string | null>).filter(Boolean) as string[];
  if (parents.some((pb) => parentTooYoung(pb, newBirthDate)) || children.some((cb) => parentTooYoung(newBirthDate, cb))) {
    return {
      code: "BIRTHDATE_AGE_GAP",
      message: "Cette date de naissance ne respecte pas l'écart minimum de 13 ans entre un parent et son enfant."
    };
  }
  return null;
}

export async function detectRelationshipConflicts(
  session: Session,
  type: UserRelationshipType,
  fromPersonId: string,
  toPersonId: string
): Promise<RelationshipConflict[]> {
  const base = await detectBaseConflicts(session, type, fromPersonId, toPersonId);
  const extra = await detectAgeAndBloodConflicts(session, type, fromPersonId, toPersonId);
  return [...base, ...extra];
}
