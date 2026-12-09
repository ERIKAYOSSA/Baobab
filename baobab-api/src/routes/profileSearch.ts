import { Router, type Request } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { getDriver } from "../db/neo4j";
import { SearchError, decide, getStatus, removeAll, runSearch, setConsent } from "../services/publicSearch";

const profileSearchRouter = Router();

type Res = import("express").Response;

function fail(res: Res, error: unknown, fallback: string) {
  if (error instanceof SearchError) return res.status(error.status).json({ ok: false, message: error.message });
  return res.status(500).json({ ok: false, message: fallback, error: error instanceof Error ? error.message : "Unknown error" });
}

/** État : accord, résultats à valider, informations confirmées. */
profileSearchRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const session = getDriver().session();
  try {
    res.json({ ok: true, data: await getStatus(session, req.auth!.personId) });
  } catch (error) {
    fail(res, error, "Failed to load status");
  } finally {
    await session.close();
  }
});

/** Donner ou retirer son accord (le retrait supprime tout ce qui a été importé). */
profileSearchRouter.post("/consent", requireAuth, async (req: AuthenticatedRequest, res) => {
  const session = getDriver().session();
  try {
    await setConsent(session, req.auth!.personId, req.body?.granted === true);
    res.json({ ok: true, data: await getStatus(session, req.auth!.personId) });
  } catch (error) {
    fail(res, error, "Failed to save consent");
  } finally {
    await session.close();
  }
});

/** Lance la recherche (2 fois par mois au maximum). */
profileSearchRouter.post("/run", requireAuth, async (req: AuthenticatedRequest, res) => {
  const session = getDriver().session();
  try {
    res.json({ ok: true, data: await runSearch(session, req.auth!.personId) });
  } catch (error) {
    fail(res, error, "Failed to run search");
  } finally {
    await session.close();
  }
});

/** « C'est moi » (confirm) ou « Ce n'est pas moi » (reject). */
profileSearchRouter.post(
  "/items/:id/decision",
  requireAuth,
  async (req: AuthenticatedRequest & Request<{ id: string }>, res) => {
    const decision = req.body?.decision;
    if (decision !== "confirm" && decision !== "reject") {
      return res.status(400).json({ ok: false, message: "decision must be confirm or reject" });
    }
    const session = getDriver().session();
    try {
      await decide(session, req.auth!.personId, req.params.id, decision);
      res.json({ ok: true, data: await getStatus(session, req.auth!.personId) });
    } catch (error) {
      fail(res, error, "Failed to save decision");
    } finally {
      await session.close();
    }
  }
);

/** Retire l'accord et supprime toutes les informations importées. */
profileSearchRouter.delete("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const session = getDriver().session();
  try {
    await removeAll(session, req.auth!.personId);
    res.json({ ok: true, data: await getStatus(session, req.auth!.personId) });
  } catch (error) {
    fail(res, error, "Failed to delete data");
  } finally {
    await session.close();
  }
});

export { profileSearchRouter };
