import {
  PERIOD_PARAMS, hasPeriod, periodQuery, withPeriod, type PeriodQuery, type RawPeriodQuery,
} from '@/lib/ads/periodo';
import type {
  AccountNavId, GlobalNavId, LegacyResolution, NavId, NavLocation, NavTarget, NavigationContext,
} from './types';

const BASE = '/dashboard/ads';

const GLOBAL_PATHS: Readonly<Record<GlobalNavId, string>> = {
  dia: '', cambios: '/cambios', cuentas: '/cuentas', 'busquedas-global': '/busquedas',
  medicion: '/medicion', practicar: '/practicar', equipo: '/equipo', alta: '/alta', ajustes: '/ajustes',
};

const ACCOUNT_PATHS: Readonly<Record<AccountNavId, string>> = {
  resumen: '', tareas: '/tareas', porque: '/porque', campanas: '/campanas',
  'busquedas-cuenta': '/busquedas', mes: '/mes', informe: '/informe', revision: '/revision',
  objetivo: '/objetivo', tecnicas: '/tecnicas', integraciones: '/integraciones',
};

const PERIOD_TARGETS: ReadonlySet<NavId> = new Set<NavId>(['cuentas', 'resumen', 'porque', 'campanas', 'tareas']);
const MONTH_TARGETS: ReadonlySet<NavId> = new Set<NavId>(['mes', 'informe']);

type LegacyOutcome =
  | { kind: 'mapped'; to: NavId; requires: readonly [string, ...string[]] }
  | { kind: 'needs-adapter'; candidates: readonly NavId[]; reason: string };

export interface LegacyRouteRule {
  scope: 'global' | 'account';
  /** Primer segmento tras la base; '' es la raíz. */
  segment: string;
  /** true: solo subrutas. Si falta: solo la ruta exacta. */
  detail?: true;
  /** values null: el parámetro no está presente. */
  when?: { param: string; values: readonly string[] | null };
  /** Coincide si hay ancla o algún parámetro fuera de esta lista. */
  unlessOnly?: readonly string[];
  outcome: LegacyOutcome;
}

const to = (id: NavId, ...extra: string[]): LegacyOutcome =>
  ({ kind: 'mapped', to: id, requires: [`pantalla:${id}`, ...extra] });
const adapt = (reason: string, ...candidates: NavId[]): LegacyOutcome =>
  ({ kind: 'needs-adapter', candidates, reason });
const vista = (...values: string[]) => ({ param: 'vista', values });
const SIN_VISTA = { param: 'vista', values: null };

/** Gana la primera coincidencia: lo específico va antes que lo general. */
export const LEGACY_ROUTE_RULES: readonly LegacyRouteRule[] = [
  { scope: 'global', segment: '', when: vista('hacer', 'espera'), outcome: to('dia', 'dia:hacer-y-espera') },
  { scope: 'global', segment: '', when: vista('actividad'), outcome: to('cambios', 'cambios:actividad') },
  { scope: 'global', segment: '', when: vista('tecnico'), outcome: to('equipo', 'equipo:cuentas-sin-datos') },
  { scope: 'global', segment: 'cartera', outcome: to('cuentas', 'equipo:resumen-semana') },
  { scope: 'global', segment: 'leads', outcome: to('medicion', 'medicion:tabla-y-saneamiento') },
  { scope: 'global', segment: 'leads', detail: true, outcome: adapt('Detalle o guía de leads', 'medicion', 'ajustes') },
  { scope: 'global', segment: 'aprendizaje', outcome: adapt('Contenido repartido en varios destinos', 'equipo', 'practicar', 'ajustes') },
  { scope: 'global', segment: 'aprendizaje', detail: true, outcome: adapt('Detalle de aprendizaje', 'equipo', 'practicar', 'ajustes') },
  { scope: 'global', segment: 'hallazgos', outcome: adapt('La ruta no identifica la cuenta', 'dia') },
  { scope: 'global', segment: 'hallazgos', detail: true, outcome: adapt('El hallazgo no identifica la cuenta en la ruta', 'dia') },

  { scope: 'account', segment: '', when: vista('revision'), outcome: to('revision', 'revision:auditoria') },
  { scope: 'account', segment: 'optimizacion', when: vista('pendientes'), outcome: to('tareas', 'tareas:oportunidades') },
  { scope: 'account', segment: 'optimizacion', when: vista('tecnicas'), outcome: to('tecnicas', 'tecnicas:cobertura') },
  { scope: 'account', segment: 'optimizacion', when: vista('periodo'), outcome: to('porque', 'porque:comparar-dias') },
  { scope: 'account', segment: 'optimizacion', when: vista('resultados'), outcome: to('tareas', 'tareas:resultados') },
  { scope: 'account', segment: 'optimizacion', when: SIN_VISTA, outcome: adapt('Falta confirmar la vista por defecto', 'tareas') },
  { scope: 'account', segment: 'rendimiento', when: { param: 'nivel', values: ['terminos'] }, outcome: to('busquedas-cuenta', 'busquedas-cuenta:parametros-rendimiento') },
  { scope: 'account', segment: 'rendimiento', outcome: to('campanas', 'campanas:parametros-rendimiento') },
  { scope: 'account', segment: 'datos', outcome: to('porque', 'porque:detalles-csv') },
  { scope: 'account', segment: 'terminos', outcome: to('busquedas-cuenta', 'busquedas-cuenta:listas') },
  { scope: 'account', segment: 'planificacion', unlessOnly: ['vista', 'mes', ...PERIOD_PARAMS], outcome: adapt('Entidad o ancla de planificación', 'informe', 'tecnicas', 'practicar', 'mes') },
  { scope: 'account', segment: 'planificacion', when: vista('cliente'), outcome: to('informe', 'informe:planificacion-cliente') },
  { scope: 'account', segment: 'planificacion', when: SIN_VISTA, outcome: adapt('Contenidos de planificación sin separar', 'informe', 'tecnicas', 'practicar') },
  { scope: 'account', segment: 'planificacion', outcome: adapt('Vista de planificación sin destino confirmado', 'tecnicas', 'practicar', 'mes') },
  { scope: 'account', segment: 'mes', when: vista('informe'), outcome: to('informe', 'informe:ficha-reunion') },
  { scope: 'account', segment: 'mes', when: vista('cierre'), outcome: to('mes', 'mes:cierre') },
  { scope: 'account', segment: 'acuerdo', outcome: to('objetivo', 'objetivo:acuerdo-completo') },
];

const isValidAccountId = (id: string): boolean =>
  id !== '' && id !== '.' && id !== '..' && !/[\s/\\?#]/.test(id);
const isGlobalId = (id: NavId): id is GlobalNavId => Object.hasOwn(GLOBAL_PATHS, id);
/** Primer día del mes, como revision-rules y los enlaces mensuales existentes. */
const isMonth = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])-01$/.test(value);

/** Solo lo pedido y válido. periodQuery añade p=30 si no hay periodo; hasPeriod lo evita. */
function requestedPeriod(raw: RawPeriodQuery | undefined): PeriodQuery | undefined {
  if (hasPeriod(raw)) return periodQuery(raw);
  return periodQuery(raw).comparar === '0' ? { comparar: '0' } : undefined;
}

export function navigationContext(search: string): NavigationContext {
  const params = new URLSearchParams(search);
  const raw: RawPeriodQuery = {};
  for (const key of PERIOD_PARAMS) raw[key] = params.get(key) ?? undefined;
  const period = requestedPeriod(raw);
  const month = params.get('mes');
  return {
    ...(period ? { requestedPeriod: period } : {}),
    ...(month && isMonth(month) ? { month } : {}),
    ...(params.get('mio') === '1' ? { mine: true } : {}),
  };
}

export function canonicalPath(target: NavTarget): string {
  if (target.scope === 'global') return BASE + GLOBAL_PATHS[target.id];
  if (!isValidAccountId(target.accountId)) throw new Error('accountId no válido para navegación');
  return `${BASE}/cuentas/${encodeURIComponent(target.accountId)}${ACCOUNT_PATHS[target.id]}`;
}

export function destinationHref(target: NavTarget, context: NavigationContext): string {
  const path = canonicalPath(target);
  if (PERIOD_TARGETS.has(target.id)) return withPeriod(path, requestedPeriod(context.requestedPeriod));
  if (MONTH_TARGETS.has(target.id) && context.month && isMonth(context.month)) return `${path}?mes=${context.month}`;
  if (target.id === 'dia' && context.mine) return `${path}?mio=1`;
  return path;
}

function parsePath(pathname: string): { accountId?: string; segments: string[] } | null {
  const path = pathname.replace(/\/+$/, '');
  if (path !== BASE && !path.startsWith(`${BASE}/`)) return null;
  const segments = path.slice(BASE.length).split('/').slice(1);
  if (segments[0] !== 'cuentas' || segments.length === 1) return { segments };
  try {
    const accountId = decodeURIComponent(segments[1]);
    return isValidAccountId(accountId) ? { accountId, segments: segments.slice(2) } : null;
  } catch {
    return null;
  }
}

function toTarget(id: NavId, accountId?: string): NavTarget {
  if (isGlobalId(id)) return { scope: 'global', id };
  if (accountId === undefined) throw new Error(`El destino ${id} necesita una cuenta`);
  return { scope: 'account', id, accountId };
}

export function resolveLegacy(location: NavLocation): LegacyResolution {
  const parsed = parsePath(location.pathname);
  if (!parsed) return { status: 'unmatched' };
  const { accountId, segments } = parsed;
  const scope = accountId === undefined ? 'global' : 'account';
  const params = new URLSearchParams(location.search);
  const hasHash = Boolean(location.hash && location.hash !== '#');

  const rule = LEGACY_ROUTE_RULES.find((r) => {
    if (r.scope !== scope || r.segment !== (segments[0] ?? '')) return false;
    if (Boolean(r.detail) !== (segments.length > 1)) return false;
    if (r.when) {
      const value = params.get(r.when.param);
      if (r.when.values === null ? value !== null : value === null || !r.when.values.includes(value)) return false;
    }
    const allowed = r.unlessOnly;
    return !allowed || hasHash || Array.from(params.keys()).some((key) => !allowed.includes(key));
  });
  if (!rule) return { status: 'unmatched' };

  const preserved = { preservedSearch: location.search, ...(location.hash ? { hash: location.hash } : {}) };
  const { outcome } = rule;
  if (outcome.kind === 'needs-adapter') {
    const candidates = outcome.candidates.map((id) => toTarget(id, accountId));
    return { status: 'needs-adapter', candidates, reason: outcome.reason, ...preserved };
  }
  return {
    status: 'mapped', target: toTarget(outcome.to, accountId), context: navigationContext(location.search),
    requirements: outcome.requires, ...preserved,
  };
}

/** Sin requisitos declarados no se activa: una equivalencia vacía es un error. */
export function canActivateDestination(requirements: readonly string[], available: ReadonlySet<string>): boolean {
  return requirements.length > 0 && requirements.every((item) => available.has(item));
}
