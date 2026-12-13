import { useState } from "react";
import { X } from "lucide-react";
import { tr } from "../../lib/i18n/I18nProvider";
import { citiesFor, normKey, quartersFor, regionsForCountry, COUNTRY_LIST } from "../../lib/geoData";

const OTHER = "__other__";
const INPUT_CLASS =
  "h-10 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary disabled:opacity-50";

function FieldShell({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 flex items-baseline justify-between gap-2 text-[11px] uppercase tracking-wider text-muted-foreground">
        <span>{label}</span>
        {hint && <span className="normal-case tracking-normal text-[10px] opacity-80">{hint}</span>}
      </label>
      {children}
    </div>
  );
}

/**
 * Liste déroulante avec « Autre (je précise) ». Sans option connue, c'est un simple champ texte.
 * À remonter avec une `key` qui change quand le niveau du dessus change, pour repartir de zéro.
 */
export function SelectWithOther({
  label,
  value,
  options,
  onChange,
  hint,
  placeholder,
  disabled,
  otherPlaceholder,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  hint?: string;
  placeholder?: string;
  disabled?: boolean;
  otherPlaceholder?: string;
}) {
  const [forceOther, setForceOther] = useState(false);
  const match = options.find((o) => normKey(o) === normKey(value));

  if (options.length === 0) {
    return (
      <FieldShell label={label} hint={hint}>
        <input
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={INPUT_CLASS}
        />
      </FieldShell>
    );
  }

  const selectValue = forceOther ? OTHER : value === "" ? "" : (match ?? OTHER);
  const showOther = selectValue === OTHER;

  return (
    <FieldShell label={label} hint={hint}>
      <select
        value={selectValue}
        disabled={disabled}
        onChange={(e) => {
          const v = e.target.value;
          if (v === OTHER) {
            setForceOther(true);
            if (match) onChange("");
          } else {
            setForceOther(false);
            onChange(v);
          }
        }}
        className={INPUT_CLASS}
      >
        <option value="">{placeholder ?? tr("Choisir…")}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        <option value={OTHER}>{tr("Autre (je précise)")}</option>
      </select>
      {showOther && (
        <input
          value={match ? "" : value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={otherPlaceholder ?? tr("Précise ici")}
          className={`${INPUT_CLASS} mt-2`}
        />
      )}
    </FieldShell>
  );
}

/** Choix multiple : pastilles + liste pour ajouter + « Autre (je précise) ». */
export function MultiSelectWithOther({
  label,
  values,
  options,
  onChange,
  hint,
  otherPlaceholder,
}: {
  label: string;
  values: string[];
  options: string[];
  onChange: (values: string[]) => void;
  hint?: string;
  otherPlaceholder?: string;
}) {
  const [other, setOther] = useState(false);
  const [draft, setDraft] = useState("");
  const remaining = options.filter((o) => !values.some((v) => normKey(v) === normKey(o)));

  const add = (v: string) => {
    const clean = v.trim();
    if (!clean || values.some((x) => normKey(x) === normKey(clean))) return;
    onChange([...values, clean]);
  };

  return (
    <FieldShell label={label} hint={hint}>
      {values.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {values.map((v) => (
            <span key={v} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs text-primary">
              {v}
              <button type="button" aria-label={tr("Retirer")} onClick={() => onChange(values.filter((x) => x !== v))}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <select
        value=""
        onChange={(e) => {
          const v = e.target.value;
          if (v === OTHER) setOther(true);
          else if (v) add(v);
        }}
        className={INPUT_CLASS}
      >
        <option value="">{tr("+ Ajouter…")}</option>
        {remaining.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        <option value={OTHER}>{tr("Autre (je précise)")}</option>
      </select>
      {other && (
        <div className="mt-2 flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add(draft);
                setDraft("");
              }
            }}
            placeholder={otherPlaceholder ?? tr("Précise ici")}
            className={INPUT_CLASS}
          />
          <button
            type="button"
            onClick={() => {
              add(draft);
              setDraft("");
            }}
            className="shrink-0 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground"
          >
            {tr("Ajouter")}
          </button>
        </div>
      )}
    </FieldShell>
  );
}

export type PlaceValue = { country: string; region: string; city: string; quarter: string };

/** Pays → région → ville → quartier : chaque liste ne montre que ce qui dépend du choix du dessus. */
export function PlaceCascade({
  value,
  onChange,
  countryLabel,
  hideQuarter,
}: {
  value: PlaceValue;
  onChange: (next: PlaceValue) => void;
  countryLabel?: string;
  hideQuarter?: boolean;
}) {
  const { country, region, city, quarter } = value;
  const regions = regionsForCountry(country);
  const cities = citiesFor(country, region);
  const quarters = quartersFor(country, city);

  return (
    <div className="space-y-3">
      <SelectWithOther
        label={countryLabel ?? tr("Pays de naissance")}
        value={country}
        options={COUNTRY_LIST}
        placeholder={tr("Choisir le pays")}
        otherPlaceholder={tr("Nom du pays")}
        onChange={(v) => onChange({ country: v, region: "", city: "", quarter: "" })}
      />
      <SelectWithOther
        key={`region-${country}`}
        label={tr("Région")}
        value={region}
        options={regions}
        disabled={!country}
        placeholder={country ? tr("Choisir la région") : tr("Choisis d'abord le pays")}
        otherPlaceholder={tr("Nom de la région")}
        onChange={(v) => onChange({ ...value, region: v, city: "", quarter: "" })}
      />
      <SelectWithOther
        key={`city-${country}-${region}`}
        label={tr("Ville")}
        value={city}
        options={cities}
        disabled={!country}
        placeholder={country ? tr("Choisir la ville") : tr("Choisis d'abord le pays")}
        otherPlaceholder={tr("Nom de la ville")}
        onChange={(v) => onChange({ ...value, city: v, quarter: "" })}
      />
      {!hideQuarter && (
      <SelectWithOther
        key={`quarter-${country}-${city}`}
        label={tr("Quartier")}
        value={quarter}
        options={quarters}
        disabled={!city}
        placeholder={city ? tr("Choisir le quartier") : tr("Choisis d'abord la ville")}
        otherPlaceholder={tr("Nom du quartier ou repère")}
        onChange={(v) => onChange({ ...value, quarter: v })}
      />
      )}
    </div>
  );
}
