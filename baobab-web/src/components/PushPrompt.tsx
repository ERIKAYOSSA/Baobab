import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { toast } from "sonner";
import { tr, useI18n } from "../lib/i18n/I18nProvider";
import { disablePush, enablePush, getPushState, type PushState } from "../lib/push";

/** Invite à activer les notifications push (alertes même application fermée). */
export function PushPrompt() {
  const { locale } = useI18n();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getPushState().then(setState);
  }, []);

  if (state === null || state === "unsupported") return null;

  const turnOn = async () => {
    setBusy(true);
    try {
      await enablePush(locale === "en" ? "en" : "fr");
      setState("on");
      toast.success(tr("Notifications activées !"));
    } catch {
      setState(await getPushState());
      toast.error(tr("Impossible d'activer les notifications"));
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    try {
      await disablePush();
    } finally {
      setState(await getPushState());
      setBusy(false);
    }
  };

  if (state === "on") {
    return (
      <div className="mx-3 mt-3 flex items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-primary" /> {tr("Notifications activées")}
        </span>
        <button onClick={() => void turnOff()} disabled={busy} className="underline underline-offset-2 disabled:opacity-50">
          {tr("Désactiver")}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-3 mt-3 rounded-2xl border border-primary/30 bg-primary/5 p-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <BellOff className="h-4 w-4 text-primary" /> {tr("Alertes même quand l'application est fermée")}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {state === "needs-install"
          ? tr("Sur iPhone, ouvre Baobab dans Safari, touche Partager puis « Sur l'écran d'accueil », puis ouvre l'application depuis l'écran d'accueil pour activer les notifications.")
          : state === "denied"
            ? tr("Notifications bloquées : autorise-les dans les réglages du navigateur pour ce site.")
            : state === "unavailable"
              ? tr("Les notifications ne sont pas encore disponibles sur le serveur.")
              : tr("Active les notifications pour être prévenu(e) des messages et des demandes de lien, même quand Baobab est fermé.")}
      </p>
      {state === "off" && (
        <button
          onClick={() => void turnOn()}
          disabled={busy}
          className="mt-2 h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {tr("Activer les notifications")}
        </button>
      )}
    </div>
  );
}
