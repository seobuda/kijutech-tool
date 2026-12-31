// Aviso de Inicio cuando una página manda aquí por falta de permiso (tanda 2, H-03 b).
// requirePagePermission (lib/auth/permissions.ts) redirige a `/dashboard?sin_permiso=<nivel>`. Este archivo es puro:
// solo acepta los cinco niveles conocidos, así que un valor inventado en la dirección no pinta nada ni se repite tal cual.

const LEVEL_LABEL: Record<string, string> = {
  view: 'lector',
  edit: 'editor',
  seo: 'responsable de SEO',
  admin: 'administración',
  users: 'super administrador (gestión de usuarios)'
};

/** Mensaje del aviso, o null si el parámetro falta o no es un nivel conocido. */
export function sinPermisoMessage(raw: string | string[] | undefined): string | null {
  const level = Array.isArray(raw) ? raw[0] : raw;
  if (!level || !Object.hasOwn(LEVEL_LABEL, level)) return null;
  return `No tienes permiso para abrir esa pantalla (hace falta nivel ${LEVEL_LABEL[level]}). Pídeselo a un administrador.`;
}
