import { Router, type Request } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { getDriver } from "../db/neo4j";
import { getNotifications } from "../services/notifications";
import {
  createRelationshipRequest,
  PARTY_CONFLICT_CODES,
  partyAppellation,
  pendingRequestExists,
  relationshipExists
} from "../services/familyApproval";
import { detectRelationshipConflicts } from "../services/relationshipConflicts";
import { closeSuggestion, confirmHalfSibling, getPendingSuggestion } from "../services/linkSuggestions";
import { linkTwins } from "../services/twins";
import type { UserRelationshipType } from "../schemas/relationship";

const notificationsRouter = Router();

notificationsRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const personId = req.auth!.personId;
  const session = getDriver().session();

  try {
    const data = await getNotifications(session, personId);
    res.json({ ok: true, data });
  } catch (error) {
    res.status(500).json({
      ok: false,
      message: "Failed to fetch notifications",
      error: error instanceof Error ? error.message : "Unknown error"
    });
  } finally {
    await session.close();
  }
});

// ---------- « Oui, c'est aussi mon père / ma sœur… » : crée une vraie demande de lien ----------
notificationsRouter.post("/suggestions/:id/accept", requireAuth, async (req: AuthenticatedRequest & Request<{ id: string }>, res) => {
  const me = req.auth!.personId;
  const session = getDriver().session();
  try {
    const s = await getPendingSuggestion(session, req.params.id, me);
    if (!s) return res.status(404).json({ ok: false, message: "Suggestion not found" });

    // « Oui, nous sommes demi-frères/sœurs » : confirmation enregistrée (complète quand les deux ont répondu oui).
    if (s.kind === "half_sibling") {
      const other = s.fromPersonId === me ? s.toPersonId : s.fromPersonId;
      const complete = await confirmHalfSibling(session, me, other);
      await closeSuggestion(session, s.id, "accepted");
      return res.json({
        ok: true,
        message: complete
          ? "Lien de demi-frère/demi-sœur confirmé par vous deux."
          : "C'est noté. L'autre personne a aussi reçu la question."
      });
    }

    // « Oui, nous sommes jumeaux » : la naissance multiple est enregistrée pour les deux.
    if (s.kind === "twin") {
      await linkTwins(session, s.fromPersonId, s.toPersonId);
      await closeSuggestion(session, s.id, "accepted");
      return res.json({ ok: true, message: "Naissance multiple confirmée." });
    }

    const type = s.type as UserRelationshipType;

    if (await relationshipExists(session, type, s.fromPersonId, s.toPersonId)) {
      await closeSuggestion(session, s.id, "accepted");
      return res.status(409).json({ ok: false, message: "Relationship already exists" });
    }
    if (await pendingRequestExists(session, type, s.fromPersonId, s.toPersonId)) {
      return res.status(409).json({ ok: false, message: "A pending request already exists" });
    }

    const conflicts = await detectRelationshipConflicts(session, type, s.fromPersonId, s.toPersonId);
    const blocking = conflicts.filter((c) => !PARTY_CONFLICT_CODES.has(c.code));
    const party = conflicts.filter((c) => PARTY_CONFLICT_CODES.has(c.code));
    if (blocking.length > 0) {
      return res.status(409).json({ ok: false, message: "Relationship conflicts detected", conflicts: blocking });
    }

    let appellation: string | undefined;
    if (party.length) {
      const who = await session.run(`MATCH (p:Person {id: $me}) RETURN p.firstName AS fn, p.lastName AS ln`, { me });
      const name = [who.records[0]?.get("fn"), who.records[0]?.get("ln")].filter(Boolean).join(" ").trim();
      appellation = partyAppellation(type, name);
    }

    const result = await createRelationshipRequest(session, {
      type,
      requesterId: me,
      fromPersonId: s.fromPersonId,
      toPersonId: s.toPersonId,
      appellation,
      partyConflictCodes: party.map((c) => c.code)
    });
    await closeSuggestion(session, s.id, "accepted");

    res.status(result.status === "approved" ? 201 : 202).json({
      ok: true,
      message:
        result.status === "approved"
          ? "Lien créé et validé automatiquement."
          : "Demande de lien envoyée à la famille.",
      data: result
    });
  } catch (error) {
    res.status(500).json({
      ok: false,
      message: "Failed to accept suggestion",
      error: error instanceof Error ? error.message : "Unknown error"
    });
  } finally {
    await session.close();
  }
});

// ---------- « Non » : la suggestion disparaît et ne revient pas ----------
notificationsRouter.post("/suggestions/:id/dismiss", requireAuth, async (req: AuthenticatedRequest & Request<{ id: string }>, res) => {
  const session = getDriver().session();
  try {
    const s = await getPendingSuggestion(session, req.params.id, req.auth!.personId);
    if (!s) return res.status(404).json({ ok: false, message: "Suggestion not found" });
    await closeSuggestion(session, s.id, "dismissed");
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({
      ok: false,
      message: "Failed to dismiss suggestion",
      error: error instanceof Error ? error.message : "Unknown error"
    });
  } finally {
    await session.close();
  }
});

export { notificationsRouter };
