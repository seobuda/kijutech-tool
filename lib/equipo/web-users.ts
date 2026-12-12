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

/** ¿El usuario parece la misma persona que la ficha? Comparte el primer nombre (en su nombre o antes de la @ del correo). */
export function userMatchesProfile(profileName: string, user: { name: string | null; email: string }): boolean {
  const first = tokens(profileName)[0];
  if (!first) return false;
  const nameTokens = tokens(user.name ?? '');
  const local = tokens(user.email.split('@')[0] ?? '');
  return nameTokens.includes(first) || local.includes(first) || local.some((t) => t.startsWith(first));
}
