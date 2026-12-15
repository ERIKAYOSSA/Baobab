import { Router, type Request } from "express";
import { randomBytes, randomUUID } from "crypto";
import neo4j, { type Session } from "neo4j-driver";
import { z } from "zod";
import { getDriver } from "../db/neo4j";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { autoRelationshipTypes, userRelationshipTypes } from "../schemas/relationship";
import { consumeStreamTicket, issueStreamTicket, pushToPeople, registerStream } from "../services/chatStream";
import { pushChatMessage } from "../services/push";

const chatRouter = Router();

// Flux temps réel : authentifié par un ticket à usage unique (EventSource ne peut pas envoyer d'en-tête).
chatRouter.get("/stream", (req, res) => {
  const ticket = typeof req.query.ticket === "string" ? req.query.ticket : "";
  const personId = consumeStreamTicket(ticket);
  if (!personId) {
    return res.status(401).json({ ok: false, message: "Invalid or expired ticket" });
  }
  registerStream(personId, res);
});

chatRouter.use(requireAuth);

chatRouter.post("/stream-ticket", (req: AuthenticatedRequest, res) => {
  res.json({ ok: true, data: { ticket: issueStreamTicket(req.auth!.personId) } });
});

type IdParams = { id: string };
type ChatRequest = AuthenticatedRequest & Request<IdParams>;

/** Liens familiaux qui relient deux personnes dans l'arbre (proche ou éloigné). */
const FAMILY_TYPES = [...userRelationshipTypes, ...autoRelationshipTypes].join("|");
const MAX_HOPS = 8;

/** Serveur de visioconférence (lien simple ouvert dans un nouvel onglet). Modifiable par variable. */
const CALL_BASE_URL = (process.env.CALL_BASE_URL ?? "https://meet.jit.si").replace(/\/$/, "");

const toNum = (v: unknown): number =>
  typeof v === "object" && v !== null && "low" in v ? (v as { low: number }).low : Number(v ?? 0);

const fail = (res: import("express").Response, status: number, message: string) =>
  res.status(status).json({ ok: false, message });

/** Peut-on discuter avec cette personne ? (compte actif + lié à moi dans l'arbre) */
async function canChat(session: Session, me: string, other: string): Promise<boolean> {
  const r = await session.run(
    `
    MATCH (a:Person {id: $me}), (b:Person {id: $other})
    WHERE coalesce(b.accountStatus, "active") = "active"
      AND b.phone IS NOT NULL
      AND EXISTS { MATCH (a)-[:${FAMILY_TYPES}*1..${MAX_HOPS}]-(b) }
    RETURN count(b) AS n
    `,
    { me, other }
  );
  return toNum(r.records[0]?.get("n")) > 0;
}

async function isMember(session: Session, me: string, id: string): Promise<boolean> {
  const r = await session.run(
    `MATCH (:Person {id: $me})-[:IN_CHAT]->(c:Conversation {id: $id}) RETURN count(c) AS n`,
    { me, id }
  );
  return toNum(r.records[0]?.get("n")) > 0;
}

function parseMeta(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function mapMessage(m: Record<string, unknown>, createdAt: string, first?: string, last?: string) {
  return {
    id: m.id as string,
    senderId: m.senderId as string,
    senderName: [first, last].filter(Boolean).join(" ") || null,
    kind: (m.kind as string) ?? "text",
    text: (m.text as string) ?? "",
    meta: parseMeta(m.meta),
    createdAt
  };
}

// ---------- Personnes avec qui je peux discuter ----------
chatRouter.get("/contacts", async (req: AuthenticatedRequest, res) => {
  const me = req.auth!.personId;
  const session = getDriver().session();
  try {
    const r = await session.run(
      `
      MATCH (a:Person {id: $me}), (p:Person)
      WHERE p.id <> $me
        AND p.phone IS NOT NULL
        AND coalesce(p.accountStatus, "active") = "active"
        AND EXISTS { MATCH (a)-[:${FAMILY_TYPES}*1..${MAX_HOPS}]-(p) }
      RETURN p
      ORDER BY p.firstName, p.lastName
      LIMIT 300
      `,
      { me }
    );
    const data = r.records.map((rec) => {
      const p = rec.get("p").properties as Record<string, unknown>;
      return {
        id: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        photoUrl: p.photoUrl ?? null,
        village: p.village ?? p.birthCity ?? null
      };
    });
    res.json({ ok: true, data });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to load contacts");
  } finally {
    await session.close();
  }
});

// ---------- Nombre total de messages non lus (pastille) ----------
chatRouter.get("/unread", async (req: AuthenticatedRequest, res) => {
  const me = req.auth!.personId;
  const session = getDriver().session();
  try {
    const r = await session.run(
      `
      MATCH (:Person {id: $me})-[mem:IN_CHAT]->(c:Conversation)
      OPTIONAL MATCH (c)-[:HAS_MESSAGE]->(m:Message)
      WHERE m.senderId <> $me AND m.createdAt > mem.lastReadAt
      RETURN count(m) AS unread
      `,
      { me }
    );
    res.json({ ok: true, data: { unread: toNum(r.records[0]?.get("unread")) } });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to count unread");
  } finally {
    await session.close();
  }
});

// ---------- Mes conversations ----------
chatRouter.get("/conversations", async (req: AuthenticatedRequest, res) => {
  const me = req.auth!.personId;
  const session = getDriver().session();
  try {
    const r = await session.run(
      `
      MATCH (:Person {id: $me})-[mem:IN_CHAT]->(c:Conversation)
      CALL {
        WITH c
        OPTIONAL MATCH (c)-[:HAS_MESSAGE]->(x:Message)
        WITH x ORDER BY x.createdAt DESC LIMIT 1
        RETURN x AS last
      }
      CALL {
        WITH c, mem
        OPTIONAL MATCH (c)-[:HAS_MESSAGE]->(y:Message)
        WHERE y.senderId <> $me AND y.createdAt > mem.lastReadAt
        RETURN count(y) AS unread
      }
      CALL {
        WITH c
        MATCH (p:Person)-[pm:IN_CHAT]->(c)
        RETURN collect({ id: p.id, firstName: p.firstName, lastName: p.lastName, photoUrl: p.photoUrl, role: coalesce(pm.role, "member") }) AS members
      }
      RETURN c, last, unread, members, mem.role AS myRole,
             toString(last.createdAt) AS lastAt,
             toString(c.createdAt) AS createdAtIso
      ORDER BY coalesce(last.createdAt, c.createdAt) DESC
      `,
      { me }
    );
    const data = r.records.map((rec) => {
      const c = rec.get("c").properties as Record<string, unknown>;
      const last = rec.get("last")?.properties as Record<string, unknown> | undefined;
      return {
        id: c.id as string,
        type: c.type as string,
        name: (c.name as string) ?? null,
        createdAt: rec.get("createdAtIso") as string,
        members: rec.get("members") as Array<Record<string, unknown>>,
        myRole: (rec.get("myRole") as string) ?? "member",
        unread: toNum(rec.get("unread")),
        last: last
          ? {
              kind: (last.kind as string) ?? "text",
              text: (last.text as string) ?? "",
              senderId: last.senderId as string,
              createdAt: rec.get("lastAt") as string
            }
          : null
      };
    });
    res.json({ ok: true, data });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to load conversations");
  } finally {
    await session.close();
  }
});

// ---------- Créer une discussion privée ou un groupe ----------
const createSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("direct"), personId: z.string().min(10).max(64) }),
  z.object({
    type: z.literal("group"),
    name: z.string().trim().min(1).max(80),
    memberIds: z.array(z.string().min(10).max(64)).min(1).max(50)
  })
]);

chatRouter.post("/conversations", async (req: AuthenticatedRequest, res) => {
  const me = req.auth!.personId;
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Invalid conversation");
  const body = parsed.data;
  const session = getDriver().session();
  try {
    if (body.type === "direct") {
      if (body.personId === me) return fail(res, 400, "Cannot chat with yourself");
      if (!(await canChat(session, me, body.personId))) {
        return fail(res, 403, "You can only chat with members of your family tree");
      }
      const key = [me, body.personId].sort().join(":");
      const r = await session.run(
        `
        MATCH (a:Person {id: $me}), (b:Person {id: $other})
        MERGE (c:Conversation {directKey: $key})
          ON CREATE SET c.id = $id, c.type = "direct", c.createdBy = $me, c.createdAt = datetime()
        MERGE (a)-[r1:IN_CHAT]->(c) ON CREATE SET r1.lastReadAt = datetime(), r1.role = "member"
        MERGE (b)-[r2:IN_CHAT]->(c) ON CREATE SET r2.lastReadAt = datetime(), r2.role = "member"
        RETURN c.id AS id
        `,
        { me, other: body.personId, key, id: randomUUID() }
      );
      return res.json({ ok: true, data: { id: r.records[0].get("id") as string } });
    }

    const memberIds = [...new Set(body.memberIds)].filter((id) => id !== me);
    if (memberIds.length === 0) return fail(res, 400, "Add at least one member");
    for (const id of memberIds) {
      if (!(await canChat(session, me, id))) {
        return fail(res, 403, "Every member must belong to your family tree");
      }
    }
    const id = randomUUID();
    await session.run(
      `
      MATCH (a:Person {id: $me})
      CREATE (c:Conversation {id: $id, type: "group", name: $name, createdBy: $me, createdAt: datetime()})
      CREATE (a)-[:IN_CHAT {lastReadAt: datetime(), role: "admin"}]->(c)
      `,
      { me, id, name: body.name }
    );
    await session.run(
      `
      MATCH (c:Conversation {id: $id})
      UNWIND $memberIds AS mid
      MATCH (p:Person {id: mid})
      CREATE (p)-[:IN_CHAT {lastReadAt: datetime(), role: "member"}]->(c)
      `,
      { id, memberIds }
    );
    res.json({ ok: true, data: { id } });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to create conversation");
  } finally {
    await session.close();
  }
});

// ---------- Messages ----------
chatRouter.get("/conversations/:id/messages", async (req: ChatRequest, res) => {
  const me = req.auth!.personId;
  const { id } = req.params;
  const after = typeof req.query.after === "string" && req.query.after ? req.query.after : null;
  const session = getDriver().session();
  try {
    if (!(await isMember(session, me, id))) return fail(res, 404, "Conversation not found");
    const r = await session.run(
      `
      MATCH (c:Conversation {id: $id})-[:HAS_MESSAGE]->(m:Message)
      WHERE $after IS NULL OR m.createdAt > datetime($after)
      OPTIONAL MATCH (s:Person {id: m.senderId})
      RETURN m, toString(m.createdAt) AS createdAtIso, s.firstName AS fn, s.lastName AS ln
      ORDER BY m.createdAt DESC
      LIMIT $limit
      `,
      { id, after, limit: neo4j.int(100) }
    );
    const data = r.records
      .map((rec) =>
        mapMessage(rec.get("m").properties, rec.get("createdAtIso") as string, rec.get("fn"), rec.get("ln"))
      )
      .reverse();
    await session.run(
      `MATCH (:Person {id: $me})-[mem:IN_CHAT]->(:Conversation {id: $id}) SET mem.lastReadAt = datetime()`,
      { me, id }
    );
    res.json({ ok: true, data });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to load messages");
  } finally {
    await session.close();
  }
});

async function postMessage(
  session: Session,
  me: string,
  conversationId: string,
  kind: "text" | "call" | "meeting",
  text: string,
  meta: Record<string, unknown> | null
) {
  const r = await session.run(
    `
    MATCH (c:Conversation {id: $id})
    CREATE (m:Message {id: $mid, conversationId: $id, senderId: $me, text: $text, kind: $kind, meta: $meta, createdAt: datetime()})
    CREATE (c)-[:HAS_MESSAGE]->(m)
    WITH m
    MATCH (p:Person {id: $me})
    RETURN m, toString(m.createdAt) AS createdAtIso, p.firstName AS fn, p.lastName AS ln
    `,
    { id: conversationId, mid: randomUUID(), me, text, kind, meta: meta ? JSON.stringify(meta) : null }
  );
  await session.run(
    `MATCH (:Person {id: $me})-[mem:IN_CHAT]->(:Conversation {id: $id}) SET mem.lastReadAt = datetime()`,
    { me, id: conversationId }
  );
  const rec = r.records[0];
  const message = mapMessage(rec.get("m").properties, rec.get("createdAtIso") as string, rec.get("fn"), rec.get("ln"));

  // Envoi instantané à tous les membres connectés.
  const members = await session.run(
    `MATCH (p:Person)-[:IN_CHAT]->(:Conversation {id: $id}) RETURN p.id AS id`,
    { id: conversationId }
  );
  const memberIds = members.records.map((m) => m.get("id") as string);
  pushToPeople(memberIds, "chat", { conversationId, message });
  // Téléphone verrouillé / application fermée : notification push (sauf pour l'expéditeur).
  const preview =
    kind === "call" ? "📞" : kind === "meeting" ? `📅 ${message.text}` : message.text;
  pushChatMessage(
    memberIds.filter((id) => id !== me),
    conversationId,
    message.senderName ?? "",
    preview
  );
  return message;
}

const textSchema = z.object({ text: z.string().trim().min(1).max(2000) });

chatRouter.post("/conversations/:id/messages", async (req: ChatRequest, res) => {
  const me = req.auth!.personId;
  const { id } = req.params;
  const parsed = textSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Message must be 1 to 2000 characters");
  const session = getDriver().session();
  try {
    if (!(await isMember(session, me, id))) return fail(res, 404, "Conversation not found");
    const message = await postMessage(session, me, id, "text", parsed.data.text, null);
    res.status(201).json({ ok: true, data: message });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to send message");
  } finally {
    await session.close();
  }
});

const newRoom = () => `baobab-${randomBytes(8).toString("hex")}`;

// ---------- Appel audio / vidéo : partage un lien de salle ----------
chatRouter.post("/conversations/:id/call", async (req: ChatRequest, res) => {
  const me = req.auth!.personId;
  const { id } = req.params;
  const audioOnly = req.body?.audioOnly === true;
  const session = getDriver().session();
  try {
    if (!(await isMember(session, me, id))) return fail(res, 404, "Conversation not found");
    const room = newRoom();
    const message = await postMessage(session, me, id, "call", "", {
      room,
      audioOnly,
      url: `${CALL_BASE_URL}/${room}`
    });
    res.status(201).json({ ok: true, data: message });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to start call");
  } finally {
    await session.close();
  }
});

// ---------- Réunion de famille planifiée ----------
const meetingSchema = z.object({
  title: z.string().trim().min(1).max(120),
  startsAt: z.string().datetime({ offset: true }),
  audioOnly: z.boolean().optional()
});

chatRouter.post("/conversations/:id/meetings", async (req: ChatRequest, res) => {
  const me = req.auth!.personId;
  const { id } = req.params;
  const parsed = meetingSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "A title and a valid date are required");
  if (new Date(parsed.data.startsAt).getTime() < Date.now() - 5 * 60_000) {
    return fail(res, 400, "The meeting date must be in the future");
  }
  const session = getDriver().session();
  try {
    if (!(await isMember(session, me, id))) return fail(res, 404, "Conversation not found");
    const room = newRoom();
    const message = await postMessage(session, me, id, "meeting", parsed.data.title, {
      title: parsed.data.title,
      startsAt: parsed.data.startsAt,
      room,
      audioOnly: parsed.data.audioOnly === true,
      url: `${CALL_BASE_URL}/${room}`
    });
    res.status(201).json({ ok: true, data: message });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to schedule meeting");
  } finally {
    await session.close();
  }
});

// ---------- Marquer une discussion comme lue ----------
chatRouter.post("/conversations/:id/read", async (req: ChatRequest, res) => {
  const me = req.auth!.personId;
  const session = getDriver().session();
  try {
    await session.run(
      `MATCH (:Person {id: $me})-[mem:IN_CHAT]->(:Conversation {id: $id}) SET mem.lastReadAt = datetime()`,
      { me, id: req.params.id }
    );
    res.json({ ok: true });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to mark as read");
  } finally {
    await session.close();
  }
});

// ---------- Quitter une discussion ----------
chatRouter.post("/conversations/:id/leave", async (req: ChatRequest, res) => {
  const me = req.auth!.personId;
  const { id } = req.params;
  const session = getDriver().session();
  try {
    if (!(await isMember(session, me, id))) return fail(res, 404, "Conversation not found");
    await session.run(`MATCH (:Person {id: $me})-[mem:IN_CHAT]->(:Conversation {id: $id}) DELETE mem`, { me, id });
    // Groupe sans administrateur : le plus ancien membre restant le devient.
    await session.run(
      `
      MATCH (c:Conversation {id: $id, type: "group"})
      WHERE NOT EXISTS { MATCH (:Person)-[a:IN_CHAT]->(c) WHERE a.role = "admin" }
      MATCH (p:Person)-[mem:IN_CHAT]->(c)
      WITH mem ORDER BY mem.lastReadAt ASC LIMIT 1
      SET mem.role = "admin"
      `,
      { id }
    );
    // Plus aucun membre : on supprime la conversation et ses messages.
    await session.run(
      `
      MATCH (c:Conversation {id: $id})
      WHERE NOT EXISTS { MATCH (:Person)-[:IN_CHAT]->(c) }
      OPTIONAL MATCH (c)-[:HAS_MESSAGE]->(m:Message)
      DETACH DELETE m, c
      `,
      { id }
    );
    res.json({ ok: true });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to leave conversation");
  } finally {
    await session.close();
  }
});

// ---------- Lien de parenté avec moi (affiché à côté du nom dans les groupes) ----------
type Kin = { label: string; group: string };
const PARENT_LINKS = "FATHER_OF|MOTHER_OF|PARENT_OF";
const KIN_DEPTH = 6;

/** Nom du lien (d1 = générations entre moi et l'ancêtre commun, d2 = entre l'autre personne et lui). */
function kinNoun(d1: number, d2: number, halfOnly: boolean, f: boolean): { noun: string; group: string } | null {
  const pick = (m: string, w: string) => (f ? w : m);
  if (d1 === 0 && d2 === 0) return null;
  if (d2 === 0) {
    if (d1 === 1) return { noun: pick("père", "mère"), group: "parent" };
    if (d1 === 2) return { noun: pick("grand-père", "grand-mère"), group: "grandparent" };
    if (d1 === 3) return { noun: pick("arrière-grand-père", "arrière-grand-mère"), group: "grandparent" };
    return { noun: "ancêtre", group: "grandparent" };
  }
  if (d1 === 0) {
    if (d2 === 1) return { noun: pick("fils", "fille"), group: "child" };
    if (d2 === 2) return { noun: pick("petit-fils", "petite-fille"), group: "child" };
    if (d2 === 3) return { noun: pick("arrière-petit-fils", "arrière-petite-fille"), group: "child" };
    return { noun: "descendant", group: "child" };
  }
  if (d1 === 1 && d2 === 1) {
    return halfOnly
      ? { noun: pick("demi-frère", "demi-sœur"), group: "sibling" }
      : { noun: pick("frère", "sœur"), group: "sibling" };
  }
  if (d1 === 1) {
    if (d2 === 2) return { noun: pick("neveu", "nièce"), group: "nephew" };
    if (d2 === 3) return { noun: pick("petit-neveu", "petite-nièce"), group: "nephew" };
    return { noun: pick("neveu éloigné", "nièce éloignée"), group: "nephew" };
  }
  if (d2 === 1) {
    if (d1 === 2) return { noun: pick("oncle", "tante"), group: "uncle" };
    if (d1 === 3) return { noun: pick("grand-oncle", "grand-tante"), group: "uncle" };
    return { noun: pick("oncle éloigné", "tante éloignée"), group: "uncle" };
  }
  if (d1 === 2 && d2 === 2) return { noun: pick("cousin", "cousine"), group: "cousin" };
  return { noun: pick("cousin éloigné", "cousine éloignée"), group: "cousin" };
}

const possessive = (noun: string, female: boolean) =>
  `${female && !/^[aeiouyhàâéèêîôû]/i.test(noun) ? "ta" : "ton"} ${noun}`;

/** Ancêtres (et la personne elle-même, distance 0) de chaque identifiant. */
async function ancestorsOf(session: Session, ids: string[]): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  if (ids.length === 0) return out;
  const r = await session.run(
    `
    UNWIND $ids AS oid
    MATCH p = (a:Person {id: oid})<-[:${PARENT_LINKS}*0..${KIN_DEPTH}]-(anc:Person)
    WHERE all(r IN relationships(p) WHERE coalesce(r.official, true) = true)
    RETURN oid, anc.id AS aid, min(length(p)) AS d
    `,
    { ids }
  );
  for (const rec of r.records) {
    const oid = rec.get("oid") as string;
    if (!out.has(oid)) out.set(oid, new Map());
    out.get(oid)!.set(rec.get("aid") as string, toNum(rec.get("d")));
  }
  return out;
}

/** Ancêtre commun le plus proche entre deux personnes. */
function closestCommon(a?: Map<string, number>, b?: Map<string, number>) {
  if (!a || !b) return null;
  let best: { d1: number; d2: number } | null = null;
  let sharedParents = 0;
  for (const [aid, d1] of a) {
    const d2 = b.get(aid);
    if (d2 === undefined) continue;
    if (d1 === 1 && d2 === 1) sharedParents++;
    if (!best || d1 + d2 < best.d1 + best.d2) best = { d1, d2 };
  }
  return best ? { ...best, halfOnly: best.d1 === 1 && best.d2 === 1 && sharedParents < 2 } : null;
}

async function getKinships(session: Session, me: string, ids: string[]): Promise<Record<string, Kin>> {
  const targets = [...new Set(ids)].filter((id) => id !== me).slice(0, 200);
  const out: Record<string, Kin> = {};
  if (targets.length === 0) return out;

  const spouseRows = await session.run(
    `MATCH (:Person {id: $me})-[r:HUSBAND_OF|WIFE_OF|MARRIED_TO|CO_WIFE_OF]-(b:Person) RETURN b.id AS id, type(r) AS t`,
    { me }
  );
  const spouseType = new Map<string, string>(spouseRows.records.map((x) => [x.get("id") as string, x.get("t") as string]));

  const declaredRows = await session.run(
    `
    MATCH (:Person {id: $me})-[r:SIBLING_OF|FULL_SIBLING_OF|HALF_SIBLING_OF|COUSIN_OF]-(b:Person)
    WHERE b.id IN $ids
    RETURN b.id AS id, type(r) AS t
    `,
    { me, ids: targets }
  );
  const declared = new Map<string, string>(declaredRows.records.map((x) => [x.get("id") as string, x.get("t") as string]));

  const genderRows = await session.run(`MATCH (p:Person) WHERE p.id IN $ids RETURN p.id AS id, p.gender AS g`, { ids: targets });
  const gender = new Map<string, string | null>(genderRows.records.map((x) => [x.get("id") as string, x.get("g") as string | null]));

  // Jumeaux / triplés (naissance multiple) et demi-frères/sœurs confirmés par les deux personnes.
  const twinRows = await session.run(
    `MATCH (:Person {id: $me})-[:TWIN_OF]-(t:Person) WHERE t.id IN $ids RETURN t.id AS id, t.multipleBirth AS mb`,
    { me, ids: targets }
  );
  const twins = new Map<string, string>(twinRows.records.map((x) => [x.get("id") as string, (x.get("mb") as string) ?? "twin"]));
  const confirmedRows = await session.run(
    `MATCH (:Person {id: $me})-[r:HALF_SIBLING_CONFIRMED]-(b:Person) WHERE b.id IN $ids AND coalesce(r.complete, false) RETURN b.id AS id`,
    { me, ids: targets }
  );
  const halfConfirmed = new Set<string>(confirmedRows.records.map((x) => x.get("id") as string));

  const anc = await ancestorsOf(session, [me, ...targets, ...spouseType.keys()]);

  // Frères/sœurs déclarés entre deux ancêtres (ex. « le frère de ma mère ») sans grands-parents dans l'arbre :
  // on leur crée un parent commun virtuel, une génération plus haut, pour pouvoir calculer le lien.
  const ancestorIds = [...new Set([...anc.values()].flatMap((m) => [...m.keys()]))];
  if (ancestorIds.length > 1) {
    const sib = await session.run(
      `
      MATCH (a:Person)-[:SIBLING_OF|FULL_SIBLING_OF|HALF_SIBLING_OF]-(b:Person)
      WHERE a.id IN $ids AND b.id IN $ids AND a.id < b.id
      RETURN DISTINCT a.id AS a, b.id AS b
      `,
      { ids: ancestorIds }
    );
    for (const rec of sib.records) {
      const a = rec.get("a") as string;
      const b = rec.get("b") as string;
      const virtual = `sib:${a}|${b}`;
      for (const m of anc.values()) {
        for (const x of [a, b]) {
          const d = m.get(x);
          if (d === undefined || d < 1) continue; // les frères/sœurs directs passent par le lien déclaré
          const cur = m.get(virtual);
          if (cur === undefined || d + 1 < cur) m.set(virtual, d + 1);
        }
      }
    }
  }

  for (const id of targets) {
    const f = gender.get(id) === "female";

    const st = spouseType.get(id);
    if (st) {
      const noun = st === "CO_WIFE_OF" ? "co-épouse" : f ? "épouse" : "époux";
      out[id] = { label: possessive(noun, f), group: "spouse" };
      continue;
    }

    const tw = twins.get(id);
    if (tw) {
      const noun =
        tw === "triplet" ? (f ? "triplée" : "triplé")
        : tw === "quadruplet" ? (f ? "quadruplée" : "quadruplé")
        : tw === "quintuplet" ? (f ? "quintuplée" : "quintuplé")
        : f ? "sœur jumelle" : "frère jumeau";
      out[id] = { label: possessive(noun, f), group: "sibling" };
      continue;
    }

    const common = closestCommon(anc.get(me), anc.get(id));
    const k = common ? kinNoun(common.d1, common.d2, common.halfOnly, f) : null;
    if (k) {
      let noun = k.noun;
      if (common?.halfOnly && !halfConfirmed.has(id)) {
        // Demi-frère « certain » seulement si les deux ont leurs deux parents enregistrés ; sinon à confirmer.
        const realParents = (m?: Map<string, number>) => [...(m ?? [])].filter(([pid, d]) => d === 1 && !pid.startsWith("sib:")).length;
        if (realParents(anc.get(me)) < 2 || realParents(anc.get(id)) < 2) noun = `${noun} (à confirmer)`;
      }
      out[id] = { label: possessive(noun, f), group: k.group };
      continue;
    }

    const d = declared.get(id);
    if (d) {
      const noun =
        d === "COUSIN_OF"
          ? f ? "cousine" : "cousin"
          : d === "HALF_SIBLING_OF"
            ? f ? "demi-sœur" : "demi-frère"
            : f ? "sœur" : "frère";
      out[id] = { label: possessive(noun, f), group: d === "COUSIN_OF" ? "cousin" : "sibling" };
      continue;
    }

    // Famille par alliance : parent de mon conjoint ou de ma conjointe.
    let inlaw = false;
    for (const sid of spouseType.keys()) {
      if (closestCommon(anc.get(sid), anc.get(id))) {
        inlaw = true;
        break;
      }
    }
    out[id] = inlaw ? { label: "de ta belle-famille", group: "inlaw" } : { label: "de la famille", group: "other" };
  }
  return out;
}

chatRouter.get("/conversations/:id/relations", async (req: ChatRequest, res) => {
  const me = req.auth!.personId;
  const { id } = req.params;
  const session = getDriver().session();
  try {
    if (!(await isMember(session, me, id))) return fail(res, 404, "Conversation not found");
    const r = await session.run(
      `
      MATCH (c:Conversation {id: $id})
      OPTIONAL MATCH (p:Person)-[:IN_CHAT]->(c)
      WITH c, collect(DISTINCT p.id) AS memberIds
      OPTIONAL MATCH (c)-[:HAS_MESSAGE]->(m:Message)
      RETURN memberIds + collect(DISTINCT m.senderId) AS ids
      `,
      { id }
    );
    const ids = ((r.records[0]?.get("ids") as Array<string | null>) ?? []).filter((x): x is string => !!x);
    res.json({ ok: true, data: await getKinships(session, me, ids) });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to load relations");
  } finally {
    await session.close();
  }
});

/** Prévient les membres qu'un message / un membre / un groupe a été supprimé (temps réel). */
const notifyUpdate = (
  personIds: string[],
  payload: { conversationId: string; action: "message_deleted" | "member_removed" | "conversation_deleted"; messageId?: string; personId?: string }
) => pushToPeople(personIds, "chat_update", payload);

async function memberIdsOf(session: Session, id: string): Promise<string[]> {
  const r = await session.run(`MATCH (p:Person)-[:IN_CHAT]->(:Conversation {id: $id}) RETURN p.id AS id`, { id });
  return r.records.map((x) => x.get("id") as string);
}

/** Mon rôle dans la conversation (null si je n'en fais pas partie). */
async function myChatRole(session: Session, me: string, id: string): Promise<{ role: string; type: string } | null> {
  const r = await session.run(
    `MATCH (:Person {id: $me})-[mem:IN_CHAT]->(c:Conversation {id: $id}) RETURN coalesce(mem.role, "member") AS role, c.type AS type`,
    { me, id }
  );
  if (r.records.length === 0) return null;
  return { role: r.records[0].get("role") as string, type: r.records[0].get("type") as string };
}

// ---------- Supprimer un message (le sien ; l'admin peut supprimer ceux des autres dans un groupe) ----------
chatRouter.delete("/conversations/:id/messages/:messageId", async (req: AuthenticatedRequest & Request<{ id: string; messageId: string }>, res) => {
  const me = req.auth!.personId;
  const { id, messageId } = req.params;
  const session = getDriver().session();
  try {
    const mine = await myChatRole(session, me, id);
    if (!mine) return fail(res, 404, "Conversation not found");
    const found = await session.run(
      `MATCH (:Conversation {id: $id})-[:HAS_MESSAGE]->(m:Message {id: $mid}) RETURN m.senderId AS senderId`,
      { id, mid: messageId }
    );
    if (found.records.length === 0) return fail(res, 404, "Message not found");
    const isSender = found.records[0].get("senderId") === me;
    const isGroupAdmin = mine.type === "group" && mine.role === "admin";
    if (!isSender && !isGroupAdmin) return fail(res, 403, "You can only delete your own messages");
    await session.run(`MATCH (m:Message {id: $mid, conversationId: $id}) DETACH DELETE m`, { id, mid: messageId });
    notifyUpdate(await memberIdsOf(session, id), { conversationId: id, action: "message_deleted", messageId });
    res.json({ ok: true });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to delete message");
  } finally {
    await session.close();
  }
});

// ---------- Retirer un membre d'un groupe (admin uniquement) ----------
chatRouter.delete("/conversations/:id/members/:personId", async (req: AuthenticatedRequest & Request<{ id: string; personId: string }>, res) => {
  const me = req.auth!.personId;
  const { id, personId } = req.params;
  const session = getDriver().session();
  try {
    const mine = await myChatRole(session, me, id);
    if (!mine) return fail(res, 404, "Conversation not found");
    if (mine.type !== "group") return fail(res, 400, "Only groups have removable members");
    if (mine.role !== "admin") return fail(res, 403, "Only a group admin can remove members");
    if (personId === me) return fail(res, 400, "Use leave to exit the group yourself");
    const before = await memberIdsOf(session, id);
    if (!before.includes(personId)) return fail(res, 404, "Member not found");
    await session.run(`MATCH (:Person {id: $personId})-[mem:IN_CHAT]->(:Conversation {id: $id}) DELETE mem`, { personId, id });
    notifyUpdate(before, { conversationId: id, action: "member_removed", personId });
    res.json({ ok: true });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to remove member");
  } finally {
    await session.close();
  }
});

// ---------- Supprimer un groupe entier (admin uniquement) ----------
chatRouter.delete("/conversations/:id", async (req: ChatRequest, res) => {
  const me = req.auth!.personId;
  const { id } = req.params;
  const session = getDriver().session();
  try {
    const mine = await myChatRole(session, me, id);
    if (!mine) return fail(res, 404, "Conversation not found");
    if (mine.type !== "group") return fail(res, 400, "Only groups can be deleted");
    if (mine.role !== "admin") return fail(res, 403, "Only a group admin can delete the group");
    const members = await memberIdsOf(session, id);
    await session.run(
      `
      MATCH (c:Conversation {id: $id})
      OPTIONAL MATCH (c)-[:HAS_MESSAGE]->(m:Message)
      DETACH DELETE m, c
      `,
      { id }
    );
    notifyUpdate(members, { conversationId: id, action: "conversation_deleted" });
    res.json({ ok: true });
  } catch (error) {
    fail(res, 500, error instanceof Error ? error.message : "Failed to delete group");
  } finally {
    await session.close();
  }
});

export { chatRouter, getKinships };
