import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ExternalLink, Globe, Heart, Loader2, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../lib/auth/AuthProvider";
import {
  ApiError,
  createOriginSearch,
  deleteOriginSearch,
  findOriginWebLeads,
  getOriginSearches,
  respondToOriginMatch,
  type OriginMatch,
  type OriginNotice,
  type OriginOverview,
  type OriginRelation,
  type OriginSignal,
  type OriginWebLead,
} from "../lib/api";
import { tr } from "../lib/i18n/I18nProvider";
import { PlaceCascade, SelectWithOther } from "../components/form/ProfileSelects";
import { COUNTRY_LIST } from "../lib/geoData";

const SIGNAL_LABEL: Record<OriginSignal, string> = {
  birth_date: "Date de naissance de l'enfant",
  birth_month: "Mois et année de naissance",
  birth_year: "Année de naissance",
  birth_country: "Pays de naissance",
  birth_city: "Ville de naissance",
  parent_first_name: "Prénom du parent",
  parent_last_name: "Nom du parent",
  parent_birth: "Âge du parent",
  parent_origin: "Origine du parent",
  rel_first_name: "Prénom",
  rel_last_name: "Nom de famille",
  rel_birth: "Année de naissance",
  rel_city: "Ville de naissance",
  rel_country: "Pays de naissance",
  rel_shared: "Proche(s) en commun",
};

/** « Je cherche… » : un parent, un enfant ou un autre membre de la famille. */
const SEEK_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "parent", label: "Un de mes parents" },
  { value: "child", label: "Mon enfant" },
  { value: "sibling", label: "Un frère ou une sœur" },
  { value: "grandparent", label: "Un grand-parent" },
  { value: "grandchild", label: "Un petit-enfant" },
  { value: "uncle_aunt", label: "Un oncle ou une tante" },
  { value: "nephew_niece", label: "Un neveu ou une nièce" },
  { value: "cousin", label: "Un cousin ou une cousine" },
  { value: "other", label: "Un autre membre de ma famille" },
];

const LOOKING_LABEL: Record<string, string> = {
  parent: "un de tes parents",
  child: "ton enfant",
  sibling: "un frère ou une sœur",
  grandparent: "un grand-parent",
  grandchild: "un petit-enfant",
  uncle_aunt: "un oncle ou une tante",
  nephew_niece: "un neveu ou une nièce",
  cousin: "un cousin ou une cousine",
  other: "un autre membre de ta famille",
};

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
const INPUT = "h-10 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary";
const LABEL = "mb-1 block text-[11px] uppercase tracking-wider text-muted-foreground";

const splitNames = (v: string) =>
  v
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 8);

/** « 2000 », « 2000-12 » ou « 2000-12-06 » selon ce qui est connu. */
function composeDate(year: string, month: string, day: string): string {
  const y = year.trim();
  if (!/^\d{4}$/.test(y)) return "";
  if (!month) return y;
  const m = month.padStart(2, "0");
  return day ? `${y}-${m}-${day.padStart(2, "0")}` : `${y}-${m}`;
}

type FormState = {
  seek: string;
  year: string;
  month: string;
  day: string;
  place: { country: string; region: string; city: string; quarter: string };
  targetRole: "mother" | "father" | "either";
  myRole: "mother" | "father";
  childSex: "" | "male" | "female";
  firstNames: string;
  lastNames: string;
  parentYear: string;
  parentMonth: string;
  originCountry: string;
  contextNames: string;
  note: string;
};

const EMPTY: FormState = {
  seek: "parent",
  year: "",
  month: "",
  day: "",
  place: { country: "", region: "", city: "", quarter: "" },
  targetRole: "either",
  myRole: "mother",
  childSex: "",
  firstNames: "",
  lastNames: "",
  parentYear: "",
  parentMonth: "",
  originCountry: "",
  contextNames: "",
  note: "",
};

function MatchCard({ match, busy, onAnswer, onOpenChat }: { match: OriginMatch; busy: boolean; onAnswer: (accept: boolean) => void; onOpenChat: () => void }) {
  return (
    <li className="rounded-2xl border border-primary/30 bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Heart className="h-4 w-4 text-primary" /> {tr("Correspondance probable")}
        </p>
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
          {match.level === "strong" ? tr("Très probable") : tr("Probable")}
        </span>
      </div>

      <p className="mt-1 text-xs text-muted-foreground">
        {tr("Tu cherches")} {tr(LOOKING_LABEL[match.looking] ?? "un membre de ta famille")}
      </p>

      <p className="mt-2 text-[11px] uppercase tracking-wider text-muted-foreground">{tr("Éléments en commun")}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {match.signals.map((s) => (
          <span key={s} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-foreground">
            {tr(SIGNAL_LABEL[s] ?? s)}
          </span>
        ))}
      </div>

      {match.status === "waiting_you" && (
        <>
          <p className="mt-3 text-xs text-muted-foreground">
            {tr("Une autre personne a une recherche qui correspond à la tienne. Son identité n'est pas révélée. Si vous acceptez tous les deux, vous pourrez échanger par message.")}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              disabled={busy}
              onClick={() => onAnswer(true)}
              className="min-h-11 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-60"
            >
              {tr("Oui, je souhaite être mis(e) en relation")}
            </button>
            <button
              disabled={busy}
              onClick={() => onAnswer(false)}
              className="min-h-11 rounded-lg border border-border bg-background px-3 text-xs font-medium disabled:opacity-60"
            >
              {tr("Non, pas de suite")}
            </button>
          </div>
        </>
      )}

      {match.status === "waiting_other" && (
        <p className="mt-3 text-xs text-muted-foreground">
          {tr("Tu as accepté. Tu seras prévenu(e) si l'autre personne accepte aussi.")}
        </p>
      )}

      {match.status === "connected" && (
        <>
          <p className="mt-3 text-xs text-foreground">
            {tr("Vous avez tous les deux accepté.")} {match.otherFirstName ? `${match.otherFirstName} ` : ""}
            {tr("est prêt(e) à échanger avec toi.")}
          </p>
          {match.conversationId && (
            <button onClick={onOpenChat} className="mt-2 min-h-11 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground">
              {tr("Écrire un message")}
            </button>
          )}
        </>
      )}

      {match.status === "closed" && (
        <p className="mt-3 text-xs text-muted-foreground">{tr("Cette correspondance n'a pas eu de suite.")}</p>
      )}
    </li>
  );
}

export function OriginSearchPage() {
  const navigate = useNavigate();
  const { useMocks, isAuthenticated } = useAuth();
  const [data, setData] = useState<OriginOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [leadsFor, setLeadsFor] = useState<string | null>(null);
  const [leadsConfirm, setLeadsConfirm] = useState(false);
  const [leadsBusy, setLeadsBusy] = useState(false);
  const [leads, setLeads] = useState<Record<string, OriginWebLead[]>>({});

  useEffect(() => {
    if (useMocks || !isAuthenticated) {
      setLoading(false);
      return;
    }
    getOriginSearches()
      .then((r) => setData(r.data))
      .catch((e) => toast.error(e instanceof ApiError ? e.message : tr("Chargement impossible")))
      .finally(() => setLoading(false));
  }, [useMocks, isAuthenticated]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : tr("Action impossible"), { duration: 6000 });

  const submit = async () => {
    const isParent = form.seek === "parent";
    const isChild = form.seek === "child";
    const isRelative = !isParent && !isChild;
    const targetBirth = composeDate(form.parentYear, form.parentMonth, "");

    let input: Parameters<typeof createOriginSearch>[0];
    if (isRelative) {
      input = {
        kind: "seeking_relative",
        relation: form.seek as OriginRelation,
        firstNames: splitNames(form.firstNames),
        lastNames: splitNames(form.lastNames),
        parentBirth: targetBirth || undefined,
        targetCountry: form.place.country,
        targetCity: form.place.city,
        originCountry: form.originCountry || undefined,
        contextNames: splitNames(form.contextNames),
        note: form.note.trim() || undefined,
      };
    } else {
      const birthDate = composeDate(form.year, form.month, form.day);
      if (!birthDate) return toast.error(tr("Indique au moins l'année de naissance de l'enfant (4 chiffres)."));
      if (!form.place.country && !form.place.city) return toast.error(tr("Indique au moins le pays ou la ville de naissance."));
      input = {
        kind: isParent ? "seeking_parent" : "seeking_child",
        birthDate,
        birthCountry: form.place.country,
        birthRegion: form.place.region,
        birthCity: form.place.city,
        targetRole: isParent ? form.targetRole : undefined,
        myRole: isChild ? form.myRole : undefined,
        childSex: isChild && form.childSex ? form.childSex : undefined,
        firstNames: isParent ? splitNames(form.firstNames) : [],
        lastNames: splitNames(form.lastNames),
        parentBirth: isParent && targetBirth ? targetBirth : undefined,
        originCountry: isParent && form.originCountry ? form.originCountry : undefined,
        note: form.note.trim() || undefined,
      };
    }

    setSaving(true);
    try {
      const res = await createOriginSearch(input);
      setData({ notices: res.data.notices, matches: res.data.matches });
      setShowForm(false);
      setForm(EMPTY);
      toast.success(
        res.data.matchesFound > 0
          ? tr("Recherche enregistrée. Une correspondance probable a été trouvée : elle apparaît ci-dessous.")
          : tr("Recherche enregistrée. Tu seras prévenu(e) si une correspondance probable apparaît."),
        { duration: 6000 },
      );
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };

  const runLeads = async (notice: OriginNotice) => {
    setLeadsBusy(true);
    try {
      const res = await findOriginWebLeads(notice.id);
      setLeads((prev) => ({ ...prev, [notice.id]: res.data.leads }));
    } catch (e) {
      fail(e);
    } finally {
      setLeadsBusy(false);
    }
  };

  const answer = async (id: string, accept: boolean) => {
    setBusyId(id);
    try {
      const res = await respondToOriginMatch(id, accept);
      setData(res.data);
      if (accept) toast.success(tr("Réponse enregistrée."));
    } catch (e) {
      fail(e);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm(tr("Supprimer cette recherche ? Les correspondances en attente seront fermées."))) return;
    try {
      setData((await deleteOriginSearch(id)).data);
    } catch (e) {
      fail(e);
    }
  };

  const seekingParent = form.seek === "parent";
  const seekingChild = form.seek === "child";
  const seekingRelative = !seekingParent && !seekingChild;

  return (
    <div className="px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top,0px))]">
      <button onClick={() => navigate(-1)} aria-label={tr("Retour")} className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-muted">
        <ArrowLeft className="h-5 w-5" />
      </button>

      <h1 className="font-display text-2xl text-foreground">{tr("Retrouver un parent ou un enfant")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {tr("Décris ce que tu sais, même approximativement. Baobab compare ta recherche avec celles des autres membres.")}
      </p>

      <section className="mt-4 rounded-2xl border border-border bg-card p-3">
        <p className="mb-1 flex items-center gap-2 text-sm font-semibold text-foreground">
          <ShieldCheck className="h-4 w-4 text-primary" /> {tr("Ta protection")}
        </p>
        <ul className="space-y-1 text-xs text-muted-foreground">
          <li>{tr("Personne ne voit l'identité de l'autre tant que vous n'avez pas accepté tous les deux.")}</li>
          <li>{tr("Tu vois seulement quels éléments concordent, jamais un nom, une photo ou un contact.")}</li>
          <li>{tr("Un refus reste silencieux : l'autre personne ne sait pas qui a refusé.")}</li>
          <li>{tr("Réservé aux personnes de 18 ans et plus. En France, le CNAOP peut aussi t'aider si tu es né(e) sous X.")}</li>
        </ul>
      </section>

      {loading && <Loader2 className="mx-auto mt-8 h-6 w-6 animate-spin text-muted-foreground" />}

      {!loading && (useMocks || !isAuthenticated) && (
        <p className="mt-5 rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
          {tr("Connecte-toi avec ton compte pour utiliser cette fonction.")}
        </p>
      )}

      {data && data.matches.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tr("Correspondances")}</h2>
          <ul className="space-y-3">
            {data.matches.map((m) => (
              <MatchCard
                key={m.id}
                match={m}
                busy={busyId === m.id}
                onAnswer={(accept) => void answer(m.id, accept)}
                onOpenChat={() => navigate(`/chat/${m.conversationId}`)}
              />
            ))}
          </ul>
        </section>
      )}

      {data && (
        <section className="mt-5">
          <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {tr("Mes recherches")} ({data.notices.length})
          </h2>
          {data.notices.length === 0 && !showForm && (
            <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">{tr("Aucune recherche pour le moment.")}</p>
          )}
          <ul className="space-y-2">
            {data.notices.map((n) => (
              <li key={n.id} className="rounded-2xl border border-border bg-card p-3">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{tr(n.summary)}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {n.birthDate ? `${tr("Naissance")} : ${n.birthDate}` : ""}
                      {n.birthPlace ? `${n.birthDate ? " · " : ""}${n.birthPlace}` : ""}
                    </p>
                  </div>
                  <button onClick={() => void remove(n.id)} aria-label={tr("Supprimer")} className="flex h-10 w-10 items-center justify-center rounded-full text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {n.webLeadsAllowed && (
                  <div className="mt-2 border-t border-border pt-2">
                    <button
                      onClick={() => {
                        setLeadsFor(leadsFor === n.id ? null : n.id);
                        setLeadsConfirm(false);
                      }}
                      className="flex min-h-11 items-center gap-2 text-xs font-medium text-primary"
                    >
                      <Globe className="h-4 w-4" /> {tr("Chercher des pistes sur le web")}
                    </button>

                    {leadsFor === n.id && (
                      <div className="mt-1 space-y-2">
                        <p className="text-[11px] text-muted-foreground">
                          {tr("La recherche porte uniquement sur des sources généalogiques publiques (arbres, archives, registres de décès, avis d'obsèques). Pas de réseaux sociaux, d'annuaires, d'adresses ni de téléphones. Ce sont des pistes à vérifier : les homonymes sont fréquents.")}
                        </p>
                        <label className="flex items-start gap-2 text-xs text-foreground">
                          <input type="checkbox" checked={leadsConfirm} onChange={(e) => setLeadsConfirm(e.target.checked)} className="mt-0.5" />
                          <span>{tr("Je cherche des membres de ma famille et j'utiliserai ces pistes avec respect.")}</span>
                        </label>
                        <button
                          disabled={!leadsConfirm || leadsBusy}
                          onClick={() => void runLeads(n)}
                          className="flex min-h-11 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50"
                        >
                          {leadsBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                          {leadsBusy ? tr("Recherche en cours (jusqu'à 1 minute)…") : tr("Lancer la recherche")}
                        </button>

                        {leads[n.id] && leads[n.id].length === 0 && (
                          <p className="text-xs text-muted-foreground">{tr("Aucune piste trouvée dans les sources généalogiques publiques.")}</p>
                        )}
                        {leads[n.id]?.map((l) => (
                          <a
                            key={l.url}
                            href={l.url}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="block rounded-xl border border-border bg-background p-2.5"
                          >
                            <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-primary" /> <span className="truncate">{l.title}</span>
                            </p>
                            <p className="text-[11px] text-muted-foreground">{l.host}</p>
                            {l.note && <p className="mt-0.5 text-xs text-muted-foreground">{l.note}</p>}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>

          {!showForm && (
            <button
              onClick={() => setShowForm(true)}
              className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              <Plus className="h-4 w-4" /> {tr("Nouvelle recherche")}
            </button>
          )}
        </section>
      )}

      {data && showForm && (
        <section className="mt-4 space-y-4 rounded-3xl border border-border bg-card p-4">
          <div>
            <label className={LABEL}>{tr("Je cherche")}</label>
            <select value={form.seek} onChange={(e) => setField("seek", e.target.value)} className={INPUT}>
              {SEEK_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {tr(o.label)}
                </option>
              ))}
            </select>
          </div>

          {!seekingRelative && (
          <>
          <div>
            <p className={LABEL}>{seekingParent ? tr("Ta naissance") : tr("Naissance de l'enfant")}</p>
            <div className="grid grid-cols-3 gap-2">
              <input
                inputMode="numeric"
                maxLength={4}
                placeholder={tr("Année")}
                value={form.year}
                onChange={(e) => setField("year", e.target.value.replace(/\D/g, ""))}
                className={INPUT}
              />
              <select value={form.month} onChange={(e) => setField("month", e.target.value)} className={INPUT}>
                <option value="">{tr("Mois ?")}</option>
                {MONTHS.map((m, i) => (
                  <option key={m} value={String(i + 1)}>
                    {tr(m)}
                  </option>
                ))}
              </select>
              <select value={form.day} onChange={(e) => setField("day", e.target.value)} disabled={!form.month} className={INPUT}>
                <option value="">{tr("Jour ?")}</option>
                {Array.from({ length: 31 }, (_, i) => (
                  <option key={i + 1} value={String(i + 1)}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">{tr("Plus la date est précise, plus la correspondance est fiable.")}</p>
          </div>

          <PlaceCascade
            hideQuarter
            countryLabel={tr("Pays de naissance")}
            value={form.place}
            onChange={(p) => setField("place", p)}
          />
          </>
          )}

          {seekingRelative && (
            <>
              <div>
                <label className={LABEL}>{tr("Prénom(s) possible(s) de cette personne")}</label>
                <input value={form.firstNames} onChange={(e) => setField("firstNames", e.target.value)} placeholder={tr("Séparés par des virgules")} className={INPUT} />
              </div>
              <div>
                <label className={LABEL}>{tr("Nom(s) possible(s) de cette personne")}</label>
                <input value={form.lastNames} onChange={(e) => setField("lastNames", e.target.value)} placeholder={tr("Avec les orthographes possibles")} className={INPUT} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={LABEL}>{tr("Naissance : année")}</label>
                  <input
                    inputMode="numeric"
                    maxLength={4}
                    value={form.parentYear}
                    onChange={(e) => setField("parentYear", e.target.value.replace(/\D/g, ""))}
                    placeholder={tr("Environ")}
                    className={INPUT}
                  />
                </div>
                <div>
                  <label className={LABEL}>{tr("Mois")}</label>
                  <select value={form.parentMonth} onChange={(e) => setField("parentMonth", e.target.value)} className={INPUT}>
                    <option value="">{tr("Inconnu")}</option>
                    {MONTHS.map((m, i) => (
                      <option key={m} value={String(i + 1)}>
                        {tr(m)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <PlaceCascade
                hideQuarter
                countryLabel={tr("Pays de naissance de cette personne")}
                value={form.place}
                onChange={(p) => setField("place", p)}
              />
              <SelectWithOther
                label={tr("Origine (pays)")}
                value={form.originCountry}
                options={COUNTRY_LIST}
                placeholder={tr("Je ne sais pas")}
                otherPlaceholder={tr("Nom du pays")}
                onChange={(v) => setField("originCountry", v)}
              />
              <div>
                <label className={LABEL}>{tr("Proches en commun (parents, grands-parents…)")}</label>
                <input value={form.contextNames} onChange={(e) => setField("contextNames", e.target.value)} placeholder={tr("Prénoms et noms, séparés par des virgules")} className={INPUT} />
              </div>
              <p className="text-[11px] text-muted-foreground">
                {tr("Une correspondance n'existe que si l'autre personne a aussi une recherche qui te décrit. Le nom seul ne suffit jamais : il faut aussi une année, une ville ou un proche en commun.")}
              </p>
            </>
          )}

          {seekingRelative ? null : seekingParent ? (
            <>
              <div>
                <label className={LABEL}>{tr("Tu cherches")}</label>
                <select value={form.targetRole} onChange={(e) => setField("targetRole", e.target.value as FormState["targetRole"])} className={INPUT}>
                  <option value="either">{tr("L'un ou l'autre de mes parents")}</option>
                  <option value="mother">{tr("Ma mère")}</option>
                  <option value="father">{tr("Mon père")}</option>
                </select>
              </div>
              <div>
                <label className={LABEL}>{tr("Prénom(s) possible(s) du parent")}</label>
                <input value={form.firstNames} onChange={(e) => setField("firstNames", e.target.value)} placeholder={tr("Séparés par des virgules")} className={INPUT} />
              </div>
              <div>
                <label className={LABEL}>{tr("Nom(s) possible(s) du parent")}</label>
                <input value={form.lastNames} onChange={(e) => setField("lastNames", e.target.value)} placeholder={tr("Avec les orthographes possibles")} className={INPUT} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={LABEL}>{tr("Naissance du parent : année")}</label>
                  <input
                    inputMode="numeric"
                    maxLength={4}
                    value={form.parentYear}
                    onChange={(e) => setField("parentYear", e.target.value.replace(/\D/g, ""))}
                    placeholder={tr("Environ")}
                    className={INPUT}
                  />
                </div>
                <div>
                  <label className={LABEL}>{tr("Mois")}</label>
                  <select value={form.parentMonth} onChange={(e) => setField("parentMonth", e.target.value)} className={INPUT}>
                    <option value="">{tr("Inconnu")}</option>
                    {MONTHS.map((m, i) => (
                      <option key={m} value={String(i + 1)}>
                        {tr(m)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <SelectWithOther
                label={tr("Origine du parent (pays)")}
                value={form.originCountry}
                options={COUNTRY_LIST}
                placeholder={tr("Je ne sais pas")}
                otherPlaceholder={tr("Nom du pays")}
                onChange={(v) => setField("originCountry", v)}
              />
            </>
          ) : (
            <>
              <div>
                <label className={LABEL}>{tr("Tu es")}</label>
                <select value={form.myRole} onChange={(e) => setField("myRole", e.target.value as FormState["myRole"])} className={INPUT}>
                  <option value="mother">{tr("La mère")}</option>
                  <option value="father">{tr("Le père")}</option>
                </select>
              </div>
              <div>
                <label className={LABEL}>{tr("Sexe de l'enfant (si connu)")}</label>
                <select value={form.childSex} onChange={(e) => setField("childSex", e.target.value as FormState["childSex"])} className={INPUT}>
                  <option value="">{tr("Je ne sais pas")}</option>
                  <option value="female">{tr("Fille")}</option>
                  <option value="male">{tr("Garçon")}</option>
                </select>
              </div>
              <div>
                <label className={LABEL}>{tr("Autres noms que tu as portés (facultatif)")}</label>
                <input value={form.lastNames} onChange={(e) => setField("lastNames", e.target.value)} placeholder={tr("Nom de jeune fille…")} className={INPUT} />
              </div>
              <p className="text-[11px] text-muted-foreground">
                {tr("Ton prénom, ton nom et ta date de naissance sont pris dans ton profil. Ils ne sont jamais montrés avant l'accord des deux personnes.")}
              </p>
            </>
          )}

          <div>
            <label className={LABEL}>{tr("Note personnelle (privée)")}</label>
            <textarea value={form.note} onChange={(e) => setField("note", e.target.value)} rows={2} maxLength={500} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
          </div>

          <div className="flex gap-2">
            <button
              disabled={saving}
              onClick={() => void submit()}
              className="min-h-11 flex-1 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
            >
              {saving ? tr("Enregistrement…") : tr("Enregistrer la recherche")}
            </button>
            <button onClick={() => setShowForm(false)} className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium">
              {tr("Annuler")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
