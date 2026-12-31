// Navegación de la herramienta: la usan la barra lateral, las migas y la paleta de comandos (⌘K).
// La visibilidad por rol aquí es solo de interfaz: cada página y acción comprueba su permiso en el servidor.
import {
  Activity,
  Globe,
  MessageCircleQuestion,
  Bug,
  Library,
  ListTodo,
  Bot,
  Brain,
  CalendarCheck,
  CalendarDays,
  Coins,
  Server,
  FileBarChart,
  ClipboardList,
  FolderKanban,
  Inbox,
  LayoutGrid,
  Mail,
  MessageCircle,
  Network,
  NotebookPen,
  PlusCircle,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Users,
  UsersRound,
  Workflow,
  Building2,
  Gauge,
  PlaneTakeoff,
  Home,
  FlaskConical,
  HeartPulse,
  Clock,
  IdCard,
  LineChart,
  Compass,
  Cog,
  Timer,
  UserRound,
  Rss,
  Megaphone,
  TrendingUp,
  FileText,
  Newspaper,
  ClipboardCheck,
  Sun,
  ListChecks,
  Briefcase,
  Search,
  GraduationCap,
  type LucideIcon
} from 'lucide-react';

export type Roles = { isAdmin: boolean; isSuperAdmin: boolean; canAccessAi: boolean; /** editor o más: puede crear y editar. */ canEdit: boolean; /** Responsable de SEO y webs, o admin (30 dic 2026). */ isSeo?: boolean };

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  keywords?: string;
  show?: (r: Roles) => boolean;
  /** Marca activo también en subrutas (p. ej. /dashboard/projects/123). */
  prefix?: boolean;
  /** Sección del módulo Operaciones a la que lleva (se marca activa en todas sus pestañas). */
  section?: SectionKey;
  /** Subentradas de un espacio: se despliegan bajo él cuando estás dentro. */
  children?: NavItem[];
  /** Muestra un número al lado (p. ej. lo que espera en Para ti). */
  badge?: 'paraTi';
  /** Otras rutas que también son de esta entrada, con sus subrutas (pantallas de detalle, direcciones antiguas). */
  also?: string[];
  /** Parámetros de la dirección que su enlace conserva mientras sigues en el espacio: 'p' (cualquier valor) o 'mio=1' (solo ese). */
  keep?: string[];
  /** Espacio: dirección que devuelve los contadores de sus subentradas. Solo se pide dentro del espacio. */
  countsUrl?: string;
  /** Subentrada: qué contador le toca. La primera que lo lleve es la prioritaria (punto del icono con la columna contraída). */
  count?: NavCount;
};

/** `key` es el nombre en la respuesta de countsUrl; `label`, lo que oye un lector de pantalla; `hot`, en color de marca. */
export type NavCount = { key: string; label: string; hot?: boolean };

export type NavGroup = { label: string; items: NavItem[] };

// El módulo Operaciones se muestra en tres secciones (las rutas siguen bajo /dashboard/operaciones para
// no romper los enlaces de Telegram y de los avisos): el día a día, el equipo y lo técnico del sistema.
export type SectionKey = 'operaciones' | 'equipo' | 'sistema';
export type TabSection = { key: SectionKey; label: string; description: string; icon: LucideIcon; tabs: NavItem[] };

// Pestañas cuya página exige admin (requirePagePermission('admin')): se ocultan al resto para no llevarles
// a una redirección. Solo visual; el guard real está en cada página.
const adminOnly = (r: Roles) => r.isAdmin;
const seoOnly = (r: Roles) => r.isAdmin || r.isSeo === true;

export const OPS_SECTIONS: TabSection[] = [
  {
    key: 'operaciones',
    label: 'Día a día',
    icon: LayoutGrid,
    description: 'El trabajo que entra y lo que espera tu decisión: notas, bandeja, encargos y correos, con datos en directo de ClickUp.',
    tabs: [
      { href: '/dashboard/operaciones', label: 'Bloc de notas', icon: NotebookPen, keywords: 'nota dictar audio' },
      { href: '/dashboard/operaciones/bandeja', label: 'Mi bandeja', icon: Inbox, keywords: 'revisiones bloqueos pendientes' },
      { href: '/dashboard/operaciones/encargos', label: 'Encargos', icon: ClipboardList, keywords: 'tareas clickup' },
      { href: '/dashboard/operaciones/nuevo', label: 'Nuevo encargo', icon: PlusCircle, keywords: 'crear tarea' },
      { href: '/dashboard/operaciones/correos', label: 'Correos', icon: Mail, keywords: 'email entrada' },
      { href: '/dashboard/operaciones/agente', label: 'Propuestas del agente', icon: Bot, keywords: 'agente propuestas aprobación autonomía acierto', show: adminOnly },
      { href: '/dashboard/operaciones/informes', label: 'Informes', icon: FileBarChart, keywords: 'informe semanal mensual parte resumen', show: adminOnly },
      { href: '/dashboard/operaciones/piloto', label: 'Métricas del agente', icon: Gauge, keywords: 'piloto métricas rendimiento agente', show: adminOnly }
    ]
  },
  {
    key: 'equipo',
    label: 'Equipo',
    icon: UsersRound,
    description: 'Las personas: tareas de hoy, jornada real, tiempos de tarea, fichas con su horario y el panel de cada uno.',
    tabs: [
      { href: '/dashboard/operaciones/equipo-hoy', label: 'Hoy', icon: CalendarCheck, keywords: 'equipo hoy tareas vencidas estado' },
      { href: '/dashboard/operaciones/jornada', label: 'Jornada', icon: Clock, keywords: 'fichaje entrada salida descansos comida horas', show: adminOnly },
      { href: '/dashboard/operaciones/tiempos', label: 'Tiempos', icon: Timer, keywords: 'tiempos tareas márgenes estimación precisión', show: adminOnly },
      { href: '/dashboard/operaciones/calendario', label: 'Calendario', icon: CalendarDays, keywords: 'festivos vacaciones ausencias días libres', show: adminOnly },
      { href: '/dashboard/operaciones/equipo', label: 'Fichas', icon: IdCard, keywords: 'equipo fichas personas horario' },
      { href: '/dashboard/operaciones/mi-panel', label: 'Mi panel', icon: UserRound, keywords: 'mi jornada mis tiempos precisión' }
    ]
  },
  {
    key: 'sistema',
    label: 'Ajustes del sistema',
    icon: Cog,
    description: 'Lo técnico: automatizaciones, salud del sistema, pruebas simuladas, bot de Telegram y conexión con ClickUp.',
    tabs: [
      { href: '/dashboard/operaciones/automatizaciones', label: 'Automatizaciones', icon: Workflow, keywords: 'avisos recordatorios resúmenes', show: adminOnly },
      { href: '/dashboard/operaciones/gasto-ia', label: 'Gasto de IA', icon: Coins, keywords: 'coste ia tokens presupuesto anthropic claude previsión', show: adminOnly },
      { href: '/dashboard/operaciones/servidor', label: 'Servidor y costes', icon: Server, keywords: 'digitalocean coste servidor memoria disco cpu factura', show: adminOnly },
      { href: '/dashboard/operaciones/salud', label: 'Salud', icon: HeartPulse, keywords: 'errores incidencias caídas colas atascadas estado', show: adminOnly },
      { href: '/dashboard/operaciones/pruebas', label: 'Pruebas', icon: FlaskConical, keywords: 'pruebas simuladas escenarios telegram simulado test kiju ia', show: adminOnly },
      { href: '/dashboard/operaciones/telegram', label: 'Telegram', icon: MessageCircle, keywords: 'bot avisos', show: adminOnly },
      { href: '/dashboard/operaciones/ajustes', label: 'Ajustes ClickUp', icon: SlidersHorizontal, keywords: 'token estados listas', show: adminOnly }
    ]
  }
];

/** Todas las pestañas del módulo (paleta de comandos y migas). */
export const OPERACIONES_TABS: NavItem[] = OPS_SECTIONS.flatMap((s) => s.tabs);

/** Pestañas que puede ver este usuario (las de admin, solo a admin). */
export function visibleTabs(tabs: NavItem[], roles: Roles): NavItem[] {
  return tabs.filter((t) => !t.show || t.show(roles));
}

/** Sección de una ruta de Operaciones: pestaña exacta o, en subrutas (detalle), la pestaña más larga que la contiene. */
export function sectionOf(pathname: string): TabSection {
  const exact = OPS_SECTIONS.find((s) => s.tabs.some((t) => t.href === pathname));
  if (exact) return exact;
  let best: { s: TabSection; len: number } | null = null;
  for (const s of OPS_SECTIONS) {
    for (const t of s.tabs) {
      if (t.href !== '/dashboard/operaciones' && pathname.startsWith(`${t.href}/`) && (!best || t.href.length > best.len)) {
        best = { s, len: t.href.length };
      }
    }
  }
  return best?.s ?? OPS_SECTIONS[0];
}

// La única columna izquierda de la herramienta (regla de Enric, 24 dic 2026): las secciones de un departamento se añaden aquí como
// `children`, nunca en un menú propio al lado. Espacios (reorganización UX, 20 nov 2026): Inicio · Para ti · Clientes · SEO · Google Ads ·
// Equipo · Conocimiento, y Ajustes aparte con lo técnico. Las rutas no cambian (los enlaces de Telegram siguen valiendo): solo
// cambia dónde aparece cada pantalla. Cada espacio despliega sus subentradas cuando estás dentro.
const canEdit = (r: Roles) => r.canEdit;

export const NAV: NavGroup[] = [
  {
    label: 'Espacios',
    items: [
      { href: '/dashboard', label: 'Inicio', icon: Home, keywords: 'inicio panel resumen hoy portada' },
      { href: '/dashboard/mis-tareas', label: 'Mis tareas', icon: ListTodo, keywords: 'tareas pendientes vencidas hoy semana mis encargos' },
      // 13 dic 2026: cabina del piloto (modelo operativo M1): aprobar con «Hazlo» y verificar lo que hizo la IA.
      { href: '/dashboard/cabina', label: 'Mi cabina', icon: PlaneTakeoff, prefix: true, keywords: 'piloto aprobar hazlo verificar tarjetas trampa feedback calibración', show: canEdit },
      {
        href: '/dashboard/para-ti',
        label: 'Para ti',
        icon: Inbox,
        keywords: 'pendiente decisión bandeja aprobar revisar urgente',
        show: adminOnly,
        badge: 'paraTi',
        children: [
          { href: '/dashboard/para-ti', label: 'Todo lo pendiente', icon: Inbox, keywords: 'bandeja única revisiones bloqueos' },
          { href: '/dashboard/operaciones/agente', label: 'Propuestas del agente', icon: Bot, keywords: 'agente aprobación autonomía' },
          { href: '/dashboard/operaciones/correos', label: 'Correos', icon: Mail, keywords: 'email entrada responder' },
          { href: '/dashboard/agentes/equipo', label: 'Dudas del equipo', icon: MessageCircle, keywords: 'dudas escaladas jefe de operaciones' },
          { href: '/dashboard/errores', label: 'Errores', icon: Bug, keywords: 'errores fallos incidencias diagnóstico mantenimiento técnico registro logs' },
          { href: '/dashboard/operaciones', label: 'Bloc de notas', icon: NotebookPen, keywords: 'nota dictar audio' }
        ]
      },
      {
        href: '/dashboard/clientes',
        label: 'Clientes',
        icon: Building2,
        prefix: true,
        keywords: 'fichas cliente contactos webs cuentas competencia semáforo alertas onboarding',
        show: canEdit,
        children: [
          { href: '/dashboard/clientes', label: 'Fichas', icon: IdCard, prefix: true, keywords: 'fichas cliente' },
          { href: '/dashboard/operaciones/encargos', label: 'Encargos', icon: ClipboardList, prefix: true, keywords: 'tareas clickup encargos' },
          { href: '/dashboard/rendimiento', label: 'Rendimiento web', icon: LineChart, keywords: 'search console analytics business profile ficha google clics sesiones llamadas métricas histórico informe mensual caídas' },
          { href: '/dashboard/estrategia', label: 'Estrategia', icon: Compass, keywords: 'objetivos planes seguimiento palabras clave salud web velocidad oportunidades señales frecuencias calendario google updates estratega' },
          { href: '/dashboard/clientes/preguntas', label: 'Banco de preguntas', icon: MessageCircleQuestion, keywords: 'preguntas cuestionario cliente onboarding briefing correo plantilla' },
          // 11 dic 2026: módulo Web (webs Astro nuevas y WordPress con el conector propio).
          { href: '/dashboard/webs', label: 'Webs gestionadas', icon: Globe, prefix: true, keywords: 'webs astro keystatic cloudflare wordpress conector elementor divi gutenberg landing dominio desarrollador web' }
        ]
      },
      // 26 dic 2026 (SEO v2): SEO es un espacio. Los apartados de un cliente son pestañas de su proyecto (projects/[id]/seo-nav.tsx).
      {
        href: '/dashboard/seo',
        label: 'SEO',
        icon: TrendingUp,
        prefix: true,
        also: ['/dashboard/projects'],
        keywords: 'seo google posiciones artículos contenidos tareas plan proyectos buscador',
        countsUrl: '/api/seo/menu',
        children: [
          { href: '/dashboard/seo', label: 'Mi día', icon: Sun, also: ['/dashboard/seo/historial'], keep: ['de'], count: { key: 'todayTasks', label: 'Mis tareas de SEO', hot: true }, keywords: 'seo hoy tareas historial hechas' },
          { href: '/dashboard/seo/clientes', label: 'Clientes', icon: Briefcase, also: ['/dashboard/projects'], keywords: 'seo proyectos seo keywords clusters prioridad' },
          { href: '/dashboard/seo/articulos', label: 'Artículos', icon: FileText, prefix: true, keywords: 'seo blog contenidos redactar calendario imágenes' },
          { href: '/dashboard/seo/novedades', label: 'Novedades', icon: Newspaper, keywords: 'seo google noticias cambios ensayos investigador' },
          { href: '/dashboard/seo/supervision', label: 'Supervisión', icon: ClipboardCheck, count: { key: 'pendingDecisions', label: 'Decisiones pendientes' }, keywords: 'seo decisiones aprobar carga', show: seoOnly },
          { href: '/dashboard/seo/ajustes', label: 'Ajustes', icon: Settings, also: ['/dashboard/seo/fuentes', '/dashboard/seo/jefe'], keywords: 'seo responsables imágenes fuentes rss jefe seo rendimiento', show: seoOnly }
        ]
      },
      // 24 dic 2026: Google Ads es un espacio como los demás. Sus secciones van aquí y en ningún otro menú; los apartados de una
      // cuenta son pestañas de la propia cuenta. Textos y rutas iguales a los de su catálogo (tests/columna-global.test.ts).
      {
        href: '/dashboard/ads',
        label: 'Google Ads',
        icon: Megaphone,
        prefix: true,
        keywords: 'google ads sem campañas anuncios ppc mcc cuentas gasto cpl cobertura descarga hoy cartera leads aprendizaje hallazgos términos planificación',
        countsUrl: '/api/ads/menu',
        children: [
          { href: '/dashboard/ads', label: 'Mi día', icon: Sun, also: ['/dashboard/ads/hallazgos'], keep: ['mio=1'], count: { key: 'todayTasks', label: 'Tareas de hoy', hot: true }, keywords: 'ads hoy tareas hallazgos' },
          { href: '/dashboard/ads/cambios', label: 'Cambios por revisar', icon: ListChecks, count: { key: 'pendingChanges', label: 'Cambios pendientes' }, keywords: 'ads actividad historial' },
          { href: '/dashboard/ads/cuentas', label: 'Todas las cuentas', icon: Briefcase, prefix: true, also: ['/dashboard/ads/cartera'], keep: ['p', 'desde', 'hasta', 'comparar=0'], count: { key: 'accounts', label: 'Cuentas' }, keywords: 'ads cartera mcc gasto cpl campañas planificación' },
          { href: '/dashboard/ads/busquedas', label: 'Búsquedas', icon: Search, keywords: 'ads términos negativas' },
          { href: '/dashboard/ads/medicion', label: 'Medición', icon: Gauge, also: ['/dashboard/ads/leads'], count: { key: 'measurementProblem', label: 'Hay cuentas que no cuentan leads o ventas', hot: true }, keywords: 'ads leads conversiones cobertura' },
          { href: '/dashboard/ads/practicar', label: 'Practicar y mi progreso', icon: GraduationCap, keywords: 'ads aprender casos formación' },
          { href: '/dashboard/ads/equipo', label: 'Equipo y avisos', icon: Users, also: ['/dashboard/ads/aprendizaje'], keywords: 'ads aprendizaje responsable', show: adminOnly },
          { href: '/dashboard/ads/alta', label: 'Añadir una cuenta', icon: PlusCircle, count: { key: 'unconfiguredAccounts', label: 'Cuentas sin dar de alta' }, keywords: 'ads alta vincular cliente', show: adminOnly },
          { href: '/dashboard/ads/ajustes', label: 'Ajustes', icon: Settings, prefix: true, keywords: 'ads conexión google descarga alertas', show: adminOnly }
        ]
      },
      {
        href: '/dashboard/equipo',
        label: 'Equipo',
        icon: UsersRound,
        prefix: true,
        keywords: 'equipo personas agentes organigrama jornada fichas hoy',
        children: [
          { href: '/dashboard/equipo', label: 'Organigrama', icon: Network, prefix: true, keywords: 'organigrama personas agentes ia actividad fotos' },
          { href: '/dashboard/operaciones/equipo-hoy', label: 'Tareas y jornada', icon: UsersRound, section: 'equipo', keywords: 'equipo hoy jornada tiempos fichas horario' },
          { href: '/dashboard/agentes', label: 'Agentes de IA', icon: Bot, prefix: true, keywords: 'agente ia telegram audio subagentes integraciones conversaciones trabajos voz instrucciones', show: adminOnly },
          { href: '/dashboard/agentes/departamentos', label: 'Departamentos', icon: Network, keywords: 'departamentos jefes bots telegram', show: adminOnly },
          { href: '/dashboard/operaciones/informes', label: 'Informes', icon: FileBarChart, keywords: 'informe semanal mensual parte resumen', show: adminOnly }
        ]
      },
      { href: '/dashboard/conocimiento', label: 'Conocimiento', icon: Library, prefix: true, keywords: 'base de conocimiento tutoriales procedimientos soluciones dudas vídeos cómo se hace ayuda' }
    ]
  },
  {
    label: 'Ajustes',
    items: [
      { href: '/dashboard/operaciones/automatizaciones', label: 'Sistema', icon: Cog, section: 'sistema', keywords: 'automatizaciones salud telegram clickup servidor pruebas gasto', show: adminOnly },
      { href: '/dashboard/usuarios', label: 'Usuarios', icon: Users, show: (r) => r.isSuperAdmin },
      { href: '/dashboard/ai/settings', label: 'IA y modelos', icon: Sparkles, prefix: true, keywords: 'prompts proveedores claves', show: (r) => r.isSuperAdmin },
      { href: '/dashboard/ai/my-keys', label: 'Mis claves de IA', icon: Bot, show: (r) => r.canAccessAi && !r.isSuperAdmin },
      { href: '/dashboard/ai/brain', label: 'Cerebro', icon: Brain, keywords: 'aprendizaje costes', show: (r) => r.isSuperAdmin },
      { href: '/dashboard/architecture', label: 'Mapa del sistema', icon: Network, keywords: 'arquitectura procesos', show: (r) => r.isSuperAdmin },
      { href: '/dashboard/seo/admin/settings', label: 'Configuración SEO', icon: SlidersHorizontal, show: (r) => r.isSuperAdmin },
    ]
  },
  {
    label: 'Cuenta',
    items: [{ href: '/dashboard/general', label: 'Mi cuenta', icon: Settings, keywords: 'perfil contraseña seguridad actividad' }]
  }
];

/** Entradas del menú de usuario (fuera de la barra para que sea corta). */
export const ACCOUNT_LINKS: NavItem[] = [
  { href: '/dashboard/general', label: 'Mi cuenta', icon: Settings },
  { href: '/dashboard/security', label: 'Seguridad', icon: Shield, keywords: 'contraseña' },
  { href: '/dashboard/activity', label: 'Actividad', icon: Activity, keywords: 'registro' }
];

/** Acciones del botón «＋ Nuevo»: crear sin tener que saber en qué sección vive cada cosa. */
export const NEW_ACTIONS: NavItem[] = [
  { href: '/dashboard/operaciones', label: 'Nota', icon: NotebookPen, keywords: 'dictar idea apunte', show: canEdit },
  { href: '/dashboard/operaciones/nuevo', label: 'Encargo', icon: ClipboardList, keywords: 'tarea clickup', show: canEdit },
  { href: '/dashboard/clientes?nuevo=1', label: 'Cliente', icon: Building2, keywords: 'ficha', show: canEdit },
  { href: '/dashboard/conocimiento/nueva', label: 'Entrada de conocimiento', icon: Library, keywords: 'tutorial procedimiento', show: adminOnly },
  { href: '/dashboard/projects/new', label: 'Proyecto SEO', icon: FolderKanban, keywords: 'seo', show: canEdit }
];

function filterItems(items: NavItem[], roles: Roles): NavItem[] {
  return items
    .filter((i) => !i.show || i.show(roles))
    .map((i) => (i.children ? { ...i, children: filterItems(i.children, roles) } : i));
}

export function visibleNav(roles: Roles): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: filterItems(g.items, roles) })).filter((g) => g.items.length);
}

export function visibleActions(roles: Roles): NavItem[] {
  return filterItems(NEW_ACTIONS, roles);
}

/** Todas las entradas (espacios y subentradas) en una lista plana: para la paleta de comandos. */
export function flatNav(groups: NavGroup[]): { item: NavItem; group: string }[] {
  return groups.flatMap((g) => g.items.flatMap((i) => [{ item: i, group: g.label }, ...(i.children ?? []).map((c) => ({ item: c, group: i.label }))]));
}

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/** Cuánto encaja una entrada con la ruta: 0 no encaja; cuanto mayor, más concreta. Una sección de Operaciones es lo menos concreto. */
function matchLength(item: NavItem, pathname: string): number {
  if (item.section) return under(pathname, '/dashboard/operaciones') && sectionOf(pathname).key === item.section ? 1 : 0;
  const href = item.href.split('?')[0];
  const own = pathname === href || (item.prefix && under(pathname, href)) ? href.length : 0;
  return Math.max(own, ...(item.also ?? []).filter((a) => under(pathname, a)).map((a) => a.length));
}

/** Subentrada activa: la que mejor encaja (la más concreta), para que «Agentes de IA» no se marque en «Organigrama». */
export function activeChild(item: NavItem, pathname: string): NavItem | null {
  let best: NavItem | null = null;
  let len = 0;
  for (const c of item.children ?? []) {
    const l = matchLength(c, pathname);
    if (l > len) [best, len] = [c, l];
  }
  return best;
}

export function isActive(item: NavItem, pathname: string): boolean {
  return matchLength(item, pathname) > 0 || activeChild(item, pathname) !== null;
}

/** aria-current de la entrada marcada: «page» solo si es esta misma página; en un detalle o una ruta asociada, «true». */
export function currentOf(item: NavItem, pathname: string): 'page' | 'true' {
  return item.href.split('?')[0] === pathname ? 'page' : 'true';
}

/** Enlace de una entrada con los parámetros que conserva (`keep`). `inside`: ya estás en su espacio; desde fuera va limpio. */
export function hrefWith(item: NavItem, search: string, inside: boolean): string {
  if (!inside || !item.keep) return item.href;
  const from = new URLSearchParams(search);
  const to = new URLSearchParams();
  for (const k of item.keep) {
    const [name, only] = k.split('=');
    const v = from.get(name);
    if (v && (only === undefined || v === only)) to.set(name, v);
  }
  const q = to.toString();
  return q ? `${item.href}?${q}` : item.href;
}

// Migas: título legible de cada tramo conocido de la ruta.
// Rediseño Ads E7: tramos de Google Ads cuyo nombre choca con el de otro módulo («rendimiento» es «Rendimiento web» fuera de Ads).
const ADS_SEGMENT_LABELS: Record<string, string> = { optimizacion: 'Optimización', rendimiento: 'Rendimiento', cambios: 'Cambios por revisar', cuentas: 'Todas las cuentas', busquedas: 'Búsquedas', medicion: 'Medición', practicar: 'Practicar y mi progreso', equipo: 'Equipo y avisos', alta: 'Añadir una cuenta', hallazgos: 'Tarea', tareas: 'Qué hacer', porque: 'Por qué cambia', campanas: 'Campañas', mes: 'Mes', informe: 'Informe', revision: 'Revisión', objetivo: 'Objetivo', tecnicas: 'Técnicas y ensayos', integraciones: 'Integraciones' };
const SEGMENT_LABELS: Record<string, string> = {
  dashboard: 'Inicio',
  operaciones: 'Día a día',
  errores: 'Errores',
  clientes: 'Clientes',
  rendimiento: 'Rendimiento web',
  webs: 'Webs gestionadas',
  estrategia: 'Estrategia',
  projects: 'Proyectos SEO',
  resumen: 'Resumen',
  ads: 'Google Ads',
  cartera: 'Cartera',
  // Google Ads: sub-pantallas de la cuenta y del módulo (solo existen en ads; ninguna clave choca con otro módulo).
  terminos: 'Términos',
  planificacion: 'Técnicas y ensayos',
  mes: 'Mes e informe',
  acuerdo: 'Acuerdo',
  porque: '¿Por qué?',
  leads: 'Leads',
  aprendizaje: 'Aprendizaje',
  objetivos: 'Objetivos',
  cuentas: 'Cuentas',
  ajustes: 'Ajustes',
  // Product Architect, piloto (decisión 8 de Enric, 1 dic 2026): los siete tramos de Ads que salían en crudo.
  datos: 'Datos',
  hallazgos: 'Hallazgos',
  avisos: 'Avisos y tareas',
  conexion: 'Conexión con Google',
  'dia-cero': 'Día de la cuenta real',
  previa: 'Vista previa',
  guia: 'Guía',
  preguntas: 'Banco de preguntas',
  // Pestañas SEO del proyecto (Hito 1 y 2).
  salud: 'Salud web',
  expediente: 'Expediente',
  palabras: 'Palabras y temas',
  posiciones: 'Posiciones',
  briefs: 'Briefs',
  ia: 'Asistentes de IA',
  autoridad: 'Autoridad',
  edit: 'Editar',
  local: 'Ficha local',
  plan: 'Arreglos',
  tareas: 'Qué hacer',
  rumbo: 'Estrategia',
  seguimiento: 'Seguimiento',
  historial: 'Historial',
  resenas: 'Reseñas',
  vivo: 'Leads y visitas',
  servicio: 'Rumbo del año',
  contenidos: 'Mapa de contenidos',
  articulos: 'Artículos',
  novedades: 'Novedades',
  supervision: 'Supervisión',
  ai: 'IA',
  settings: 'Ajustes',
  prompts: 'Prompts',
  brain: 'Cerebro',
  'my-keys': 'Mis claves',
  architecture: 'Mapa del sistema',
  usuarios: 'Usuarios',
  seo: 'SEO',
  admin: 'Administración',
  fuentes: 'Fuentes de novedades',
  jefe: 'Rendimiento del Jefe SEO',
  cards: 'Fichas SEO',
  general: 'Mi cuenta',
  'mis-tareas': 'Mis tareas',
  'para-ti': 'Para ti',
  cabina: 'Mi cabina',
  feedback: 'Feedback',
  equipo: 'Equipo',
  conocimiento: 'Conocimiento',
  nueva: 'Nueva entrada',
  ayuda: 'Ayuda y glosario',
  agentes: 'Agentes',
  departamentos: 'Departamentos',
  conversaciones: 'Conversaciones',
  trabajos: 'Trabajos',
  aprobaciones: 'Aprobaciones',
  calidad: 'Calidad',
  voz: 'Voz',
  integraciones: 'Integraciones',
  persona: 'Persona',
  agente: 'Agente',
  security: 'Seguridad',
  activity: 'Actividad',
  new: 'Nuevo',
  archived: 'Archivados',
  'keyword-research': 'Keyword research',
  clusters: 'Clusters',
  clustering: 'Clustering',
  competitors: 'Competidores',
  keywords: 'Keywords',
  onboarding: 'Onboarding',
  kickoff: 'Kickoff',
  audit: 'Radiografía',
  'content-plan': 'Plan de contenido'
};

export function breadcrumbs(pathname: string, named?: {label: string; account?: string} | null): { href: string; label: string }[] {
  const tab = OPERACIONES_TABS.find((t) => t.href === pathname);
  const parts = pathname.split('/').filter(Boolean);
  const out: { href: string; label: string }[] = [];
  let acc = '';
  for (const p of parts) {
    acc += `/${p}`;
    if (p === 'dashboard') continue;
    // El proyecto de SEO va dentro de su espacio y con el nombre del cliente.
    if (acc === '/dashboard/projects' && /^\/dashboard\/projects\/[0-9a-f-]{36}/.test(pathname)) {
      out.push({ href: '/dashboard/seo/clientes', label: 'SEO' });
      continue;
    }
    if (/^\/dashboard\/projects\/[0-9a-f-]{36}$/.test(acc)) {
      out.push({ href: `${acc}/resumen`, label: named?.account || 'Cliente' });
      continue;
    }
    if (/^\/dashboard\/projects\/[^/]+\/articulos\/[^/]+$/.test(acc)) {
      out.push({ href: acc, label: 'Artículo' });
      continue;
    }
    // El tramo «operaciones» muestra la sección (Operaciones, Equipo o Sistema) y lleva a su primera pestaña.
    if (acc === '/dashboard/operaciones') {
      const s = sectionOf(pathname);
      if (s.key !== 'operaciones') {
        out.push({ href: s.tabs[0].href, label: s.label });
        continue;
      }
    }
    const tabHit = OPERACIONES_TABS.find((t) => t.href === acc);
    const label = tabHit && acc !== '/dashboard/operaciones' ? tabHit.label : (acc.startsWith('/dashboard/ads/') ? ADS_SEGMENT_LABELS[p] : undefined) ?? SEGMENT_LABELS[p];
    if (/^\/dashboard\/ads\/(cuentas|hallazgos)\/[^/]+$/.test(acc)) {
      const account = acc.startsWith('/dashboard/ads/cuentas/');
      out.push({href:acc, label:account ? named?.account || 'Cuenta' : named?.label || 'Hallazgo'});
      continue;
    }
    // Identificadores (uuid, números): se muestran abreviados.
    out.push({ href: acc, label: label ?? (/^[0-9a-f-]{8,}$/i.test(p) || /^\d+$/.test(p) ? 'Detalle' : decodeURIComponent(p)) });
  }
  if (tab && pathname === '/dashboard/operaciones') out.push({ href: pathname, label: tab.label });
  return out;
}
