import webpush from "web-push";
import { getDriver } from "../db/neo4j";
import { isOnline } from "./chatStream";

/**
 * Notifications push (téléphone verrouillé ou application fermée).
 * Variables d'environnement : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ex. mailto:contact@our-baobab.app).
 * Sans clés, les envois sont simplement ignorés. Clés : npx web-push generate-vapid-keys
 */
const PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY ?? "";
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY ?? "";
const SUBJECT = process.env.VAPID_SUBJECT ?? "mailto:contact@our-baobab.app";

let configured = false;
if (PUBLIC_KEY && PRIVATE_KEY) {
  webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
  configured = true;
}

export const pushEnabled = () => configured;
export const vapidPublicKey = () => PUBLIC_KEY;

type Lang = "fr" | "en";
type PushMessage = { title: string; body: string; url: string; tag?: string };

const TEXT = {
  approval_required: {
    fr: { title: "Nouvelle demande de lien", body: "Ouvre Baobab pour répondre." },
    en: { title: "New link request", body: "Open Baobab to reply." }
  },
  origin_match: {
    fr: { title: "Nouvelle information", body: "Ouvre Baobab pour la consulter." },
    en: { title: "New information", body: "Open Baobab to view it." }
  },
  link_suggestion: {
    fr: { title: "Un proche a peut-être un lien avec toi", body: "Ouvre Baobab pour répondre." },
    en: { title: "A relative may be linked to you too", body: "Open Baobab to reply." }
  },
  accepted: {
    fr: { title: "Lien confirmé", body: "Une de tes demandes de lien a été acceptée." },
    en: { title: "Link confirmed", body: "One of your link requests was accepted." }
  },
  rejected: {
    fr: { title: "Demande refusée", body: "Une de tes demandes de lien a été refusée." },
    en: { title: "Request declined", body: "One of your link requests was declined." }
  }
} as const;

export type PushKind = keyof typeof TEXT;

/** Envoie le même événement à plusieurs personnes (les langues sont choisies par abonnement). */
async function deliver(personIds: string[], build: (lang: Lang) => PushMessage): Promise<void> {
  if (!configured || personIds.length === 0) return;
  const session = getDriver().session();
  try {
    const result = await session.run(
      `
      MATCH (p:Person)-[:HAS_PUSH]->(s:PushSubscription)
      WHERE p.id IN $ids
      RETURN s.id AS id, s.endpoint AS endpoint, s.p256dh AS p256dh, s.auth AS auth, coalesce(s.lang, "fr") AS lang
      `,
      { ids: personIds }
    );
    const dead: string[] = [];
    await Promise.all(
      result.records.map(async (r) => {
        const lang: Lang = r.get("lang") === "en" ? "en" : "fr";
        try {
          await webpush.sendNotification(
            { endpoint: r.get("endpoint"), keys: { p256dh: r.get("p256dh"), auth: r.get("auth") } },
            JSON.stringify(build(lang)),
            { TTL: 60 * 60 * 24 }
          );
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) dead.push(r.get("id") as string);
        }
      })
    );
    if (dead.length > 0) {
      await session.run(`MATCH (s:PushSubscription) WHERE s.id IN $dead DETACH DELETE s`, { dead });
    }
  } catch {
    /* le push est facultatif : on ne bloque jamais l'action principale */
  } finally {
    await session.close();
  }
}

/** Alerte de demande de lien : seulement pour ceux qui n'ont pas l'application ouverte. */
export function pushRequestEvent(personIds: string[], kind: PushKind): void {
  const offline = personIds.filter((id) => !isOnline(id));
  void deliver(offline, (lang) => ({ ...TEXT[kind][lang], url: "/notifications", tag: `req-${kind}` }));
}

/** Alerte de nouveau message : seulement pour ceux qui n'ont pas l'application ouverte. */
export function pushChatMessage(
  personIds: string[],
  conversationId: string,
  senderName: string,
  preview: string
): void {
  const offline = personIds.filter((id) => !isOnline(id));
  void deliver(offline, () => ({
    title: senderName || "Baobab",
    body: preview.length > 120 ? `${preview.slice(0, 117)}…` : preview,
    url: `/chat/${conversationId}`,
    tag: `chat-${conversationId}`
  }));
}
