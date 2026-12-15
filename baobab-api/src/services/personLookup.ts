import neo4j from "neo4j-driver";
import type { Session } from "neo4j-driver";

/** Types de liens qui forment l'arbre familial. */
const FAMILY_RELS =
  "PARENT_OF|FATHER_OF|MOTHER_OF|HUSBAND_OF|WIFE_OF|MARRIED_TO|CO_WIFE_OF|SIBLING_OF|FULL_SIBLING_OF|HALF_SIBLING_OF|COUSIN_OF";

export type LookupRow = {
  props: Record<string, unknown>;
  /** Déjà relié à moi dans l'arbre (au plus 8 liens d'écart). */
  linked: boolean;
  hops: number | null;
};

/**
 * Cherche d'abord dans la base de Baobab. Chaque mot tapé doit se retrouver dans le prénom, le nom, le surnom ou le village
 * (« paul kenfack » trouve Paul Kenfack). Les personnes déjà liées à moi sont toujours trouvées ; les autres seulement
 * si elles ont accepté d'apparaître dans les suggestions.
 */
export async function lookupRegistered(session: Session, meId: string, q: string, limit = 20): Promise<LookupRow[]> {
  const tokens = q
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 4);
  if (tokens.length === 0) return [];

  const r = await session.run(
    `
    MATCH (me:Person {id: $meId})
    MATCH (p:Person)
    WHERE p.id <> $meId
      AND ALL(t IN $tokens WHERE
            toLower(p.firstName) CONTAINS t
         OR toLower(p.lastName) CONTAINS t
         OR (p.nickname IS NOT NULL AND toLower(p.nickname) CONTAINS t)
         OR (p.village IS NOT NULL AND toLower(p.village) CONTAINS t))
    WITH me, p LIMIT 60
    OPTIONAL MATCH path = shortestPath((me)-[:${FAMILY_RELS}*1..8]-(p))
    WITH p, path
    WHERE path IS NOT NULL OR coalesce(p.appearInSuggestions, true) = true
    RETURN p, path IS NOT NULL AS linked, CASE WHEN path IS NULL THEN null ELSE length(path) END AS hops
    ORDER BY linked DESC, p.lastName, p.firstName
    LIMIT $limit
    `,
    { meId, tokens, limit: neo4j.int(limit) }
  );

  return r.records.map((rec) => {
    const hops = rec.get("hops");
    return {
      props: rec.get("p").properties as Record<string, unknown>,
      linked: Boolean(rec.get("linked")),
      hops: hops === null || hops === undefined ? null : typeof hops === "number" ? hops : hops.toNumber()
    };
  });
}
