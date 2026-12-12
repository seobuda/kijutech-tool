// Usuario de la herramienta de cada persona del equipo (12 dic 2026). La ficha viene de ClickUp y el usuario se crea en
// Usuarios: hay que enlazarlos a mano. Para que no haya que buscar, se sugiere el usuario cuyo nombre o correo coincide
// con el nombre de la ficha. Solo se sugiere: enlazar sigue siendo una decisión de administración.

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();

const tokens = (s: string) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 3);

/**
 * ¿El usuario parece la misma persona que la ficha? Su nombre o la parte del correo antes de la @ contiene, como palabra
 * completa, el primer nombre de la ficha (de 3 letras o más). Revisor (12 dic): sin prefijos («ana» no casa con «anabel»).
 */
export function userMatchesProfile(profileName: string, user: { name: string | null; email: string }): boolean {
  const first = norm(profileName).split(/[^a-z0-9]+/).filter(Boolean)[0];
  if (!first || first.length < 3) return false;
  return tokens(user.name ?? '').includes(first) || tokens(user.email.split('@')[0] ?? '').includes(first);
}

/** El usuario que se propone enlazar en un clic: solo si hay exactamente una coincidencia (si hay varias, se elige a mano). */
export function singleSuggestion<T extends { suggested: boolean }>(options: T[]): T | null {
  const s = options.filter((o) => o.suggested);
  return s.length === 1 ? s[0]! : null;
}
