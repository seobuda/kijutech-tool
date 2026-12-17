// Autorización del lado servidor (simulación). Devuelve motivo de denegación o null si se permite.
export type Role = 'piloto' | 'responsable' | 'direccion';
export type Access = {
  human: boolean; actorId: string; role: Role; canEdit: boolean; canAdmin: boolean; agreedLimits: boolean;
  tenantId: string; clientId: string; accountId: string; customerId: string; allowedAccounts: string[];
};
export type Scope = { tenantId: string; clientId: string; accountId: string; customerId: string; capturedAt: string; lockedUntil: string | null };

const RANK: Record<Role, number> = { piloto: 1, responsable: 2, direccion: 3 };
const PILOT = new Set([12, 13, 14, 15, 16, 17, 54, 55]);
const PILOT_AGREED = new Set([1, 2, 3, 5, 7, 8, 9, 24, 25, 26, 27, 28, 34, 35, 36, 39]);
const ACCESS_KEYS = ['human', 'actorId', 'role', 'canEdit', 'canAdmin', 'agreedLimits', 'tenantId', 'clientId', 'accountId', 'customerId', 'allowedAccounts'];
const SCOPE_KEYS = ['tenantId', 'clientId', 'accountId', 'customerId', 'capturedAt', 'lockedUntil'];
const IDS = ['tenantId', 'clientId', 'accountId', 'customerId'] as const;
const ID = /^[A-Za-z0-9_-]{1,64}$/, ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const MAX_AGE_MS = 5 * 60 * 1000;
const exact = (o: object, keys: string[]) => Object.keys(o).length === keys.length && Object.keys(o).every(k => keys.includes(k));
const time = (s: unknown) => typeof s === 'string' && ISO.test(s) ? Date.parse(s) : NaN;

export function deny(id: number, actor: Access, scope: Scope, now: Date): string | null {
  if (!Number.isInteger(id) || id < 1 || id > 65) return 'Operación desconocida';
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return 'Reloj del servidor inválido';
  if (!actor || typeof actor !== 'object' || !exact(actor, ACCESS_KEYS)) return 'Actor con campos desconocidos o incompletos';
  if (!scope || typeof scope !== 'object' || !exact(scope, SCOPE_KEYS)) return 'Ámbito con campos desconocidos o incompletos';
  if (actor.human !== true || typeof actor.actorId !== 'string' || !ID.test(actor.actorId)) return 'Se requiere actor humano identificado';
  if (!Object.prototype.hasOwnProperty.call(RANK, actor.role)) return 'Rol desconocido';
  if ([actor.canEdit, actor.canAdmin, actor.agreedLimits].some(v => typeof v !== 'boolean')) return 'Permisos inválidos';
  for (const k of IDS) if (typeof actor[k] !== 'string' || !ID.test(actor[k]) || typeof scope[k] !== 'string' || !ID.test(scope[k])) return `Identificador inválido: ${k}`;
  if (!/^\d{10}$/.test(scope.customerId)) return 'customerId inválido';
  for (const k of IDS) if (actor[k] !== scope[k]) return `Fuera de ámbito: ${k}`;
  if (!Array.isArray(actor.allowedAccounts) || !actor.allowedAccounts.every(a => typeof a === 'string' && ID.test(a))) return 'Lista de cuentas inválida';
  if (!actor.allowedAccounts.includes(scope.accountId)) return 'Cuenta no permitida para el actor';
  const t = time(scope.capturedAt), n = now.getTime();
  if (!Number.isFinite(t)) return 'Fecha de captura inválida';
  if (t > n) return 'Captura con fecha futura';
  if (n - t > MAX_AGE_MS) return 'Captura con más de 5 minutos';
  if (scope.lockedUntil !== null) {
    const l = time(scope.lockedUntil);
    if (!Number.isFinite(l)) return 'Bloqueo con fecha inválida';
    if (l > n) return 'Cuenta bloqueada';
  }
  if (actor.canEdit !== true) return 'Sin permiso de edición';
  const rank = RANK[actor.role];
  if (id >= 59) return rank >= RANK.direccion && actor.canAdmin === true ? null : 'Requiere dirección con permiso admin';
  if (PILOT.has(id)) return null;
  if (PILOT_AGREED.has(id)) return rank > RANK.piloto || actor.agreedLimits === true ? null : 'Piloto sin acuerdo explícito de límites';
  return rank >= RANK.responsable ? null : 'Requiere responsable o superior';
}
