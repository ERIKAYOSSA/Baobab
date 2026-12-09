import { useState } from "react";
import {
  X,
  Tag,
  Award,
  Calendar,
  Flower2,
  Heart,
  Home,
  Landmark,
  Sparkles,
  BadgeCheck,
  Crown,
  Plus,
  Sprout,
  Scroll,
  Trash2,
  UserMinus,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { MARITAL_LABELS, TITLE_LABELS, type Person } from "./types";

import { tr } from "../../lib/i18n/I18nProvider";
import { multipleBirthSummary } from "../../lib/multipleBirth";
type Props = {
  person: Person;
  onClose: () => void;
  onEnrich?: () => void;
  onLegacy?: () => void;
  onAdd?: () => void;
  /** Retirer cette personne de ma famille (supprime les liens directs). */
  onRemoveLink?: () => void;
  /** Supprimer ce proche (profil que j'ai ajouté, sans compte). */
  onDeleteRelative?: () => void;
  /** Frères/sœurs avec qui cette personne peut être marquée jumeau / triplé. */
  twinCandidates?: { id: string; name: string }[];
  /** Noms des jumeaux / triplés déjà enregistrés. */
  twinNames?: string[];
  onMarkTwin?: (twinId: string) => void;
  onUnmarkTwin?: () => void;
};

function formatDate(full?: string, year?: string): string | undefined {
  if (full) {
    const d = new Date(full);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    }
  }
  return year;
}

export function PersonPanel({
  person,
  onClose,
  onEnrich,
  onLegacy,
  onAdd,
  onRemoveLink,
  onDeleteRelative,
  twinCandidates,
  twinNames,
  onMarkTwin,
  onUnmarkTwin,
}: Props) {
  const [pickingTwin, setPickingTwin] = useState(false);
  const initials = person.name
    .replace(/[()]/g, "")
    .split(" ")
    .filter(Boolean)
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const born = formatDate(person.birthDate, person.birth);
  const died = formatDate(person.deathDate, person.death);
  const isDeceased = person.status === "deceased" || Boolean(person.death);
  const ring =
    person.status === "alive"
      ? "ring-vital-alive"
      : person.status === "deceased"
        ? "ring-vital-deceased"
        : "ring-vital-unknown";

  const rows: { icon: LucideIcon; label: string; value?: string }[] = [
    { icon: Tag, label: tr("Surnom"), value: person.nickname },
    { icon: Award, label: tr("Titres honorifiques"), value: person.honorifics?.join(" · ") },
    {
      icon: Crown,
      label: tr("Statut social"),
      value: [person.headOfFamily ? "Chef de famille" : null, person.title ? TITLE_LABELS[person.title] : null]
        .filter(Boolean)
        .join(" · "),
    },
    { icon: Calendar, label: tr("Naissance"), value: born },
    { icon: Users, label: tr("Naissance multiple"), value: multipleBirthSummary(person) },
    { icon: Users, label: tr("Né(e) avec"), value: twinNames?.join(", ") },
    { icon: Tag, label: tr("Signe distinctif"), value: person.birthNote },
    { icon: Flower2, label: tr("Décès"), value: died },
    {
      icon: Heart,
      label: tr("Statut marital"),
      value: person.maritalStatus ? MARITAL_LABELS[person.maritalStatus] : undefined,
    },
    { icon: Home, label: tr("Lieu d'habitation"), value: person.residence },
    { icon: Landmark, label: tr("Sépulture"), value: person.burialPlace },
    { icon: Sparkles, label: tr("Ethnie"), value: person.ethnicity },
  ].filter((r) => Boolean(r.value));

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md px-3 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] lg:inset-y-0 lg:left-auto lg:right-0 lg:mx-0 lg:w-96 lg:max-w-none lg:px-0 lg:pb-0">
      <div className="pointer-events-auto max-h-[58dvh] overflow-y-auto rounded-2xl border border-border bg-card/97 shadow-xl backdrop-blur lg:h-full lg:max-h-none lg:rounded-none lg:border-y-0 lg:border-r-0">
        <div className="flex items-start gap-3 px-4 pt-3">
        <div
          className={`flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl font-display text-xl font-semibold ring-4 ${ring} ${
            isDeceased ? "bg-muted text-muted-foreground grayscale" : person.photoUrl ? "bg-card" : "bg-primary text-primary-foreground"
          }`}
        >
          {person.photoUrl ? (
            <img src={person.photoUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            initials
          )}
        </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-display text-lg leading-tight text-foreground">{person.name}</p>
                <p className="text-xs text-muted-foreground">
                  {person.birth ?? "?"}
                  {person.death ? ` – ${person.death}` : isDeceased ? " – ?" : ""}
                </p>
              </div>
              <button
                onClick={onClose}
                aria-label={tr("Fermer la fiche")}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {person.verified ? (
                <Pill tone="primary" icon={BadgeCheck}>{tr("Vérifié")}
                </Pill>
              ) : (
                <Pill tone="muted">{tr("Non vérifié")}</Pill>
              )}
              {person.headOfFamily && (
                <Pill tone="gold" icon={Crown}>{tr("Chef de famille")}
                </Pill>
              )}
              {person.title && <Pill tone="accent">{TITLE_LABELS[person.title]}</Pill>}
            </div>
          </div>
        </div>

        {person.provisional && (
          <p className="mt-3 rounded-xl border border-dashed border-accent bg-accent/10 px-3 py-2 text-xs text-foreground">
            {person.awaitingYou
              ? person.awaitingFrom?.length
                ? tr("Lien provisoire : en attente de ton approbation et de celle de {names}.", {
                    names: person.awaitingFrom.join(", "),
                  })
                : tr("Lien provisoire : en attente de ton approbation (voir tes notifications).")
              : person.awaitingFrom?.length
                ? tr("Lien provisoire : en attente de l'approbation de {names}.", { names: person.awaitingFrom.join(", ") })
                : tr("Lien provisoire : en attente d'approbation.")}
          </p>
        )}

        {person.contested && (
          <p className="mt-3 rounded-xl border border-dashed border-destructive/60 bg-destructive/5 px-3 py-2 text-xs text-foreground">
            {tr("Lien contesté : les membres de la famille ne sont pas d'accord sur ce lien. Il n'est pas encore officiel.")}
            {person.contestedLabel?.includes("selon") ? ` ${person.contestedLabel}.` : ""}
          </p>
        )}

        <dl className="mt-3 divide-y divide-border border-t border-border">
          {rows.length === 0 && (
            <p className="px-4 py-3 text-xs text-muted-foreground">{tr("Aucune information détaillée pour l'instant. Enrichis cette fiche pour renforcer les liens familiaux.")}
            </p>
          )}
          {rows.map((row) => (
            <div key={row.label} className="flex items-start gap-3 px-4 py-2.5">
              <row.icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <dt className="w-32 shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground">
                {row.label}
              </dt>
              <dd className="min-w-0 flex-1 text-sm text-foreground">{row.value}</dd>
            </div>
          ))}
        </dl>

        {((onMarkTwin && (twinCandidates?.length ?? 0) > 0) || (onUnmarkTwin && person.multipleBirth)) && (
          <div className="flex flex-col border-t border-border px-4 py-1">
            {onUnmarkTwin && person.multipleBirth && (
              <button
                onClick={onUnmarkTwin}
                className="flex items-center gap-2 py-2.5 text-left text-xs font-medium text-destructive"
              >
                <Users className="h-3.5 w-3.5" />
                {tr("Retirer de la naissance multiple")}
              </button>
            )}
            {onMarkTwin && (twinCandidates?.length ?? 0) > 0 && (
              <>
                <button
                  onClick={() => setPickingTwin((v) => !v)}
                  className="flex items-center gap-2 py-2.5 text-left text-xs font-medium text-primary"
                >
                  <Users className="h-3.5 w-3.5" />
                  {tr("Marquer comme jumeau·elle (ou triplé·e) de…")}
                </button>
                {pickingTwin && (
                  <ul className="mb-2 divide-y divide-border rounded-xl border border-border">
                    {twinCandidates?.map((c) => (
                      <li key={c.id}>
                        <button
                          onClick={() => {
                            setPickingTwin(false);
                            onMarkTwin(c.id);
                          }}
                          className="w-full px-3 py-2.5 text-left text-sm text-foreground active:bg-muted"
                        >
                          {c.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}

        {(onRemoveLink || onDeleteRelative) && (
          <div className="flex flex-col border-t border-border px-4 py-1">
            {onRemoveLink && (
              <button
                onClick={onRemoveLink}
                className="flex items-center gap-2 py-2.5 text-left text-xs font-medium text-destructive"
              >
                <UserMinus className="h-3.5 w-3.5" />
                {tr("Retirer de ma famille")}
              </button>
            )}
            {onDeleteRelative && (
              <button
                onClick={onDeleteRelative}
                className="flex items-center gap-2 py-2.5 text-left text-xs font-medium text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {tr("Supprimer ce proche")}
              </button>
            )}
          </div>
        )}

        <div className="sticky bottom-0 flex items-center gap-2 border-t border-border bg-card px-4 py-3">
          <ActionBtn icon={Sprout} label={tr("Enrichir mon arbre")} onClick={onEnrich} />
          <ActionBtn icon={Scroll} label={tr("Mon héritage")} onClick={onLegacy} />
          <button
            onClick={onAdd}
            aria-label={tr("Ajouter un proche")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function Pill({
  children,
  tone,
  icon: Icon,
}: {
  children: React.ReactNode;
  tone: "primary" | "muted" | "gold" | "accent";
  icon?: LucideIcon;
}) {
  const cls =
    tone === "primary"
      ? "bg-primary/10 text-primary"
      : tone === "gold"
        ? "bg-gold/20 text-gold-foreground"
        : tone === "accent"
          ? "bg-accent/20 text-accent-foreground"
          : "bg-muted text-muted-foreground";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${cls}`}>
      {Icon && <Icon className="h-2.5 w-2.5" />}
      {children}
    </span>
  );
}

function ActionBtn({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-medium text-foreground"
    >
      <Icon className="h-3.5 w-3.5 text-primary" />
      {label}
    </button>
  );
}
