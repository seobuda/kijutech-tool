// Módulo Google Ads · tanda 6, punto 6.3: el ensayo del día 0. La lista de comprobación del «día de la cuenta real»
// (docs/ads/PLAN-HASTA-CUENTA-REAL.md §4) convertida en pasos con su estado, para que Enric y Claude la sigan ese día en
// Ajustes sin documentos sueltos. Reglas puras (sin base de datos; se prueban en tests/ads-previa.test.ts): reciben los
// hechos ya leídos y devuelven cada paso con su estado y su detalle.
//
// Estados: «comprobado» (lo ve la herramienta), «pendiente», «revisar» (lo ve, pero algo no cuadra), «hecho a mano» (lo
// marcó una persona: solo en los pasos que la herramienta no puede ver) y «simulado» (en modo simulado se ve que
// funciona, pero con la cuenta real hay que repetirlo). Las cifras de «aceptable» del plan son criterio propuesto, no
// medidas: se dicen como tal.
//
// Lote final antes de la cuenta real (29 nov 2026, veredicto de Fable §5 a1, a4 y b7): los pasos del cupo cuentan solo el
// régimen (sin histórico ni sonda); el paso 1 vale tanto si el nivel de acceso es del token como del proyecto de Google
// Cloud; la prueba de conexión guarda el modo; y la lista llega hasta el final del plan: días 3 a 7, las dos semanas en
// sombra y «cuándo se enciende cada cosa» (la condición de cada fila; encender lo decide una persona).

import { formatEs } from '@/lib/ads/es-number';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';

export type StepStatus ='ok' | 'pendiente' | 'revisar' | 'hecho' | 'simulado';
export type StepOwner = 'enric' | 'enric_claude' | 'herramienta';
export type StepPhase = 'antes' | 'dia0' | 'dias1a3' | 'dias3a7' | 'sombra' | 'encendido';
export type DayZeroStep = {
  id: string;
  phase: StepPhase;
  n: string;
  title: string;
  /** Qué se considera aceptable (criterio del plan, sin medir). */
  accept: string;
  owner: StepOwner;
  /** true: el estado lo calcula la herramienta; false: lo marca una persona. */
  auto: boolean;
  status: StepStatus;
  detail: string[];
  mark: { at: string; by: string } | null;
  link: { href: string; label: string } | null;
};

export const PHASE_LABEL: Record<StepPhase, string> = {
  antes: 'Antes (la semana anterior)',
  dia0: 'Día 0 (unas dos horas, Enric con Claude)',
  dias1a3: 'Días 1 a 3',
  dias3a7: 'Días 3 a 7: de 2 a 25 cuentas',
  sombra: 'Dos semanas en sombra (días 3 a 17)',
  encendido: 'Cuándo se enciende cada cosa'
};
/** Lo que explica cada fase en pantalla (solo las que lo necesitan). */
export const PHASE_NOTE: Partial<Record<StepPhase, string>> = {
  sombra: 'Todo se calcula y se guarda; no se envía nada salvo el parte del dueño y lo técnico.',
  encendido: '«Comprobado» quiere decir que se cumple la condición de la fila, no que esté encendido: encender lo decide una persona. Si algo se enciende antes de cumplirla, sale «Revisar».'
};
export const OWNER_LABEL: Record<StepOwner, string> = { enric: 'Solo Enric', enric_claude: 'Enric con Claude', herramienta: 'Lo comprueba la herramienta' };
export const STATUS_LABEL: Record<StepStatus, string> = { ok: 'Comprobado', pendiente: 'Pendiente', revisar: 'Revisar', hecho: 'Hecho (marcado a mano)', simulado: 'Simulado: repetir con la cuenta real' };

/** Lo que la herramienta sabe del día 0 (lo lee `lib/ads/dia-cero.ts`). Sin secretos: solo si están y una pista. */
export type DayZeroFacts = {
  simulated: boolean;
  authMode: 'none' | 'service_account' | 'sim';
  hasCredentials: boolean;
  hasDeveloperToken: boolean;
  /** Solo si `BASE_URL` es una dirección http(s) y su servidor (sin ruta). */
  baseUrlHost: string | null;
  /** `mode`: con qué credencial se hizo la prueba (null en las guardadas antes del lote final). */
  lastTest: { at: string; ok: boolean; message: string; mode: 'sim' | 'service_account' | 'oauth' | null } | null;
  /** 30 nov 2026: cómo se conecta de verdad («Conectar con Google» o la clave JSON de Avanzado) y con qué correo. */
  connectionKind?: 'oauth' | 'service_account' | 'sim' | 'none';
  oauthEmail?: string | null;
  accounts: { total: number; tracked: number; missingCurrencyOrTz: number };
  /** Cuentas seguidas (del modo actual) con lo que pide la ficha. `hasGestor` null en simulado (no hay fichas). */
  tracked: { name: string; hasClient: boolean; hasGestor: boolean | null; hasCpl: boolean; region: string | null; regionFromFicha: boolean }[];
  agencyDomains: number;
  agencyEmails: number;
  switches: { alertsEnabled: boolean; writesEnabled: boolean; negativesEnabled: boolean; pauseEnabled: boolean; diagnosisEnabled: boolean; autoTasks: number; opsBudget: number };
  /** Personas del equipo (sin el dueño) y lo que les falta para recibir avisos. null si no se puede leer el equipo. */
  people: { name: string; missing: string[] }[] | null;
  compat: { at: string; mode: 'sim' | 'service_account'; complete: boolean; critical: number; criticalFailed: string[]; failed: string[]; passedNoRows: number; datesVariant: string | null; inProgress: boolean } | null;
  firstPass: { withStructure: number; withMetrics: number };
  /**
   * Cupo del día (del Pacífico). `todayOps` y `yesterdayOps`: el total. `…RegimeOps`: sin la clase «fondo» (histórico y
   * sonda), que es lo que cuesta el día normal (Fable D1: con el histórico bajando, el total no dice nada del régimen).
   */
  usage: { todayOps: number; todayRegimeOps: number; todayTop: { label: string; n: number }[]; yesterdayOps: number | null; yesterdayRegimeOps: number | null };
  historyPending: number;
  /** Cuentas seguidas con los últimos 14 días: cuántos incompletos (sin el control de la cuenta que cuadre). */
  coverage: { name: string; incomplete: number; days: number }[];
  calibration: { at: string; mode: 'sim' | 'real'; accounts: number; withinTarget: number } | null;
  marks: Record<string, { at: string; by: string }>;
  /** Purgas semanales de políticas y entregas (borran filas): apagadas hasta el OK de Enric. */
  purge: { enabled: boolean; at: string | null; by: string | null };
  /** El enlace directo a Google Ads ya se probó con una sesión real (`DEEP_LINK_VERIFIED` de lib/ads/links.ts). */
  deepLinkVerified: boolean;
  /** Reparto de «Avisos y tareas»: tipos con alguna fila de aviso y modo de tarea por tipo. null si no se puede leer. */
  routing: { routedKinds: string[]; taskModes: Record<string, string> } | null;
  /** Respuestas de Hoy por tipo de hallazgo en la ventana de utilidad (sombra). null si no se puede leer. */
  shadow: { kind: string; label: string; n: number; decided: number; useful: number; noise: number; sinRespuesta: number }[] | null;
};

/** Cupo diario del nivel Explorer del token de desarrollador [supuesto, como en settings.ts]. */
export const EXPLORER_OPS = 2880;
/** Primera pasada aceptable por cuenta, sin el histórico (plan §4, paso 6) y coste en régimen (paso 8). [criterio sin medir] */
export const FIRST_PASS_MAX_PER_ACCOUNT = 60;
export const REGIME_OK_MAX_PER_ACCOUNT = 90;
export const REGIME_REVIEW_PER_ACCOUNT = 100;
/** Días 3 a 7 (plan §4, paso 18): seguir ampliando si la proyección a 25 cuentas queda por debajo del 70 % del cupo. */
export const EXPAND_TARGET_ACCOUNTS = 25;
export const EXPAND_MAX_SHARE = 0.7;
/** Cuándo se enciende cada cosa (plan §4): el parte a Eury con el 60 % útiles y ningún tipo por debajo del 40 %. [criterio sin medir] */
export const PARTE_USEFUL_MIN = 0.6;
export const PARTE_KIND_FLOOR = 0.4;
/** Respuestas mínimas para juzgar un tipo (como `MIN_DECIDED` de usefulness.ts). */
export const SHADOW_MIN_DECIDED = 5;
/**
 * Los tres hechos del día 5 y los tipos del parte de la mañana a Eury (plan §4). ADS-17-AVISOS: el parte solo recoge el
 * canal `parte`; el lote de términos va por su canal `lote` y se revisa en Términos de cada cuenta, así que no se promete
 * en el parte ni cuenta para encenderlo. En su lugar entra el término que se come el gasto (canal `parte`).
 */
export const FACT_KINDS = ['cuenta_no_sirve', 'rechazo_con_gasto', 'landing_caida'] as const;
export const PARTE_KINDS = ['ritmo_gasto', 'pausado_aportaba', 'cambio_ajeno', 'termino_come_gasto'] as const;
/** Tipos que no van en el parte: tienen canal propio y pantalla propia (Términos de la cuenta). */
export const OUTSIDE_PARTE_KINDS = ['lote_terminos'] as const;

/** ¿Están encendidas las purgas semanales? Solo con `state.purgeEnabled === true` (apagadas por defecto). */
export function purgeEnabledOf(state: unknown): boolean {
  return (state as { purgeEnabled?: unknown } | null | undefined)?.purgeEnabled === true;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Def = Omit<DayZeroStep, 'status' | 'detail' | 'mark'> & { eval?: (f: DayZeroFacts) => { status: StepStatus; detail: string[] } };

const AJ = '/dashboard/ads/ajustes';
const manual = (detail: string[] = []) => () => ({ status: 'pendiente' as StepStatus, detail });

const kindLabel = (k: string): string => (Object.hasOwn(KIND_INFO, k) ? KIND_INFO[k as FindingKind].label : k.replace(/_/g, ' '));
type ShadowRow = NonNullable<DayZeroFacts['shadow']>[number];
/** Las filas de sombra de unos tipos (un tipo sin hallazgos en la ventana sale con ceros). */
function shadowRows(f: DayZeroFacts, kinds: readonly string[]): ShadowRow[] {
  return kinds.map((k) => (f.shadow ?? []).find((r) => r.kind === k) ?? { kind: k, label: kindLabel(k), n: 0, decided: 0, useful: 0, noise: 0, sinRespuesta: 0 });
}
/**
 * Fila manual de «cuándo se enciende»: sin marcar, «pendiente»; si el interruptor ya está encendido sin que nadie haya
 * marcado la condición, «revisar» (una marca la deja en «hecho»).
 */
const gateManual =
  (isOn: (f: DayZeroFacts) => boolean, what: string) =>
  (f: DayZeroFacts): { status: StepStatus; detail: string[] } =>
    isOn(f) ? { status: 'revisar', detail: [`Ya está encendido (${what}) sin marcar la condición: compruébala y márcala, o apágalo.`] } : { status: 'pendiente', detail: [`Apagado (${what}).`] };

const DEFS: Def[] = [
  // --- Antes ---
  {
    id: 'basic',
    phase: 'antes',
    n: '1',
    title: 'Nivel de acceso Basic a la API de Google Ads pedido (del proyecto de Google Cloud o del token, según lo que muestre Google)',
    accept: 'Pedido el nivel Basic donde Google lo muestre. Si no ha llegado, se conecta igual, pero el paso de ampliar cuentas se queda en 5.',
    owner: 'enric',
    auto: false,
    link: null,
    eval: (f) => ({
      status: 'pendiente',
      detail: [
        'Sin verificar cuál de las dos vale: la investigación dice que desde el 9 sep 2026 el nivel de acceso es del proyecto de Google Cloud y el token de desarrollador ya no hace falta; el plan hablaba del token.',
        'Qué comprobar: en la consola de Google Cloud del proyecto, qué nivel de acceso tiene la API de Google Ads; y si la MCC aún enseña el «Centro de API» con un token, qué nivel tiene ese token. Se pide Basic (verificación de marca) donde aparezca.',
        'El nivel no se puede leer desde aquí. ' + (f.hasDeveloperToken ? 'Hay un token de desarrollador guardado (opcional: solo se usa si Google aún lo pide).' : 'No hay token de desarrollador guardado (es opcional: solo hace falta si Google aún lo pide).'),
        `Con el nivel Explorer el cupo es de unas ${formatEs(EXPLORER_OPS)} operaciones al día (confirmado por Google el 1 dic 2026); el tope propio está en ${formatEs(f.switches.opsBudget)}.`
      ]
    })
  },
  {
    id: 'credencial',
    phase: 'antes',
    n: '2',
    title: 'Crear el cliente OAuth de Google Ads en Google Cloud y «Conectar con Google»',
    accept: 'Cliente OAuth propio de Google Ads guardado y conectado con el correo de Enric (la clave JSON de cuenta de servicio queda solo como alternativa en «Avanzado»). Escrituras apagadas.',
    owner: 'enric',
    auto: true,
    link: { href: `${AJ}/conexion`, label: 'Conexión' },
    eval: (f) =>
      f.authMode === 'sim'
        ? { status: 'simulado', detail: ['Modo simulado: la credencial es «SIM». El día de la cuenta real se crea el cliente OAuth de Google Ads y se pulsa «Conectar con Google».'] }
        : f.connectionKind === 'oauth'
          ? { status: 'ok', detail: [`Conectado con Google como ${f.oauthEmail ?? 'el correo conectado'} (permiso guardado cifrado).`, f.switches.writesEnabled ? 'Ojo: las escrituras están encendidas (cada cambio sigue necesitando la confirmación de una persona).' : 'Escrituras apagadas.'] }
          : f.authMode === 'service_account' && f.hasCredentials
            ? { status: 'ok', detail: ['Conectado con la clave JSON de una cuenta de servicio (alternativa de «Avanzado»).', f.switches.writesEnabled ? 'Ojo: las escrituras están encendidas.' : 'Escrituras apagadas.'] }
            : { status: 'pendiente', detail: ['Sin conexión: crea el cliente OAuth de Google Ads (guía en Ajustes → Conexión) y pulsa «Conectar con Google».'] }
  },
  {
    id: 'fichas',
    phase: 'antes',
    n: '3',
    title: 'Fichas de los clientes: cliente vinculado, gestor de Google Ads, CPL máximo y correos de la agencia',
    accept: 'Cada cuenta seguida con su cliente, el responsable del servicio de Google Ads y un CPL máximo (acordado o provisional); dominios o correos de la agencia en Ajustes.',
    owner: 'enric',
    auto: true,
    link: { href: `${AJ}/cuentas`, label: 'Completar las fichas' },
    eval: (f) => {
      if (!f.tracked.length) return { status: 'pendiente', detail: ['Aún no se sigue ninguna cuenta.'] };
      const noClient = f.tracked.filter((a) => !a.hasClient).map((a) => a.name);
      const noGestor = f.tracked.filter((a) => a.hasGestor === false).map((a) => a.name);
      const noCpl = f.tracked.filter((a) => !a.hasCpl).map((a) => a.name);
      const agency = f.agencyDomains + f.agencyEmails > 0;
      const detail = [
        noClient.length ? `Sin cliente vinculado: ${noClient.join(', ')}.` : 'Todas con cliente vinculado.',
        f.simulated ? 'Gestor: en simulado no hay fichas de cliente.' : noGestor.length ? `Sin gestor de Google Ads: ${noGestor.join(', ')}.` : 'Todas con gestor.',
        noCpl.length ? `Sin CPL máximo: ${noCpl.join(', ')}.` : 'Todas con CPL máximo.',
        agency ? `Agencia: ${plural(f.agencyDomains, 'dominio', 'dominios')} y ${plural(f.agencyEmails, 'correo', 'correos')} para clasificar autores.` : 'Faltan los dominios o correos de la agencia (para saber qué cambios son nuestros).'
      ];
      if (f.simulated) return { status: 'simulado', detail };
      return { status: noClient.length || noGestor.length || noCpl.length || !agency ? 'pendiente' : 'ok', detail };
    }
  },
  {
    id: 'codigos_postales',
    phase: 'antes',
    n: '3b',
    title: 'Código postal del local principal en la ficha de cada cliente (de ahí salen los festivos)',
    accept: 'La comunidad de cada cuenta sale de la ficha del cliente (el código postal del local principal; si no, su región). Sin ella, solo se descuentan los festivos nacionales.',
    owner: 'enric',
    auto: true,
    link: { href: `${AJ}/cuentas`, label: 'Completar las fichas' },
    eval: (f) => {
      if (!f.tracked.length) return { status: 'pendiente', detail: ['Aún no se sigue ninguna cuenta.'] };
      if (f.simulated) return { status: 'simulado', detail: ['Las cuentas simuladas no llevan festivos precargados.'] };
      const bad = f.tracked.filter((a) => !a.regionFromFicha);
      return bad.length
        ? { status: 'pendiente', detail: bad.map((a) => `${a.name}: ${a.region ? `comunidad «${a.region}» deducida de las campañas, no de la ficha` : 'sin comunidad (solo festivos nacionales)'}.`) }
        : { status: 'ok', detail: ['Todas las cuentas seguidas sacan la comunidad de la ficha del cliente.'] };
    }
  },
  {
    id: 'festivos',
    phase: 'antes',
    n: '3c',
    title: 'Cotejar los festivos de 2027 de la comunidad de cada cuenta con su calendario oficial',
    accept: 'Los festivos que descuenta la herramienta coinciden con los del boletín de la comunidad (y los locales que importen).',
    owner: 'enric',
    auto: false,
    link: null,
    eval: manual(['La lista sale del BOE del 13 oct 2026 y nadie la ha cotejado todavía: márcalo cuando la hayas comparado.'])
  },
  {
    id: 'eury',
    phase: 'antes',
    n: '4',
    title: 'Ficha de Eury: usuario, correo, Telegram vinculado, zona y horario reales',
    accept: 'Sin nada pendiente en «Avisos y tareas → Personas», y zona y horario comprobados con ella.',
    owner: 'enric',
    auto: false,
    link: { href: `${AJ}/avisos`, label: 'Avisos y tareas' },
    eval: (f) => ({
      status: 'pendiente',
      detail: f.people === null ? ['No se puede leer el equipo (fichas de Operaciones).'] : f.people.length ? f.people.map((p) => `${p.name}: ${p.missing.length ? p.missing.join(', ') : 'Telegram y correo listos'}.`) : ['No hay ninguna persona con ficha de equipo (aparte del dueño).']
    })
  },
  {
    id: 'interruptores',
    phase: 'antes',
    n: '5',
    title: 'Interruptores en su sitio: avisos, escrituras y pausa apagados, diagnóstico en sombra, tareas sin «automática», tope propio en 2.500',
    accept: 'Todo apagado y el tope propio en 2.500 o menos.',
    owner: 'herramienta',
    auto: true,
    link: { href: `${AJ}?vista=avisos#avisos`, label: 'Avisos' },
    eval: (f) => {
      const s = f.switches;
      const bad = [
        s.alertsEnabled && 'los avisos están encendidos',
        s.writesEnabled && 'las escrituras están encendidas',
        s.negativesEnabled && 'las negativas con un clic están encendidas',
        s.pauseEnabled && 'la pausa de emergencia está encendida',
        s.diagnosisEnabled && 'el hallazgo «caída de leads con su porqué» está encendido (debería ir en sombra)',
        s.autoTasks > 0 && `${plural(s.autoTasks, 'tipo de aviso crea', 'tipos de aviso crean')} tareas automáticas`,
        s.opsBudget > 2500 && `el tope propio está en ${formatEs(s.opsBudget)}`
      ].filter((x): x is string => Boolean(x));
      if (!bad.length) return { status: 'ok', detail: ['Avisos, escrituras, negativas y pausa apagados; diagnóstico en sombra; ninguna tarea automática; tope propio en ' + formatEs(s.opsBudget) + '.'] };
      // Fable D4: pasado el día 0 (repetición real hecha), encender cosas es lo previsto; lo vigila «Cuándo se enciende cada cosa».
      if (f.calibration?.mode === 'real' && !f.simulated) return { status: 'ok', detail: [`Pasado el día 0 (repetición real hecha): ${bad.join('; ')}.`, 'Cada cosa encendida se comprueba en «Cuándo se enciende cada cosa».'] };
      return { status: 'revisar', detail: bad.map((x) => `Ojo: ${x}.`) };
    }
  },
  { id: 'copia', phase: 'antes', n: '6', title: 'Copia de seguridad del día comprobada (y la externa, si ya existe)', accept: 'Se ha abierto y restaurado una copia de hoy.', owner: 'enric', auto: false, link: null, eval: manual(['La herramienta no ve las copias del servidor: márcalo cuando lo hayas comprobado.']) },
  {
    id: 'dos_cuentas',
    phase: 'antes',
    n: '7',
    title: 'Elegir las dos primeras cuentas: una de Búsqueda con 30-60 leads al mes y una con PMax',
    accept: 'Solo dos cuentas seguidas el primer día (mejor si una usa número de desvío y la otra no).',
    owner: 'enric',
    auto: true,
    link: { href: `${AJ}#conexion`, label: 'Cuentas' },
    eval: (f) =>
      f.simulated
        ? { status: 'simulado', detail: [`En simulado se siguen ${f.accounts.tracked} cuentas inventadas.`] }
        : f.accounts.tracked === 0
          ? { status: 'pendiente', detail: ['Aún no se sigue ninguna cuenta.'] }
          : f.accounts.tracked <= 2
            ? { status: 'ok', detail: [`${plural(f.accounts.tracked, 'cuenta seguida', 'cuentas seguidas')}.`] }
            : f.calibration?.mode === 'real'
              ? { status: 'ok', detail: [`Ampliado a ${f.accounts.tracked} cuentas tras la repetición real (lo vigilan los pasos de los días 3 a 7).`] }
              : { status: 'revisar', detail: [`Se siguen ${f.accounts.tracked} cuentas: el primer día, solo dos.`] }
  },
  {
    id: 'base_url',
    phase: 'antes',
    n: '8',
    title: 'Dirección pública de la herramienta (BASE_URL) para los enlaces de los avisos y las tareas',
    accept: 'Una dirección https: los avisos llevan el enlace directo al hallazgo.',
    owner: 'enric',
    auto: true,
    link: null,
    eval: (f) => (f.baseUrlHost ? { status: 'ok', detail: [`Configurada: ${f.baseUrlHost}.`] } : { status: 'pendiente', detail: ['Sin BASE_URL: los avisos salen sin enlace al hallazgo. Se pone en el .env del servidor.'] })
  },
  {
    id: 'purgas',
    phase: 'antes',
    n: '9',
    title: 'Purgas semanales de políticas por grupo y día (180 días) y de entregas de avisos (400 días)',
    accept: 'Apagadas hasta que Enric dé el OK: borran filas. Sin ellas no se pierde nada; solo crecen esas dos tablas.',
    owner: 'enric',
    auto: true,
    link: null,
    eval: (f) =>
      f.purge.enabled
        ? { status: 'ok', detail: [`Encendidas${f.purge.by ? ` por ${f.purge.by}` : ''}${f.purge.at ? ` el ${f.purge.at.slice(0, 10).split('-').reverse().join('/')}` : ''}. Nunca borran entregas pendientes ni de hallazgos abiertos.`] }
        : { status: 'pendiente', detail: ['Apagadas: pendiente del OK de Enric. La limpieza semanal se las salta (no borra nada).', 'Con el OK, se encienden aquí; se pueden volver a apagar cuando se quiera.'] }
  },
  // --- Día 0 ---
  {
    id: 'hora_conexion',
    phase: 'dia0',
    n: '0',
    title: 'Conectar entre las 09:30 y las 10:30 (el cupo de Google se acaba de reiniciar)',
    accept: 'Se empieza en esa franja, con el día entero de cupo por delante.',
    owner: 'enric_claude',
    auto: false,
    link: null,
    eval: manual(['El cupo diario de Google se reinicia a medianoche del Pacífico (las 09:00 en España).'])
  },
  {
    id: 'probar',
    phase: 'dia0',
    n: '1',
    title: '«Conectar con Google», elegir las cuentas y «Probar conexión»',
    accept: 'Sin error y con la conexión de ahora. Si lo hay, el mensaje dice si es el permiso, la MCC, el nivel de acceso (o el token) o el proyecto.',
    owner: 'enric_claude',
    auto: true,
    link: { href: `${AJ}/conexion`, label: 'Conexión' },
    eval: (f) => {
      if (!f.lastTest) return { status: 'pendiente', detail: ['Aún no se ha probado la conexión.'] };
      const d = [`${f.lastTest.ok ? 'Bien' : 'Error'}: ${f.lastTest.message}`];
      if (!f.lastTest.ok) return { status: 'revisar', detail: d };
      // Fable D4: una prueba del simulado no vale tras pegar la clave real (ni una sin modo guardado).
      const mode = f.simulated ? 'sim' : f.connectionKind === 'oauth' ? 'oauth' : 'service_account';
      if (f.lastTest.mode !== mode) return { status: 'pendiente', detail: [...d, 'Esa prueba es de otra credencial (o de antes de guardarse con cuál se hizo): vuelve a «Probar conexión».'] };
      return { status: f.simulated ? 'simulado' : 'ok', detail: d };
    }
  },
  {
    id: 'descubrir',
    phase: 'dia0',
    n: '2',
    title: 'Descubrir las cuentas que ve el correo y elegir las de los clientes',
    accept: 'Aparecen las que ve el correo conectado (de todas sus MCC y las sueltas), cada una con su MCC de acceso; se eligen las de los clientes con «Guardar conexión»; moneda y zona horaria en todas.',
    owner: 'herramienta',
    auto: true,
    link: { href: `${AJ}/conexion`, label: 'Elegir cuentas' },
    eval: (f) => {
      if (!f.accounts.total) return { status: 'pendiente', detail: [f.connectionKind === 'oauth' ? 'Aún no se ha elegido ninguna cuenta (Ajustes → Conexión → Elegir cuentas).' : 'Aún no hay cuentas descargadas de la MCC.'] };
      const d = [`${plural(f.accounts.total, 'cuenta', 'cuentas')} de la MCC, ${f.accounts.tracked} seguida${f.accounts.tracked === 1 ? '' : 's'}.`, f.accounts.missingCurrencyOrTz ? `${plural(f.accounts.missingCurrencyOrTz, 'cuenta', 'cuentas')} sin moneda o sin zona horaria.` : 'Todas con moneda y zona horaria.'];
      return { status: f.accounts.missingCurrencyOrTz ? 'revisar' : f.simulated ? 'simulado' : 'ok', detail: d };
    }
  },
  {
    id: 'sonda',
    phase: 'dia0',
    n: '3',
    title: 'Sonda contra las dos cuentas (Búsqueda y PMax)',
    accept: 'Consultas críticas: todas pasan. Aisladas: anotar cuáles fallan y qué dejan sin comprobar. Si falla una crítica, parar aquí.',
    owner: 'enric_claude',
    auto: true,
    link: { href: `${AJ}?vista=avanzado#sonda`, label: 'Sonda' },
    eval: (f) => {
      const c = f.compat;
      if (!c) return { status: 'pendiente', detail: ['La sonda aún no se ha pasado.'] };
      if (c.inProgress) return { status: 'pendiente', detail: ['La sonda está en marcha: recarga en un par de minutos.'] };
      const d = [
        `Críticas: ${c.critical - c.criticalFailed.length} de ${c.critical} pasan${c.criticalFailed.length ? ` (fallan: ${c.criticalFailed.join(', ')})` : ''}.`,
        c.failed.length ? `Aisladas que fallan: ${c.failed.join(', ')}.` : 'Ninguna aislada falla.',
        c.passedNoRows ? `${plural(c.passedNoRows, 'consulta pasa', 'consultas pasan')} sin filas: su traductor no está probado con datos.` : 'Todas las que pasan trajeron filas.',
        `Variante de las fechas de campaña: ${c.datesVariant ?? 'ninguna'}.`,
        c.complete ? '' : 'Quedó incompleta (cupo o tiempo): vuelve a pasarla.'
      ].filter(Boolean);
      if (c.criticalFailed.length) return { status: 'revisar', detail: ['PARA AQUÍ: falla una consulta crítica.', ...d] };
      if (!c.complete) return { status: 'revisar', detail: d };
      return { status: c.mode === 'sim' || f.simulated ? 'simulado' : 'ok', detail: d };
    }
  },
  {
    id: 'primera_pasada',
    phase: 'dia0',
    n: '4',
    title: 'Seguir solo las dos cuentas y esperar la primera pasada',
    accept: 'Estructura y métricas descargadas en las cuentas seguidas; mismo número de campañas activas y presupuestos que en Google Ads (esto último, a ojo).',
    owner: 'enric_claude',
    auto: true,
    link: { href: '/dashboard/operaciones/salud', label: 'Salud' },
    eval: (f) => {
      if (!f.accounts.tracked) return { status: 'pendiente', detail: ['Aún no se sigue ninguna cuenta.'] };
      const d = [`Estructura descargada en ${f.firstPass.withStructure} de ${f.accounts.tracked}; métricas en ${f.firstPass.withMetrics} de ${f.accounts.tracked}.`, 'Compara a ojo las campañas activas y los presupuestos con Google Ads.'];
      if (f.firstPass.withStructure < f.accounts.tracked || f.firstPass.withMetrics < f.accounts.tracked) return { status: 'pendiente', detail: d };
      return { status: f.simulated ? 'simulado' : 'ok', detail: d };
    }
  },
  { id: 'comparar', phase: 'dia0', n: '5', title: 'Comparar 7 días de coste, clics y conversiones por campaña con Google Ads', accept: 'Coste y clics ±1 %; conversiones ±2 % (por la atribución tardía).', owner: 'enric_claude', auto: false, link: null, eval: manual(['Se compara a mano en la ficha de cada cuenta frente a Google Ads.']) },
  {
    id: 'cupo_primera',
    phase: 'dia0',
    n: '6',
    title: 'Uso del cupo por tipo de trabajo tras la primera pasada',
    accept: `Primera pasada: menos de ${FIRST_PASS_MAX_PER_ACCOUNT} operaciones por cuenta, sin el histórico [criterio sin medir].`,
    owner: 'enric_claude',
    auto: true,
    link: { href: `${AJ}?vista=descarga#conexion`, label: 'Cupo' },
    eval: (f) => {
      const u = f.usage;
      const d = [`Hoy (día del Pacífico): ${formatEs(u.todayOps)} operaciones en total${u.todayTop.length ? ` · ${u.todayTop.map((t) => `${t.label} ${t.n}`).join(', ')}` : ''}.`];
      if (!f.accounts.tracked || !u.todayRegimeOps) return { status: 'pendiente', detail: [...d, 'Aún no hay operaciones de vigilancia ni del día (sin contar histórico ni sonda).'] };
      const per = u.todayRegimeOps / f.accounts.tracked;
      const extra = u.todayOps - u.todayRegimeOps;
      d.push(`Sin histórico ni sonda: ${formatEs(u.todayRegimeOps)}, unas ${Math.round(per)} por cuenta seguida${extra > 0 ? ` (más ${formatEs(extra)} de histórico y sonda, que no cuentan aquí)` : ''}.`);
      return { status: f.simulated ? 'simulado' : per <= FIRST_PASS_MAX_PER_ACCOUNT ? 'ok' : 'revisar', detail: d };
    }
  },
  {
    id: 'historico',
    phase: 'dia0',
    n: '7',
    title: 'Histórico de 180 días',
    accept: 'Completo en menos de una hora; el resto (hasta 37 meses) sigue en segundo plano.',
    owner: 'herramienta',
    auto: false,
    link: { href: `${AJ}?vista=descarga#conexion`, label: 'Cupo' },
    eval: (f) => ({ status: 'pendiente', detail: [f.historyPending ? `${plural(f.historyPending, 'cuenta seguida tiene', 'cuentas seguidas tienen')} histórico antiguo por bajar (normal: va en segundo plano).` : 'Histórico completo en todas las cuentas seguidas.', 'Marca este paso cuando la ficha de cada cuenta enseñe sus 180 días.'] })
  },
  // --- Días 1 a 3 ---
  {
    id: 'coste_24h',
    phase: 'dias1a3',
    n: '8',
    title: 'Coste en operaciones de 24 horas con las cuentas seguidas',
    accept: `${75}-${REGIME_OK_MAX_PER_ACCOUNT} por cuenta. Más de ${REGIME_REVIEW_PER_ACCOUNT}: revisar antes de añadir cuentas [criterio sin medir].`,
    owner: 'herramienta',
    auto: true,
    link: { href: `${AJ}?vista=descarga#conexion`, label: 'Cupo' },
    eval: (f) => {
      const u = f.usage;
      if (u.yesterdayRegimeOps === null || !f.accounts.tracked) return { status: 'pendiente', detail: ['Aún no hay un día de cupo completo con cuentas seguidas.'] };
      const per = u.yesterdayRegimeOps / f.accounts.tracked;
      const extra = (u.yesterdayOps ?? u.yesterdayRegimeOps) - u.yesterdayRegimeOps;
      const d = [`Ayer, sin histórico ni sonda: ${formatEs(u.yesterdayRegimeOps)} operaciones, unas ${Math.round(per)} por cuenta seguida; proyección a 25 cuentas: ${formatEs(Math.round(per * 25))}.`];
      if (extra > 0) d.push(`Más ${formatEs(extra)} de histórico y sonda (se acaban: no cuentan para la proyección).`);
      if (f.simulated) return { status: 'simulado', detail: d };
      return { status: per > REGIME_REVIEW_PER_ACCOUNT ? 'revisar' : 'ok', detail: d };
    }
  },
  {
    id: 'cobertura',
    phase: 'dias1a3',
    n: '9',
    title: 'Cobertura: el control de la cuenta frente a la suma de campañas, 14 días',
    accept: 'Como mucho 1 día de 14 incompleto por cuenta.',
    owner: 'herramienta',
    auto: true,
    link: null,
    eval: (f) => {
      if (!f.coverage.length) return { status: 'pendiente', detail: ['Aún no hay cuentas seguidas con días descargados.'] };
      const d = f.coverage.map((c) => `${c.name}: ${c.incomplete} de ${c.days} días incompletos.`);
      const bad = f.coverage.some((c) => c.incomplete > 1 || c.days < 14);
      return { status: bad ? 'revisar' : f.simulated ? 'simulado' : 'ok', detail: d };
    }
  },
  { id: 'retraso_horario', phase: 'dias1a3', n: '10', title: 'Retraso del dato horario (una semana)', accept: 'Menos del 1 % de las horas tarda más de 2 h.', owner: 'enric_claude', auto: false, link: null, eval: manual() },
  { id: 'zona_cierre', phase: 'dias1a3', n: '11', title: 'Zona horaria y cierre del día', accept: 'El día «completo» aparece hacia las 03:00 de la cuenta; sin días duplicados.', owner: 'enric_claude', auto: false, link: null, eval: manual() },
  {
    id: 'autores',
    phase: 'dias1a3',
    n: '12',
    title: 'Autores del historial: un cambio desde la interfaz, uno desde Editor y una recomendación aplicada a mano',
    accept: 'Los tres bien clasificados. Apuntar qué devuelven `user_email` y `client_type` (solo lo confirma Google).',
    owner: 'enric_claude',
    auto: false,
    link: null,
    eval: manual()
  },
  { id: 'llamadas', phase: 'dias1a3', n: '13', title: 'Llamadas', accept: 'La cuenta con número de desvío tiene filas; la otra dice «no mide llamadas», no «bien».', owner: 'enric_claude', auto: false, link: null, eval: manual() },
  { id: 'heredadas', phase: 'dias1a3', n: '14', title: 'Acciones de conversión heredadas de la MCC', accept: 'Aparecen con su dueño y la regla de medición las evalúa.', owner: 'enric_claude', auto: false, link: null, eval: manual() },
  { id: 'auditoria', phase: 'dias1a3', n: '15', title: 'Auditoría de entrada, leída por Enric contra la cuenta', accept: 'Ningún control en «mal» que sea falso; los «sin comprobar», explicados.', owner: 'enric', auto: false, link: null, eval: manual() },
  {
    id: 'calibracion',
    phase: 'dias1a3',
    n: '16',
    title: 'Repetición de 90 días en las cuentas seguidas',
    accept: 'Menos de 1 interrupción por cuenta y mes y menos de 4 decisiones del parte por semana; si hubo una caída real conocida, la habría visto.',
    owner: 'herramienta',
    auto: true,
    link: { href: `${AJ}/previa`, label: 'Vista previa de los avisos' },
    eval: (f) => {
      const c = f.calibration;
      if (!c) return { status: 'pendiente', detail: ['Aún no se ha repetido.'] };
      const d = [`Repetida el ${c.at.slice(0, 10).split('-').reverse().join('/')} con ${plural(c.accounts, 'cuenta', 'cuentas')}: ${c.withinTarget} dentro del objetivo.`];
      if (c.mode === 'sim' || f.simulated) return { status: 'simulado', detail: [...d, 'Es la del modo simulado: hay que repetirla con las cuentas reales.'] };
      return { status: c.accounts > 0 && c.withinTarget === c.accounts ? 'ok' : 'revisar', detail: d };
    }
  },
  { id: 'silencio', phase: 'dias1a3', n: '17', title: 'El parte del dueño sale aunque no haya nada y el aviso técnico sale en sombra (cortar la descarga 3 horas a propósito)', accept: 'Llega el aviso técnico; al reanudar, se cierra solo.', owner: 'enric_claude', auto: false, link: null, eval: manual() },
  // --- Lo que solo Google confirma (revisión de la tanda 5, §6.5) ---
  { id: 'google_cuota', phase: 'dias1a3', n: '17b', title: 'Solo Google lo confirma: los valores especiales de la cuota (0,0999 y 0,9001) y los tres campos de la cuota extra', accept: 'Apuntar qué devuelve la API en la cuenta de Búsqueda; si no coinciden, avisar para simplificar.', owner: 'enric_claude', auto: false, link: null, eval: manual(['La sonda dice si la consulta pasa, no qué valores trae: hay que mirarlo en una respuesta real.']) },
  // --- Lote final (Fable §1.3 y D3): lo que faltaba del plan §4 ---
  {
    id: 'enlace_google',
    phase: 'dias1a3',
    n: '17c',
    title: 'Enlace directo a Google Ads probado con la cuenta real',
    accept: 'Desde una ficha, con OTRA cuenta abierta antes en Google Ads, el botón abre la cuenta (y la campaña) correctas.',
    owner: 'enric_claude',
    auto: true,
    link: null,
    eval: (f) =>
      f.deepLinkVerified
        ? { status: 'ok', detail: ['Probado: los botones abren la cuenta y la campaña.'] }
        : { status: 'pendiente', detail: ['Sin probar: los botones «Abrir Google Ads» llevan a la pantalla general y dicen qué número de cuenta comprobar arriba.', 'Cuando la prueba salga bien, Claude lo da por verificado en el código (lib/ads/links.ts) y este paso queda comprobado.'] }
  },
  // --- Días 3 a 7: de 2 a 25 cuentas ---
  {
    id: 'ampliar_5',
    phase: 'dias3a7',
    n: '18',
    title: 'Añadir 5 cuentas y, a las 24 h, proyectar el cupo a 25',
    accept: `Proyección (operaciones por cuenta, sin histórico ni sonda, × ${EXPAND_TARGET_ACCOUNTS}) por debajo del ${Math.round(EXPAND_MAX_SHARE * 100)} % del cupo (unas ${formatEs(Math.round(EXPLORER_OPS * EXPAND_MAX_SHARE))} con Explorer). Si no: bajar las métricas a 3 pasadas o esperar a Basic.`,
    owner: 'enric_claude',
    auto: true,
    link: { href: `${AJ}?vista=descarga#conexion`, label: 'Cupo' },
    eval: (f) => {
      const u = f.usage;
      if (!f.accounts.tracked || u.yesterdayRegimeOps === null) return { status: 'pendiente', detail: ['Aún no hay un día de cupo completo con cuentas seguidas.'] };
      const per = u.yesterdayRegimeOps / f.accounts.tracked;
      const proj = Math.round(per * EXPAND_TARGET_ACCOUNTS);
      const cap = Math.round(EXPLORER_OPS * EXPAND_MAX_SHARE);
      const d = [
        `Con ${plural(f.accounts.tracked, 'cuenta seguida', 'cuentas seguidas')}: unas ${Math.round(per)} operaciones por cuenta ayer (sin histórico ni sonda); proyección a ${EXPAND_TARGET_ACCOUNTS}: ${formatEs(proj)}. Límite para seguir: ${formatEs(cap)} [supuesto: cupo Explorer; con Basic hay más margen].`,
        'Si añadiste cuentas hoy, la cifra buena es la de mañana (la de ayer se hizo con menos cuentas).'
      ];
      if (f.simulated) return { status: 'simulado', detail: d };
      if (proj >= cap) return { status: 'revisar', detail: ['No sigas ampliando: baja las métricas a 3 pasadas o espera al nivel Basic.', ...d] };
      if (f.accounts.tracked <= 2) return { status: 'pendiente', detail: ['Aún no se han añadido las 5 cuentas: añádelas y vuelve a mirar a las 24 h.', ...d] };
      return { status: 'ok', detail: d };
    }
  },
  { id: 'ampliar_resto', phase: 'dias3a7', n: '19', title: 'Añadir el resto en dos días, por la mañana después de las 09:15', accept: 'Con el cupo recién reiniciado; el paso 18 sigue por debajo del límite tras cada tanda.', owner: 'enric_claude', auto: false, link: { href: `${AJ}#conexion`, label: 'Cuentas' }, eval: manual() },
  { id: 'carga_25', phase: 'dias3a7', n: '20', title: 'Con las 25: Hoy, Cartera y una ficha cargan en menos de 1 s, y la cola no acumula esperas', accept: 'Menos de 1 s por pantalla; ningún trabajo con más de 10 minutos de espera (Salud → Cola de trabajos).', owner: 'enric_claude', auto: false, link: { href: '/dashboard/operaciones/salud', label: 'Salud' }, eval: manual() },
  { id: 'auditoria_manual', phase: 'dias3a7', n: '21', title: 'Auditoría a mano de 3 cuentas (Enric o Eury), sin mirar la herramienta, y comparar', accept: 'La herramienta vio al menos el 80 % de lo que vio la persona.', owner: 'enric', auto: false, link: null, eval: manual() },
  // --- Dos semanas en sombra (días 3 a 17) ---
  {
    id: 'sombra_marcas',
    phase: 'sombra',
    n: '22',
    title: 'Diez minutos al día: marcar cada hallazgo de Hoy como útil o ruido (Eury desde la segunda semana) y puntuar los diagnósticos',
    accept: 'La mayoría de los hallazgos con respuesta; cada tipo necesita al menos 5 para poder juzgarlo.',
    owner: 'enric',
    auto: true,
    link: { href: '/dashboard/ads', label: 'Mi día' },
    eval: (f) => {
      if (!f.shadow) return { status: 'pendiente', detail: ['No se pueden leer las respuestas de Hoy ahora mismo.'] };
      const rows = f.shadow.filter((r) => r.n > 0);
      if (!rows.length) return { status: 'pendiente', detail: ['Aún no hay hallazgos en la ventana de utilidad.'] };
      const total = rows.reduce((s, r) => s + r.n, 0);
      const unanswered = rows.reduce((s, r) => s + r.sinRespuesta, 0);
      const d = rows.map((r) => `${r.label}: ${r.decided} de ${r.n} con respuesta${r.decided ? `, ${Math.round((r.useful / r.decided) * 100)} % útiles` : ''}${r.decided < SHADOW_MIN_DECIDED ? ' (aún pocas para juzgarlo)' : ''}.`);
      if (f.simulated) return { status: 'simulado', detail: d };
      if (unanswered * 2 > total) return { status: 'pendiente', detail: [`${unanswered} de ${total} sin respuesta: sin marcas no se sabe qué tipos se pueden encender.`, ...d] };
      return { status: 'ok', detail: d };
    }
  },
  { id: 'sombra_terminos', phase: 'sombra', n: '23', title: 'Lote de términos: Eury revisa a mano los términos de 3 cuentas', accept: 'La herramienta propone al menos el 70 % de lo que ella negativizaría y ninguna frase que bloquee una búsqueda buena.', owner: 'enric_claude', auto: false, link: null, eval: manual(['El lote no va en el parte: se revisa en Términos de cada cuenta (ficha de la cuenta → Términos).']) },
  { id: 'sombra_ia', phase: 'sombra', n: '24', title: 'Coste de IA proyectado a un mes', accept: 'Por debajo de 15 $ al mes.', owner: 'enric_claude', auto: false, link: null, eval: manual(['Se mira en el panel de IA (gasto del módulo Google Ads) y se proyecta a 30 días.']) },
  // --- Cuándo se enciende cada cosa ---
  { id: 'aviso_prueba_eury', phase: 'encendido', n: '25', title: 'Eury recibió su aviso de prueba por Telegram y por correo', accept: 'Le llegan los dos y sabe qué hacer con ellos (condición del día 10).', owner: 'enric_claude', auto: false, link: { href: `${AJ}/avisos`, label: 'Avisos y tareas' }, eval: manual() },
  { id: 'encender_tecnico', phase: 'encendido', n: '26', title: 'Día 0 · Avisos técnicos y parte del dueño', accept: 'Siempre.', owner: 'herramienta', auto: true, link: null, eval: () => ({ status: 'ok', detail: ['Encendidos siempre: no dependen de ningún interruptor (en sombra también salen).'] }) },
  {
    id: 'encender_hechos_dueno',
    phase: 'encendido',
    n: '27',
    title: 'Día 5 · Hechos al dueño: la cuenta no sirve, anuncio rechazado con gasto, página caída',
    accept: 'Cero falsos en lo que lleven en sombra (y al menos un caso con respuesta).',
    owner: 'enric',
    auto: true,
    link: { href: `${AJ}/previa`, label: 'Vista previa de los avisos' },
    eval: (f) => {
      if (!f.shadow) return { status: 'pendiente', detail: ['No se pueden leer las respuestas de Hoy ahora mismo.'] };
      const rows = shadowRows(f, FACT_KINDS);
      const noise = rows.reduce((s, r) => s + r.noise, 0);
      const decided = rows.reduce((s, r) => s + r.decided, 0);
      const d = [...rows.map((r) => `${r.label}: ${r.n} en sombra, ${r.decided} con respuesta, ${plural(r.noise, 'falsa', 'falsas')}.`), 'Antes de encender: en «Avisos y tareas», deja en «Nada» todo lo que no sean estos tres (un tipo sin fila va al dueño por Telegram).'];
      const on = f.switches.alertsEnabled;
      if (f.simulated) return { status: 'simulado', detail: d };
      if (noise > 0) return { status: 'revisar', detail: [`${plural(noise, 'falsa alarma', 'falsas alarmas')} en sombra: no se cumple «cero falsos».${on ? ' Y los avisos ya están encendidos.' : ''}`, ...d] };
      if (!decided) return on ? { status: 'revisar', detail: ['Los avisos ya están encendidos sin ningún caso con respuesta en sombra.', ...d] } : { status: 'pendiente', detail: ['Aún ningún caso con respuesta: sin eso no se puede decir «cero falsos».', ...d] };
      return { status: 'ok', detail: [on ? 'Condición cumplida; los avisos están encendidos.' : 'Condición cumplida: se pueden encender (lo decide Enric).', ...d] };
    }
  },
  { id: 'encender_hechos_gestor', phase: 'encendido', n: '28', title: 'Día 10 · Los mismos hechos al gestor de cada cuenta', accept: 'Reparto por gestor desplegado y Eury ha recibido su prueba (paso 25).', owner: 'enric_claude', auto: false, link: { href: `${AJ}/avisos`, label: 'Avisos y tareas' }, eval: manual() },
  {
    id: 'encender_parte_eury',
    phase: 'encendido',
    n: '29',
    title: 'Día 17 · Parte de la mañana a Eury: ritmo, pausado que aportaba, cambio ajeno y término que se come el gasto',
    accept: `Al menos el ${Math.round(PARTE_USEFUL_MIN * 100)} % marcados útiles en sombra. Un tipo por debajo del ${Math.round(PARTE_KIND_FLOOR * 100)} % no entra: se recalibra.`,
    owner: 'enric',
    auto: true,
    link: { href: `${AJ}/previa`, label: 'Vista previa de los avisos' },
    eval: (f) => {
      if (!f.shadow) return { status: 'pendiente', detail: ['No se pueden leer las respuestas de Hoy ahora mismo.'] };
      const rows = shadowRows(f, PARTE_KINDS);
      const decided = rows.reduce((s, r) => s + r.decided, 0);
      const useful = rows.reduce((s, r) => s + r.useful, 0);
      const out = rows.filter((r) => r.decided >= SHADOW_MIN_DECIDED && r.useful / r.decided < PARTE_KIND_FLOOR).map((r) => r.label);
      const d = rows.map((r) => `${r.label}: ${r.decided} con respuesta${r.decided ? `, ${Math.round((r.useful / r.decided) * 100)} % útiles` : ''}.`);
      if (out.length) d.push(`No entran (se recalibran antes): ${out.join(', ')}.`);
      d.push(`${OUTSIDE_PARTE_KINDS.map(kindLabel).join(', ')}: no va en el parte; se revisa en Términos de cada cuenta.`);
      if (f.simulated) return { status: 'simulado', detail: d };
      if (decided < SHADOW_MIN_DECIDED) return { status: 'pendiente', detail: [`Solo ${plural(decided, 'respuesta', 'respuestas')} entre los cuatro tipos: aún no se puede juzgar.`, ...d] };
      const rate = useful / decided;
      if (rate < PARTE_USEFUL_MIN) return { status: 'revisar', detail: [`${Math.round(rate * 100)} % útiles: por debajo del ${Math.round(PARTE_USEFUL_MIN * 100)} %.`, ...d] };
      return { status: 'ok', detail: [`${Math.round(rate * 100)} % útiles: se cumple la condición (lo enciende una persona).`, ...d] };
    }
  },
  {
    id: 'encender_tareas_aprobacion',
    phase: 'encendido',
    n: '30',
    title: 'Día 17 · Tareas «con aprobación» para los tres hechos',
    accept: 'Reparto guardado para los tres hechos y todas las cuentas seguidas con gestor.',
    owner: 'enric_claude',
    auto: true,
    link: { href: `${AJ}/avisos`, label: 'Avisos y tareas' },
    eval: (f) => {
      if (!f.routing) return { status: 'pendiente', detail: ['No se puede leer el reparto de «Avisos y tareas» ahora mismo.'] };
      const r = f.routing;
      const noRoute = FACT_KINDS.filter((k) => !r.routedKinds.includes(k)).map(kindLabel);
      const noGestor = f.tracked.filter((a) => a.hasGestor === false).map((a) => a.name);
      const on = FACT_KINDS.filter((k) => (r.taskModes[k] ?? 'no') !== 'no').map(kindLabel);
      const d = [
        noRoute.length ? `Sin reparto guardado: ${noRoute.join(', ')}.` : 'Reparto guardado para los tres hechos.',
        f.simulated ? 'Gestor: en simulado no hay fichas de cliente.' : !f.tracked.length ? 'Aún no se sigue ninguna cuenta.' : noGestor.length ? `Sin gestor: ${noGestor.join(', ')}.` : 'Todas las cuentas seguidas con gestor.',
        on.length ? `Ya crean tarea: ${on.join(', ')}.` : 'Ninguno de los tres crea tarea todavía.'
      ];
      if (f.simulated) return { status: 'simulado', detail: d };
      const met = !noRoute.length && !noGestor.length && f.tracked.length > 0;
      if (!met) return { status: on.length ? 'revisar' : 'pendiente', detail: on.length ? ['Ya hay tareas encendidas sin cumplir la condición.', ...d] : d };
      return { status: 'ok', detail: d };
    }
  },
  { id: 'encender_ceros', phase: 'encendido', n: '31', title: 'Semana 4 · Ceros estadísticos (medición rota, lead que no llega, llamadas) como interrupción', accept: 'En la repetición, como mucho 1 falsa por cuenta y trimestre. La «sospecha» va al parte, no interrumpe.', owner: 'enric_claude', auto: false, link: { href: `${AJ}/previa`, label: 'Vista previa de los avisos' }, eval: manual() },
  { id: 'encender_parada', phase: 'encendido', n: '32', title: 'Semana 4 · Parada y gasto desbocado como interrupción', accept: 'Repetición por debajo de 1 al mes por cuenta. Hasta entonces, al parte.', owner: 'enric_claude', auto: false, link: { href: `${AJ}/previa`, label: 'Vista previa de los avisos' }, eval: manual() },
  { id: 'encender_diagnostico', phase: 'encendido', n: '33', title: 'Semana 5 · Caída de leads con su porqué', accept: 'La calibración dice «listo para encender» y al menos 15 diagnósticos puntuados con el 60 % «acertado».', owner: 'enric_claude', auto: false, link: { href: `${AJ}?vista=calidad#calibracion`, label: 'Calibración' }, eval: gateManual((f) => f.switches.diagnosisEnabled, 'el hallazgo «caída de leads con su porqué»') },
  { id: 'encender_tareas_auto', phase: 'encendido', n: '34', title: 'Semana 6 · Tareas automáticas en los tres hechos', accept: 'Cuatro semanas con al menos el 90 % de las propuestas aprobadas sin cambios.', owner: 'enric_claude', auto: false, link: { href: `${AJ}/avisos`, label: 'Avisos y tareas' }, eval: gateManual((f) => f.switches.autoTasks > 0, 'hay tareas automáticas') },
  { id: 'encender_negativas', phase: 'encendido', n: '35', title: 'Aparte · Negativas con un clic', accept: 'Prueba de punta a punta en una cuenta de la agencia: una sola lista, una sola negativa, deshacer la quita, el doble clic no duplica.', owner: 'enric_claude', auto: false, link: { href: `${AJ}?vista=avanzado#escrituras`, label: 'Escrituras' }, eval: gateManual((f) => f.switches.negativesEnabled, 'las negativas con un clic') },
  // 30 nov 2026: la herramienta ya no pausa sola: solo PROPONE y una persona confirma en el panel (coste aceptado: una
  // página caída de madrugada sigue gastando hasta que alguien confirme).
  { id: 'encender_pausa', phase: 'encendido', n: '36', title: 'Aparte · Propuestas de pausa de emergencia (la herramienta propone, una persona confirma)', accept: 'Dos semanas comprobando páginas sin una sola «caída» falsa, y la prueba del cortafuegos (403 al robot) sin propuesta. La herramienta nunca pausa sola: avisa con un enlace y una persona confirma en el panel. Decide Enric.', owner: 'enric', auto: false, link: { href: `${AJ}?vista=avanzado#escrituras`, label: 'Escrituras' }, eval: gateManual((f) => f.switches.pauseEnabled, 'las propuestas de pausa de emergencia') }
];

/** Ids de los pasos que se marcan a mano (los demás los calcula la herramienta). */
export const MANUAL_STEP_IDS: string[] = DEFS.filter((d) => !d.auto).map((d) => d.id);
export const ALL_STEP_IDS: string[] = DEFS.map((d) => d.id);

/**
 * Los pasos con su estado. Un paso automático se calcula siempre (una marca no lo tapa); uno manual está «hecho» si una
 * persona lo marcó y «pendiente» si no (con el detalle que la herramienta pueda dar).
 */
export function dayZeroSteps(f: DayZeroFacts): DayZeroStep[] {
  return DEFS.map(({ eval: ev, ...d }) => {
    const r = ev ? ev(f) : { status: 'pendiente' as StepStatus, detail: [] };
    const mark = f.marks[d.id] ?? null;
    if (!d.auto && mark) return { ...d, status: 'hecho', detail: r.detail, mark };
    return { ...d, status: r.status, detail: r.detail, mark: d.auto ? null : mark };
  });
}

export type DayZeroSummary = { total: number; ok: number; pending: number; review: number; simulated: number; enricPending: DayZeroStep[]; blocking: DayZeroStep | null };

/** Recuento y lo que bloquea: el primer paso «revisar» del día 0 (si la sonda falla una crítica, se para ahí). */
export function dayZeroSummary(steps: DayZeroStep[]): DayZeroSummary {
  const done = (s: DayZeroStep) => s.status === 'ok' || s.status === 'hecho';
  return {
    total: steps.length,
    ok: steps.filter(done).length,
    pending: steps.filter((s) => s.status === 'pendiente').length,
    review: steps.filter((s) => s.status === 'revisar').length,
    simulated: steps.filter((s) => s.status === 'simulado').length,
    enricPending: steps.filter((s) => s.owner === 'enric' && !done(s)),
    blocking: steps.find((s) => s.phase === 'dia0' && s.status === 'revisar') ?? null
  };
}
