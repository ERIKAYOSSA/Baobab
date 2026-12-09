import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Check, ExternalLink, Loader2, ShieldCheck, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../lib/auth/AuthProvider";
import {
  ApiError,
  decidePublicInfo,
  deletePublicSearchData,
  getPublicSearchStatus,
  runPublicSearch,
  setPublicSearchConsent,
  type PublicInfoCategory,
  type PublicSearchStatus,
} from "../lib/api";
import { tr } from "../lib/i18n/I18nProvider";

const CATEGORY_LABEL: Record<PublicInfoCategory, string> = {
  origin_place: "Lieu d'origine",
  residence_place: "Lieu de résidence",
  name_variant: "Autre forme de ton nom",
};

const CONFIDENCE_LABEL = { high: "Fiabilité élevée", medium: "Fiabilité moyenne", low: "Fiabilité faible" } as const;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function ProfileSearchPage() {
  const navigate = useNavigate();
  const { useMocks, isAuthenticated } = useAuth();
  const [status, setStatus] = useState<PublicSearchStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (useMocks || !isAuthenticated) {
      setLoading(false);
      return;
    }
    getPublicSearchStatus()
      .then((r) => setStatus(r.data))
      .catch((e) => toast.error(e instanceof ApiError ? e.message : tr("Chargement impossible")))
      .finally(() => setLoading(false));
  }, [useMocks, isAuthenticated]);

  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : tr("Action impossible"), { duration: 6000 });

  const accept = async () => {
    setRunning(true);
    try {
      const consent = await setPublicSearchConsent(true);
      setStatus(consent.data);
      const res = await runPublicSearch();
      setStatus(res.data);
    } catch (e) {
      fail(e);
      getPublicSearchStatus().then((r) => setStatus(r.data)).catch(() => undefined);
    } finally {
      setRunning(false);
    }
  };

  const rerun = async () => {
    setRunning(true);
    try {
      setStatus((await runPublicSearch()).data);
    } catch (e) {
      fail(e);
    } finally {
      setRunning(false);
    }
  };

  const decide = async (id: string, decision: "confirm" | "reject") => {
    setBusyId(id);
    try {
      setStatus((await decidePublicInfo(id, decision)).data);
    } catch (e) {
      fail(e);
    } finally {
      setBusyId(null);
    }
  };

  const removeAll = async () => {
    if (!window.confirm(tr("Retirer ton accord et supprimer toutes les informations importées ?"))) return;
    try {
      setStatus((await deletePublicSearchData()).data);
      toast.success(tr("Informations supprimées"));
    } catch (e) {
      fail(e);
    }
  };

  const pending = status?.items.filter((i) => i.status === "pending") ?? [];
  const confirmed = status?.items.filter((i) => i.status === "confirmed") ?? [];

  return (
    <div className="px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top,0px))]">
      <button
        onClick={() => navigate(-1)}
        aria-label={tr("Retour")}
        className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-muted"
      >
        <ArrowLeft className="h-5 w-5" />
      </button>

      <h1 className="font-display text-2xl text-foreground">{tr("Retrouver ma famille")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {tr("Une IA cherche des informations publiques sur toi pour mieux te proposer des proches.")}
      </p>

      {loading && <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />}

      {!loading && (useMocks || !isAuthenticated) && (
        <p className="mt-6 rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
          {tr("Connecte-toi avec ton compte pour utiliser cette fonction.")}
        </p>
      )}

      {!loading && status && !status.available && (
        <p className="mt-6 rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
          {tr("Cette fonction n'est pas encore disponible.")}
        </p>
      )}

      {!loading && status?.available && status.adult === null && (
        <p className="mt-6 rounded-2xl border border-border bg-card p-4 text-sm text-foreground">
          {tr("Renseigne ta date de naissance dans ton profil pour utiliser cette fonction.")}
        </p>
      )}

      {!loading && status?.available && status.adult === false && (
        <p className="mt-6 rounded-2xl border border-border bg-card p-4 text-sm text-foreground">
          {tr("Cette fonction est réservée aux personnes de 18 ans et plus.")}
        </p>
      )}

      {/* 1. Accord */}
      {!loading && status?.available && status.adult === true && !status.consent && !running && (
        <section className="mt-5 rounded-3xl border border-border bg-card p-4">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <h2 className="font-display text-base">{tr("Ton accord")}</h2>
          </div>
          <ul className="space-y-2 text-sm text-foreground">
            <li>{tr("On cherche sur le web des informations publiques sur toi : lieu d'origine, lieu de résidence, autre forme de ton nom.")}</li>
            <li>{tr("Tu vois chaque résultat avec sa source et tu réponds « C'est moi » ou « Ce n'est pas moi ». Rien n'est utilisé sans ta réponse.")}</li>
            <li>{tr("Jamais d'informations sur d'autres personnes, ni de religion, santé, opinions ou ethnie.")}</li>
            <li>{tr("Les informations confirmées servent seulement à te proposer des proches qui ont des points communs avec toi. Elles ne sont jamais montrées aux autres.")}</li>
            <li>{tr("Tu peux retirer ton accord à tout moment : tout est alors supprimé.")}</li>
          </ul>
          <button
            onClick={() => void accept()}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
          >
            <Sparkles className="h-4 w-4" /> {tr("J'accepte, lancer la recherche")}
          </button>
          <button onClick={() => navigate(-1)} className="mt-2 min-h-11 w-full rounded-xl border border-border text-sm font-medium">
            {tr("Plus tard")}
          </button>
        </section>
      )}

      {/* 2. Recherche en cours */}
      {running && (
        <section className="mt-5 flex flex-col items-center gap-3 rounded-3xl border border-border bg-card p-6 text-center">
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
          <p className="text-sm font-medium text-foreground">{tr("Recherche en cours…")}</p>
          <p className="text-xs text-muted-foreground">{tr("Cela peut prendre jusqu'à une minute. Reste sur cette page.")}</p>
        </section>
      )}

      {/* 3. Résultats à valider */}
      {!running && status?.consent && (
        <>
          {pending.length > 0 && (
            <section className="mt-5">
              <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {tr("À valider")} ({pending.length})
              </h2>
              <ul className="space-y-3">
                {pending.map((i) => (
                  <li key={i.id} className="rounded-2xl border border-primary/30 bg-card p-3">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      {tr(CATEGORY_LABEL[i.category])}
                    </p>
                    <p className="mt-0.5 text-base font-semibold text-foreground">{i.value}</p>
                    <a
                      href={i.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" /> {i.sourceTitle || hostOf(i.sourceUrl)} · {hostOf(i.sourceUrl)}
                    </a>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{tr(CONFIDENCE_LABEL[i.confidence])}</p>
                    <div className="mt-2 flex gap-2">
                      <button
                        disabled={busyId === i.id}
                        onClick={() => void decide(i.id, "confirm")}
                        className="flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" /> {tr("C'est moi")}
                      </button>
                      <button
                        disabled={busyId === i.id}
                        onClick={() => void decide(i.id, "reject")}
                        className="flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium disabled:opacity-60"
                      >
                        <X className="h-3.5 w-3.5" /> {tr("Ce n'est pas moi")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {pending.length === 0 && confirmed.length === 0 && status.lastRunAt && (
            <p className="mt-5 rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
              {tr("Aucune information publique fiable trouvée à ton sujet. C'est normal : cela n'empêche pas les suggestions basées sur ton profil.")}
            </p>
          )}

          {/* 4. Informations confirmées */}
          {confirmed.length > 0 && (
            <section className="mt-5">
              <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {tr("Utilisées pour tes suggestions")} ({confirmed.length})
              </h2>
              <ul className="space-y-2">
                {confirmed.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] text-muted-foreground">{tr(CATEGORY_LABEL[i.category])}</p>
                      <p className="truncate text-sm font-medium text-foreground">{i.value}</p>
                    </div>
                    <button
                      disabled={busyId === i.id}
                      onClick={() => void decide(i.id, "reject")}
                      className="min-h-11 rounded-lg border border-border px-3 text-xs font-medium disabled:opacity-60"
                    >
                      {tr("Retirer")}
                    </button>
                  </li>
                ))}
              </ul>
              <button
                onClick={() => navigate("/discover")}
                className="mt-3 min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
              >
                {tr("Voir mes suggestions de proches")}
              </button>
            </section>
          )}

          <div className="mt-6 space-y-2">
            {status.runsLeft > 0 && status.adult === true && (
              <button onClick={() => void rerun()} className="min-h-11 w-full rounded-xl border border-border text-sm font-medium">
                {tr("Relancer la recherche")} ({status.runsLeft} {tr("restante(s) ce mois-ci")})
              </button>
            )}
            <button
              onClick={() => void removeAll()}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium text-destructive"
            >
              <Trash2 className="h-4 w-4" /> {tr("Retirer mon accord et tout supprimer")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
