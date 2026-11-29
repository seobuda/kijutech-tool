// Módulo Google Ads · tanda 6, punto 6.3: el ensayo del día 0. La lista de comprobación del «día de la cuenta real»
// (docs/ads/PLAN-HASTA-CUENTA-REAL.md §4) convertida en pasos con su estado, para que Enric y Claude la sigan ese día en
// Ajustes sin documentos sueltos. Reglas puras (sin base de datos; se prueban en tests/ads-previa.test.ts): reciben los
// hechos ya leídos y devuelven cada paso con su estado y su detalle.
//
// Estados: «comprobado» (lo ve la herramienta), «pendiente», «revisar» (lo ve, pero algo no cuadra), «hecho a mano» (lo
// marcó una persona: solo en los pasos que la herramienta no puede ver) y «simulado» (en modo simulado se ve que
// funciona, pero con la cuenta real hay que repetirlo). Las cifras de «aceptable» del plan son criterio propuesto, no
// medidas: se dicen como tal.

import { formatEs } from '@/lib/ads/es-number';

export type StepStatus ='ok' | 'pendiente' | 'revisar' | 'hecho' | 'simulado';
export type StepOwner = 'enric' | 'enric_claude' | 'herramienta';
export type StepPhase = 'antes' | 'dia0' | 'dias1a3';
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

export const PHASE_LABEL: Record<StepPhase, string> = { antes: 'Antes (la semana anterior)', dia0: 'Día 0 (unas dos horas, Enric con Claude)', dias1a3: 'Días 1 a 3' };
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
  lastTest: { at: string; ok: boolean; message: string } | null;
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
  usage: { todayOps: number; todayTop: { label: string; n: number }[]; yesterdayOps: number | null };
  historyPending: number;
  /** Cuentas seguidas con los últimos 14 días: cuántos incompletos (sin el control de la cuenta que cuadre). */
  coverage: { name: string; incomplete: number; days: number }[];
  calibration: { at: string; mode: 'sim' | 'real'; accounts: number; withinTarget: number } | null;
  marks: Record<string, { at: string; by: string }>;
};

/** Cupo diario del nivel Explorer del token de desarrollador [supuesto, como en settings.ts]. */
export const EXPLORER_OPS = 2880;
/** Primera pasada aceptable por cuenta, sin el histórico (plan §4, paso 6) y coste en régimen (paso 8). [criterio sin medir] */
export const FIRST_PASS_MAX_PER_ACCOUNT = 60;
export const REGIME_OK_MAX_PER_ACCOUNT = 90;
export const REGIME_REVIEW_PER_ACCOUNT = 100;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Def = Omit<DayZeroStep, 'status' | 'detail' | 'mark'> & { eval?: (f: DayZeroFacts) => { status: StepStatus; detail: string[] } };

const AJ = '/dashboard/ads/ajustes';
const manual = (detail: string[] = []) => () => ({ status: 'pendiente' as StepStatus, detail });

const DEFS: Def[] = [
  // --- Antes ---
  {
    id: 'basic',
    phase: 'antes',
    n: '1',
    title: 'Acceso Basic del token de desarrollador pedido a Google',
    accept: 'Pedido. Si no ha llegado, se conecta igual, pero el paso de ampliar cuentas se queda en 5.',
    owner: 'enric',
    auto: false,
    link: null,
    eval: (f) => ({ status: 'pendiente', detail: [f.hasDeveloperToken ? 'Hay un token de desarrollador guardado (su nivel no se puede leer desde aquí).' : 'Aún no hay token de desarrollador guardado.', `Con el nivel Explorer el cupo es de unas ${formatEs(EXPLORER_OPS)} operaciones al día [supuesto]; el tope propio está en ${formatEs(f.switches.opsBudget)}.`] })
  },
  {
    id: 'credencial',
    phase: 'antes',
    n: '2',
    title: 'Cuenta de servicio de lectura en la MCC (solo lectura; la de escritura, todavía no)',
    accept: 'Clave de lectura guardada; la de escritura sin poner.',
    owner: 'enric',
    auto: true,
    link: { href: `${AJ}#conexion`, label: 'Conexión' },
    eval: (f) =>
      f.authMode === 'sim'
        ? { status: 'simulado', detail: ['Modo simulado: la credencial es «SIM». El día de la cuenta real se pega la clave JSON de la cuenta de servicio.'] }
        : f.authMode === 'service_account' && f.hasCredentials
          ? { status: 'ok', detail: ['Clave de la cuenta de servicio guardada (cifrada).', f.switches.writesEnabled ? 'Ojo: las escrituras están encendidas.' : 'Escrituras apagadas.'] }
          : { status: 'pendiente', detail: ['Sin clave de lectura.'] }
  },
  {
    id: 'fichas',
    phase: 'antes',
    n: '3',
    title: 'Fichas de los clientes: cliente vinculado, gestor de Google Ads, CPL máximo y correos de la agencia',
    accept: 'Cada cuenta seguida con su cliente, el responsable del servicio de Google Ads y un CPL máximo (acordado o provisional); dominios o correos de la agencia en Ajustes.',
    owner: 'enric',
    auto: true,
    link: { href: `${AJ}/avisos`, label: 'Avisos y tareas' },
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
    link: null,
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
    link: { href: `${AJ}#avisos`, label: 'Avisos' },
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
      return bad.length ? { status: 'revisar', detail: bad.map((x) => `Ojo: ${x}.`) } : { status: 'ok', detail: ['Avisos, escrituras, negativas y pausa apagados; diagnóstico en sombra; ninguna tarea automática; tope propio en ' + formatEs(s.opsBudget) + '.'] };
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
  // --- Día 0 ---
  {
    id: 'probar',
    phase: 'dia0',
    n: '1',
    title: 'Pegar la clave y «Probar conexión»',
    accept: 'Sin error. Si lo hay, el mensaje dice si es la clave, la MCC, el token o el proyecto.',
    owner: 'enric_claude',
    auto: true,
    link: { href: `${AJ}#conexion`, label: 'Conexión' },
    eval: (f) => {
      if (!f.lastTest) return { status: 'pendiente', detail: ['Aún no se ha probado la conexión.'] };
      const d = [`${f.lastTest.ok ? 'Bien' : 'Error'}: ${f.lastTest.message}`];
      if (!f.lastTest.ok) return { status: 'revisar', detail: d };
      return { status: f.simulated ? 'simulado' : 'ok', detail: d };
    }
  },
  {
    id: 'descubrir',
    phase: 'dia0',
    n: '2',
    title: 'Descubrir las cuentas de la MCC',
    accept: 'Aparecen las de la MCC, sin seguir; moneda y zona horaria en todas.',
    owner: 'herramienta',
    auto: true,
    link: { href: `${AJ}#conexion`, label: 'Cuentas' },
    eval: (f) => {
      if (!f.accounts.total) return { status: 'pendiente', detail: ['Aún no hay cuentas descargadas de la MCC.'] };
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
    link: { href: `${AJ}#sonda`, label: 'Sonda' },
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
    link: { href: `${AJ}#conexion`, label: 'Cupo' },
    eval: (f) => {
      const d = [`Hoy (día del Pacífico): ${formatEs(f.usage.todayOps)} operaciones${f.usage.todayTop.length ? ` · ${f.usage.todayTop.map((t) => `${t.label} ${t.n}`).join(', ')}` : ''}.`];
      if (!f.accounts.tracked || !f.usage.todayOps) return { status: 'pendiente', detail: d };
      const per = f.usage.todayOps / f.accounts.tracked;
      d.push(`Unas ${Math.round(per)} por cuenta seguida (con el histórico, si está bajando).`);
      return { status: f.simulated ? 'simulado' : per <= FIRST_PASS_MAX_PER_ACCOUNT || f.historyPending > 0 ? 'ok' : 'revisar', detail: d };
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
    link: { href: `${AJ}#conexion`, label: 'Cupo' },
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
    link: { href: `${AJ}#conexion`, label: 'Cupo' },
    eval: (f) => {
      if (f.usage.yesterdayOps === null || !f.accounts.tracked) return { status: 'pendiente', detail: ['Aún no hay un día de cupo completo con cuentas seguidas.'] };
      const per = f.usage.yesterdayOps / f.accounts.tracked;
      const d = [`Ayer: ${formatEs(f.usage.yesterdayOps)} operaciones, unas ${Math.round(per)} por cuenta seguida; proyección a 25 cuentas: ${formatEs(Math.round(per * 25))}.`];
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
  { id: 'auditoria', phase: 'dias1a3', n: '15', title: 'Auditoría de entrada, leída por Enric contra la cuenta', accept: 'Ningún control en «mal» que sea falso; los «no comprobado», explicados.', owner: 'enric', auto: false, link: null, eval: manual() },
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
  { id: 'google_cuota', phase: 'dias1a3', n: '18', title: 'Solo Google lo confirma: los valores especiales de la cuota (0,0999 y 0,9001) y los tres campos de la cuota extra', accept: 'Apuntar qué devuelve la API en la cuenta de Búsqueda; si no coinciden, avisar para simplificar.', owner: 'enric_claude', auto: false, link: null, eval: manual(['La sonda dice si la consulta pasa, no qué valores trae: hay que mirarlo en una respuesta real.']) }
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
