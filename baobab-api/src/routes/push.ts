import { Router } from "express";
import { randomUUID } from "crypto";
import { z } from "zod";
import { getDriver } from "../db/neo4j";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { pushEnabled, vapidPublicKey } from "../services/push";

const pushRouter = Router();

// Clé publique (non secrète) nécessaire au navigateur pour s'abonner.
pushRouter.get("/key", (_req, res) => {
  res.json({ ok: true, data: { enabled: pushEnabled(), key: vapidPublicKey() } });
});

const subscribeSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(300), auth: z.string().min(5).max(100) }),
  lang: z.enum(["fr", "en"]).optional()
});

pushRouter.post("/subscribe", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = subscribeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Invalid subscription" });
  const { endpoint, keys, lang } = parsed.data;
  const me = req.auth!.personId;
  const session = getDriver().session();
  try {
    await session.run(
      `
      MATCH (p:Person {id: $me})
      MERGE (s:PushSubscription {endpoint: $endpoint})
        ON CREATE SET s.id = $id, s.createdAt = datetime()
      SET s.p256dh = $p256dh, s.auth = $auth, s.lang = $lang, s.updatedAt = datetime()
      WITH p, s
      OPTIONAL MATCH (old:Person)-[r:HAS_PUSH]->(s) WHERE old.id <> p.id
      DELETE r
      MERGE (p)-[:HAS_PUSH]->(s)
      `,
      { me, endpoint, id: randomUUID(), p256dh: keys.p256dh, auth: keys.auth, lang: lang ?? "fr" }
    );
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ ok: false, message: error instanceof Error ? error.message : "Failed to subscribe" });
  } finally {
    await session.close();
  }
});

pushRouter.post("/unsubscribe", requireAuth, async (req: AuthenticatedRequest, res) => {
  const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint : "";
  if (!endpoint) return res.status(400).json({ ok: false, message: "endpoint required" });
  const session = getDriver().session();
  try {
    await session.run(
      `MATCH (:Person {id: $me})-[:HAS_PUSH]->(s:PushSubscription {endpoint: $endpoint}) DETACH DELETE s`,
      { me: req.auth!.personId, endpoint }
    );
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ ok: false, message: error instanceof Error ? error.message : "Failed to unsubscribe" });
  } finally {
    await session.close();
  }
});

export { pushRouter };
