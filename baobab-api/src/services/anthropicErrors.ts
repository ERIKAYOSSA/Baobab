/**
 * Traduit une réponse d'erreur de l'API d'Anthropic en message clair (et la garde dans les logs du serveur).
 * Pendant les tests, le message précis aide à corriger la configuration (clé, crédits, modèle).
 * Avant l'ouverture au public, tu pourras le remplacer par un message générique.
 */
export async function explainAnthropicError(tag: string, res: Response): Promise<string> {
  let raw = "";
  try {
    raw = await res.text();
  } catch {
    /* corps illisible */
  }
  console.error(`[${tag}] Anthropic a répondu ${res.status}: ${raw.slice(0, 600)}`);

  let detail = "";
  try {
    detail = String((JSON.parse(raw) as { error?: { message?: string } })?.error?.message ?? "");
  } catch {
    /* pas du JSON */
  }
  const lower = detail.toLowerCase();

  if (res.status === 401) return "Clé Anthropic refusée : vérifie la valeur de ANTHROPIC_API_KEY sur Railway.";
  if (res.status === 403) return "Accès refusé par Anthropic : vérifie les permissions de la clé ou de l'organisation.";
  if (res.status === 404) return "Modèle introuvable : vérifie ANTHROPIC_MODEL, ou retire cette variable.";
  if (res.status === 429) return "Trop de requêtes pour le moment : réessaie dans une minute.";
  if (res.status === 400 && (lower.includes("credit") || lower.includes("billing"))) {
    return "Crédits Anthropic insuffisants : ajoute des crédits ou un moyen de paiement dans la Console.";
  }
  if (res.status === 400 && detail) return `Anthropic a refusé la requête : ${detail.slice(0, 160)}`;
  if (res.status >= 500) return "Le service d'Anthropic est momentanément indisponible ou surchargé : réessaie plus tard.";
  return "Le service de recherche est momentanément indisponible.";
}
