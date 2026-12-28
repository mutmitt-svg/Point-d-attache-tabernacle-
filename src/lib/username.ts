const SYNTHETIC_DOMAIN = 'users.eglise-collecte.local';
export const USERNAME_REGEX = /^[a-z0-9._-]{3,32}$/;

/** Normalise un nom d'utilisateur saisi par l'humain (minuscules, sans espaces). */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUsername(raw: string): boolean {
  return USERNAME_REGEX.test(normalizeUsername(raw));
}

/**
 * Convertit un nom d'utilisateur en identifiant technique interne pour
 * Firebase Auth. Cet identifiant n'est jamais présenté comme un e-mail à
 * l'utilisateur final.
 */
export function usernameToAuthId(username: string): string {
  return `${normalizeUsername(username)}@${SYNTHETIC_DOMAIN}`;
}

export function isSyntheticAuthEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith(`@${SYNTHETIC_DOMAIN}`);
}
