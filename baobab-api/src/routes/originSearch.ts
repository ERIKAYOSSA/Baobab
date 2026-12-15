import { Router, type Request, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { getDriver } from "../db/neo4j";
import {
  OriginError,
  createNotice,
  deleteNotice,
  findWebLeads,
  listForOwner,
  noticeSchema,
  respond,
  webSearchForPerson,
  webSearchSchema
} from "../services/originSearch";

const originSearchRouter = Router();

function fail(res: Response, error: unknown, fallback: string) {
  if (error instanceof OriginError) return res.status(error.status).json({ ok: false, message: error.message });
  return res.status(500).json({ ok: false, message: fallback, error: error instanceof Error ? error.message : "Unknown error" });
}

/** Mes recherches et mes correspondances (sans aucune information sur l'autre personne). */
originSearchRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const session = getDriver().session();
  try {
    res.json({ ok: true, data: await listForOwner(session, req.auth!.personId) });
  } catch (error) {
    fail(res, error, "Failed to load searches");
  } finally {
    await session.close();
  }
});

/** Nouvelle recherche : elle est comparée tout de suite aux recherches complémentaires. */
originSearchRouter.post("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = noticeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Recherche invalide" });
  }
  const session = getDriver().session();
  try {
    const created = await createNotice(session, req.auth!.personId, parsed.data);
    res.status(201).json({ ok: true, data: { ...created, ...(await listForOwner(session, req.auth!.personId)) } });
  } catch (error) {
    fail(res, error, "Failed to create search");
  } finally {
    await session.close();
  }
});

/** Retirer une recherche. */
originSearchRouter.delete("/:id", requireAuth, async (req: AuthenticatedRequest & Request<{ id: string }>, res) => {
  const session = getDriver().session();
  try {
    await deleteNotice(session, req.auth!.personId, req.params.id);
    res.json({ ok: true, data: await listForOwner(session, req.auth!.personId) });
  } catch (error) {
    fail(res, error, "Failed to delete search");
  } finally {
    await session.close();
  }
});

/** Élargir la recherche d'un proche non trouvé dans Baobab (sources généalogiques publiques uniquement). */
originSearchRouter.post("/web-search", requireAuth, async (req: AuthenticatedRequest, res) => {
  if (req.body?.confirm !== true) {
    return res.status(400).json({ ok: false, message: "Confirme que tu cherches un membre de ta famille." });
  }
  const parsed = webSearchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Recherche invalide" });
  }
  const session = getDriver().session();
  try {
    res.json({ ok: true, data: { leads: await webSearchForPerson(session, req.auth!.personId, parsed.data) } });
  } catch (error) {
    fail(res, error, "Failed to search the web");
  } finally {
    await session.close();
  }
});

/** Pistes sur le web : sources généalogiques publiques uniquement, jamais pour un parent ou un enfant. */
originSearchRouter.post("/:id/web-leads", requireAuth, async (req: AuthenticatedRequest & Request<{ id: string }>, res) => {
  if (req.body?.confirm !== true) {
    return res.status(400).json({ ok: false, message: "Confirme que tu cherches des membres de ta famille." });
  }
  const session = getDriver().session();
  try {
    res.json({ ok: true, data: { leads: await findWebLeads(session, req.auth!.personId, req.params.id) } });
  } catch (error) {
    fail(res, error, "Failed to search the web");
  } finally {
    await session.close();
  }
});

/** Accepter ou refuser une correspondance. Le contact n'existe que si les deux acceptent. */
originSearchRouter.post(
  "/matches/:id/respond",
  requireAuth,
  async (req: AuthenticatedRequest & Request<{ id: string }>, res) => {
    if (typeof req.body?.accept !== "boolean") {
      return res.status(400).json({ ok: false, message: "accept must be true or false" });
    }
    const session = getDriver().session();
    try {
      await respond(session, req.auth!.personId, req.params.id, req.body.accept);
      res.json({ ok: true, data: await listForOwner(session, req.auth!.personId) });
    } catch (error) {
      fail(res, error, "Failed to answer");
    } finally {
      await session.close();
    }
  }
);

export { originSearchRouter };
