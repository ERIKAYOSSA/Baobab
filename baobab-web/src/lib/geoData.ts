import { CITIES_BY_COUNTRY } from "./citiesData";
import {
  ETHNICITIES_BY_COUNTRY,
  ETHNIC_LANGUAGES_BY_COUNTRY,
  WORLD_OFFICIAL_LANGUAGES,
  countryFromDemonym,
} from "./culturalData";

/**
 * Pays → régions → villes → quartiers, pour les listes déroulantes en cascade du profil.
 * Base de départ : chaque niveau propose toujours « Autre (je précise) », et les pays ou villes
 * qui ne sont pas listés ici restent saisissables. Pour compléter : ajoutez simplement des entrées ci-dessous.
 */

export const COUNTRY_LIST = [
  "Afrique du Sud", "Algérie", "Allemagne", "Angola", "Bénin", "Belgique", "Botswana",
  "Burkina Faso", "Burundi", "Cameroun", "Canada", "Cap-Vert", "Centrafrique", "Comores",
  "Congo", "Côte d'Ivoire", "Djibouti", "Égypte", "Érythrée", "Espagne", "Eswatini",
  "États-Unis", "Éthiopie", "France", "Gabon", "Gambie", "Ghana", "Guinée",
  "Guinée-Bissau", "Guinée équatoriale", "Haïti", "Italie", "Jamaïque", "Kenya",
  "Lesotho", "Libéria", "Libye", "Madagascar", "Malawi", "Mali", "Maroc", "Maurice",
  "Mauritanie", "Mozambique", "Namibie", "Niger", "Nigéria", "Ouganda", "Portugal",
  "République démocratique du Congo", "Royaume-Uni", "Rwanda", "São Tomé-et-Príncipe",
  "Sénégal", "Seychelles", "Sierra Leone", "Somalie", "Soudan", "Soudan du Sud",
  "Suisse", "Tanzanie", "Tchad", "Togo", "Tunisie", "Zambie", "Zimbabwe",
  "Autriche", "Bulgarie", "Croatie", "Danemark", "Estonie", "Finlande", "Grèce", "Hongrie",
  "Irlande", "Islande", "Lettonie", "Lituanie", "Luxembourg", "Malte", "Norvège", "Pays-Bas",
  "Pologne", "République tchèque", "Roumanie", "Russie", "Serbie", "Slovaquie", "Slovénie",
  "Suède", "Ukraine",
].sort((a, b) => a.localeCompare(b, "fr"));

/** Compare sans tenir compte des accents, des majuscules ni du type d'apostrophe. */
export const normKey = (v: string): string =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘`]/g, "'")
    .trim()
    .toLowerCase();

type Region = { name: string; cities: string[] };

export const REGIONS_BY_COUNTRY: Record<string, Region[]> = {
  Cameroun: [
    { name: "Adamaoua", cities: ["Ngaoundéré", "Meiganga", "Tibati", "Banyo", "Tignère", "Ngaoundal"] },
    {
      name: "Centre",
      cities: ["Yaoundé", "Mbalmayo", "Bafia", "Obala", "Akonolinga", "Nanga-Eboko", "Eséka", "Mfou", "Ntui", "Monatélé", "Saa", "Ngoumou", "Okola"],
    },
    { name: "Est", cities: ["Bertoua", "Batouri", "Abong-Mbang", "Yokadouma", "Garoua-Boulaï", "Bélabo", "Lomié", "Moloundou"] },
    { name: "Extrême-Nord", cities: ["Maroua", "Kousséri", "Mora", "Yagoua", "Mokolo", "Kaélé", "Bogo", "Maga"] },
    { name: "Littoral", cities: ["Douala", "Nkongsamba", "Édéa", "Loum", "Mbanga", "Penja", "Manjo", "Dizangué", "Melong"] },
    { name: "Nord", cities: ["Garoua", "Guider", "Figuil", "Poli", "Tcholliré", "Rey-Bouba"] },
    { name: "Nord-Ouest", cities: ["Bamenda", "Kumbo", "Wum", "Fundong", "Bafut", "Ndop", "Mbengwi", "Nkambé", "Bali"] },
    {
      name: "Ouest",
      cities: ["Bafoussam", "Dschang", "Foumban", "Mbouda", "Bafang", "Bangangté", "Foumbot", "Kékem", "Bandjoun", "Baham"],
    },
    { name: "Sud", cities: ["Ebolowa", "Kribi", "Sangmélima", "Ambam", "Campo", "Djoum", "Lolodorf"] },
    { name: "Sud-Ouest", cities: ["Buea", "Limbé", "Kumba", "Tiko", "Mamfé", "Mutengene", "Muyuka", "Mundemba", "Idenau"] },
  ],
  "Côte d'Ivoire": [
    { name: "District d'Abidjan", cities: ["Abidjan", "Bingerville", "Anyama", "Songon"] },
    { name: "District de Yamoussoukro", cities: ["Yamoussoukro"] },
    { name: "Bas-Sassandra", cities: ["San-Pédro", "Soubré", "Sassandra", "Tabou"] },
    { name: "Comoé", cities: ["Abengourou", "Grand-Bassam", "Aboisso", "Agnibilékrou"] },
    { name: "Denguélé", cities: ["Odienné", "Minignan"] },
    { name: "Gôh-Djiboua", cities: ["Gagnoa", "Divo", "Lakota", "Oumé"] },
    { name: "Lacs", cities: ["Dimbokro", "Bongouanou", "Toumodi", "Daoukro"] },
    { name: "Lagunes", cities: ["Agboville", "Dabou", "Adzopé", "Grand-Lahou"] },
    { name: "Montagnes", cities: ["Man", "Danané", "Duékoué", "Guiglo"] },
    { name: "Sassandra-Marahoué", cities: ["Daloa", "Bouaflé", "Issia", "Sinfra"] },
    { name: "Savanes", cities: ["Korhogo", "Ferkessédougou", "Boundiali", "Tengréla"] },
    { name: "Vallée du Bandama", cities: ["Bouaké", "Katiola", "Sakassou"] },
    { name: "Woroba", cities: ["Séguéla", "Touba", "Mankono"] },
    { name: "Zanzan", cities: ["Bondoukou", "Bouna"] },
  ],
  Sénégal: [
    { name: "Dakar", cities: ["Dakar", "Pikine", "Guédiawaye", "Rufisque", "Bargny", "Diamniadio"] },
    { name: "Diourbel", cities: ["Diourbel", "Touba", "Mbacké", "Bambey"] },
    { name: "Fatick", cities: ["Fatick", "Foundiougne", "Gossas"] },
    { name: "Kaffrine", cities: ["Kaffrine", "Koungheul", "Malem Hodar"] },
    { name: "Kaolack", cities: ["Kaolack", "Nioro du Rip", "Guinguinéo"] },
    { name: "Kédougou", cities: ["Kédougou", "Salémata", "Saraya"] },
    { name: "Kolda", cities: ["Kolda", "Vélingara", "Médina Yoro Foulah"] },
    { name: "Louga", cities: ["Louga", "Linguère", "Kébémer"] },
    { name: "Matam", cities: ["Matam", "Kanel", "Ranérou"] },
    { name: "Saint-Louis", cities: ["Saint-Louis", "Richard-Toll", "Podor", "Dagana"] },
    { name: "Sédhiou", cities: ["Sédhiou", "Goudomp", "Bounkiling"] },
    { name: "Tambacounda", cities: ["Tambacounda", "Bakel", "Goudiry", "Koumpentoum"] },
    { name: "Thiès", cities: ["Thiès", "Mbour", "Tivaouane", "Joal-Fadiouth", "Saly"] },
    { name: "Ziguinchor", cities: ["Ziguinchor", "Bignona", "Oussouye"] },
  ],
  France: [
    { name: "Auvergne-Rhône-Alpes", cities: ["Lyon", "Grenoble", "Saint-Étienne", "Clermont-Ferrand", "Annecy", "Villeurbanne"] },
    { name: "Bourgogne-Franche-Comté", cities: ["Dijon", "Besançon", "Belfort", "Chalon-sur-Saône"] },
    { name: "Bretagne", cities: ["Rennes", "Brest", "Quimper", "Lorient", "Vannes"] },
    { name: "Centre-Val de Loire", cities: ["Tours", "Orléans", "Bourges", "Blois", "Chartres"] },
    { name: "Corse", cities: ["Ajaccio", "Bastia"] },
    { name: "Grand Est", cities: ["Strasbourg", "Metz", "Nancy", "Reims", "Mulhouse", "Colmar"] },
    { name: "Hauts-de-France", cities: ["Lille", "Amiens", "Roubaix", "Tourcoing", "Dunkerque"] },
    {
      name: "Île-de-France",
      cities: ["Paris", "Boulogne-Billancourt", "Saint-Denis", "Montreuil", "Créteil", "Versailles", "Nanterre", "Argenteuil", "Évry-Courcouronnes", "Cergy"],
    },
    { name: "Normandie", cities: ["Rouen", "Caen", "Le Havre", "Cherbourg-en-Cotentin"] },
    { name: "Nouvelle-Aquitaine", cities: ["Bordeaux", "Limoges", "Poitiers", "La Rochelle", "Pau"] },
    { name: "Occitanie", cities: ["Toulouse", "Montpellier", "Nîmes", "Perpignan"] },
    { name: "Pays de la Loire", cities: ["Nantes", "Angers", "Le Mans", "Saint-Nazaire"] },
    { name: "Provence-Alpes-Côte d'Azur", cities: ["Marseille", "Nice", "Toulon", "Aix-en-Provence", "Avignon"] },
  ],
};

/** Quartiers par « Pays|Ville ». Absent = saisie libre. */
export const QUARTERS_BY_CITY: Record<string, string[]> = {
  "Cameroun|Douala": [
    "Akwa", "Ange Raphaël", "Bali", "Bassa", "Bepanda", "Bonabéri", "Bonamoussadi", "Bonanjo", "Bonapriso",
    "Cité des Palmiers", "Deïdo", "Japoma", "Kotto", "Logbessou", "Logpom", "Makepe", "Ndokoti", "New Bell",
    "Nylon", "Yassa",
  ],
  "Cameroun|Yaoundé": [
    "Ahala", "Bastos", "Biyem-Assi", "Briqueterie", "Efoulan", "Ekounou", "Elig-Edzoa", "Emana", "Essos",
    "Etoudi", "Madagascar", "Melen", "Mendong", "Messa", "Mfandena", "Mimboman", "Mokolo", "Mvan", "Mvog-Ada",
    "Mvog-Mbi", "Ngoa-Ekélé", "Nkolbisson", "Nkoldongo", "Nkomo", "Nlongkak", "Nsimeyong", "Obili", "Odza",
    "Omnisports", "Oyom-Abang", "Simbock", "Tsinga",
  ],
  "Cameroun|Bafoussam": ["Banengo", "Djeleng", "Famla", "Haoussa", "Kamkop", "Lafé", "Tamdja"],
  "Côte d'Ivoire|Abidjan": [
    "Abobo", "Adjamé", "Attécoubé", "Cocody", "Koumassi", "Marcory", "Plateau", "Port-Bouët", "Treichville", "Yopougon",
  ],
  "Sénégal|Dakar": [
    "Almadies", "Bel-Air", "Colobane", "Dieuppeul", "Fann", "Grand-Yoff", "Gueule Tapée", "Hann", "HLM", "Liberté",
    "Médina", "Mermoz", "Ngor", "Ouakam", "Parcelles Assainies", "Plateau", "Point E", "Sacré-Cœur", "Sicap", "Yoff",
  ],
};

const matchKey = <T,>(table: Record<string, T>, key: string): T | undefined => {
  const hit = Object.keys(table).find((k) => normKey(k) === normKey(key));
  return hit ? table[hit] : undefined;
};

export const regionsForCountry = (country: string): string[] =>
  (matchKey(REGIONS_BY_COUNTRY, country) ?? []).map((r) => r.name);

/** Villes d'une région ; sans région choisie, toutes les villes connues du pays. */
export function citiesFor(country: string, region: string): string[] {
  const regions = matchKey(REGIONS_BY_COUNTRY, country);
  if (regions && region) {
    const hit = regions.find((r) => normKey(r.name) === normKey(region));
    if (hit) return hit.cities;
  }
  const flat = matchKey(CITIES_BY_COUNTRY, country) ?? [];
  const fromRegions = regions ? regions.flatMap((r) => r.cities) : [];
  return Array.from(new Set([...fromRegions, ...flat])).sort((a, b) => a.localeCompare(b, "fr"));
}

export const quartersFor = (country: string, city: string): string[] =>
  country && city ? (matchKey(QUARTERS_BY_CITY, `${country}|${city}`) ?? []) : [];

// ---------- Listes culturelles ----------
export const RELIGIONS = [
  "Catholique", "Protestant", "Évangélique / Pentecôtiste", "Orthodoxe", "Autre chrétien",
  "Islam", "Religions traditionnelles africaines", "Judaïsme", "Bouddhisme", "Hindouisme",
  "Aucune religion", "Préfère ne pas répondre",
];

export const HONORIFICS = [
  "Nana", "Mafo", "Fon", "Lamido", "Sultan", "Chef de canton", "Chef de village", "Notable", "El Hadj", "Hadja",
];

const uniqSorted = (list: string[]) => Array.from(new Set(list)).sort((a, b) => a.localeCompare(b, "fr"));

/** Pays de contexte : lieu de naissance + pays déduits des nationalités. */
function contextCountries(birthCountry: string, nationalities: string[]): string[] {
  const out = [birthCountry, ...nationalities.map((n) => countryFromDemonym(n) ?? "")].filter(Boolean);
  return Array.from(new Set(out));
}

/** Ethnies des pays concernés ; sans contexte connu, toutes les ethnies de la base. */
export function ethnicityOptions(birthCountry: string, nationalities: string[]): string[] {
  const countries = contextCountries(birthCountry, nationalities);
  const lists = countries.map((c) => matchKey(ETHNICITIES_BY_COUNTRY, c) ?? []).flat();
  return uniqSorted(lists.length > 0 ? lists : Object.values(ETHNICITIES_BY_COUNTRY).flat());
}

/** Langues locales des pays concernés + langues internationales. */
export function languageOptions(birthCountry: string, nationalities: string[]): string[] {
  const countries = contextCountries(birthCountry, nationalities);
  const local = countries.map((c) => matchKey(ETHNIC_LANGUAGES_BY_COUNTRY, c) ?? []).flat();
  return uniqSorted([...local, ...WORLD_OFFICIAL_LANGUAGES]);
}
