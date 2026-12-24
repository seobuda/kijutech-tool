// Una sola columna izquierda y un solo tema para toda la plataforma (regla de Enric, 24 dic 2026, CLAUDE.md). Google Ads llegó a
// tener su propia columna, su letra y un oscuro forzado: parecía otra herramienta. Aquí se impide que vuelva a pasar.
//  - Los menús de un departamento son subentradas de components/app-shell/nav.ts, nunca otra columna al lado ni en su lugar.
//  - El tema, los colores, la letra y las hojas de estilo son los comunes: app/globals.css y app/layout.tsx.
// Lee el código de app/ y components/ (sin comentarios) y, al final, pinta la columna en varias secciones. Sin base de datos.
// Cada excepción lleva su motivo y falla si sobra. Una excepción nueva la decide Enric: no se añade para que pase la prueba.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const sesion = vi.hoisted(() => ({ ruta: '/dashboard', roles: ['admin'] as string[] }));
vi.mock('next/navigation', () => ({
  usePathname: () => sesion.ruta,
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  useSelectedLayoutSegment: () => null,
  useSelectedLayoutSegments: () => []
}));
vi.mock('swr', () => {
  const useSWR = (clave: unknown) => ({
    data: clave === '/api/user/roles' ? { roles: sesion.roles, aiKeyModeAllowed: 'platform_only' } : clave === '/api/user' ? { id: 1, name: 'Persona Ficticia', email: 'persona@example.test' } : undefined,
    error: undefined, isLoading: false, isValidating: false, mutate: async () => undefined
  });
  return { default: useSWR, useSWRConfig: () => ({ mutate: async () => undefined }), mutate: async () => undefined };
});
vi.mock('@/app/(login)/actions', () => ({ signOut: async () => undefined }));

const REGLA =
  'Regla de Enric (CLAUDE.md, «una sola columna izquierda y un solo tema»): los menús de un departamento van dentro de la columna global (components/app-shell/nav.ts) y el tema es el de app/globals.css. Si crees que necesitas una excepción, pregunta a Enric antes de tocar esta prueba.';

const ROOT = process.cwd();
const GLOBALS = 'app/globals.css';
const RAIZ = 'app/layout.tsx';
const ARMAZON = 'components/app-shell/app-shell.tsx';
const LISTA = 'components/app-shell/nav-list.tsx';
const PANEL = 'app/(dashboard)/dashboard/layout.tsx';

type Archivo = { file: string; src: string };
const FUERA = new Set(['node_modules', '.next', '.git', '.claude', '.pnpm-store', 'backups', 'docs', 'codex']);
function lista(dir: string, ext: RegExp): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    if (FUERA.has(e.name)) return [];
    const f = dir ? `${dir}/${e.name}` : e.name;
    return e.isDirectory() ? lista(f, ext) : ext.test(e.name) ? [relative(ROOT, join(ROOT, f)).split(sep).join('/')] : [];
  });
}

/** Quita los comentarios sin tocar lo que va entre comillas (una dirección con «//» no es un comentario). */
function sinComentarios(s: string, css = false): string {
  let out = '';
  let comilla = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (comilla) {
      out += c;
      if (c === '\\') out += s[++i] ?? '';
      else if (c === comilla || (c === '\n' && comilla !== '`')) comilla = '';
    } else if (c === '/' && s[i + 1] === '*') {
      const fin = s.indexOf('*/', i + 2);
      i = fin < 0 ? s.length : fin + 1;
      out += ' ';
    } else if (!css && c === '/' && s[i + 1] === '/' && s[i - 1] !== ':') {
      const fin = s.indexOf('\n', i);
      i = (fin < 0 ? s.length : fin) - 1;
    } else {
      if (c === '"' || c === "'" || c === '`') comilla = c;
      out += c;
    }
  }
  return out;
}

const ARCHIVOS: Archivo[] = ['app', 'components'].flatMap((d) => lista(d, /\.(tsx?|jsx?|mjs|css)$/)).map((file) => ({ file, src: sinComentarios(readFileSync(join(ROOT, file), 'utf8'), file.endsWith('.css')) }));
const uno = (file: string) => ARCHIVOS.find((a) => a.file === file)!.src;

/** Dónde aparece lo que busca `detecta`, fuera de los archivos permitidos. */
const infracciones = (detecta: (src: string) => string[], permitidos: string[]) =>
  ARCHIVOS.filter(({ file }) => !permitidos.some((p) => (p.endsWith('/') ? file.startsWith(p) : file === p))).flatMap(({ file, src }) => detecta(src).map((h) => `${file}: ${h.replace(/\s+/g, ' ').slice(0, 160)}`));
const casos = (...res: RegExp[]) => (src: string) => res.flatMap((re) => [...src.matchAll(re)].map((m) => m[0].trim()));

// --- Detectores ----------------------------------------------------------------------------------------------------------

const temaPropio = casos(
  /color-scheme|\bcolorScheme\b|\bcolorMode\b|\bdata-theme\b|\bdataset\.theme\b|next-themes|<ThemeProvider\b/g,
  /classList\s*\.\s*(?:add|remove|toggle|replace)\([^)]*(['"`])dark\1/g,
  // La clase «dark» puesta a mano en un elemento (las variantes «dark:…» sí valen: siguen el tema elegido).
  /class(?:Name)?=(?:"(?:[^"]*\s)?dark(?:\s[^"]*)?"|\{[^}]*(['"`])(?:[^'"`]*\s)?dark(?:\s[^'"`]*)?\1)/g,
  /(?:local|session)Storage\s*\.\s*(?:setItem|removeItem)\(\s*(['"`])(?:theme|sidebar)\1/g,
  /(?:local|session)Storage(?:\.(?:theme|sidebar)|\[(['"`])(?:theme|sidebar)\1\])\s*=[^=]/g
);

const TOKENS = [...new Set([...readFileSync(join(ROOT, GLOBALS), 'utf8').matchAll(/^\s*--([a-z][\w-]*):/gm)].map((m) => m[1]))];
const NOMBRE = `--(?:${TOKENS.join('|')}|color-[\\w-]+)`;
const tokenPropio = casos(new RegExp(`(?<![\\w-])${NOMBRE}(?:['"\`]\\s*\\]?)?\\s*:`, 'g'), new RegExp(`setProperty\\(\\s*['"\`]${NOMBRE}['"\`]`, 'g'), new RegExp(`\\(${NOMBRE}\\):`, 'g'));

const letraPropia = casos(/@font-face|next\/font|font-family|\bfontFamily\b|fonts\.googleapis\.com|\bnew FontFace\b/g, /\bfont-\[(?!\d)[^\]]+\]/g);
// Fondo, texto o borde con un color fijo: es como se fuerza un oscuro (o un claro) sin tocar el tema. El velo de un diálogo (hasta bg-black/60) sí vale.
const FIJO = String.raw`(?:\[(?:#|rgb|hsl|oklch|oklab|color-mix)[^\]]*\]|\((?:#|rgb|hsl|oklch)[^)]*\)|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}(?:\/\d+)?|(?:black|white)(?:\/(?:6[1-9]|[7-9]\d|100))?(?![\w/-]))`;
const colorFijo = casos(
  new RegExp(`(?<![\\w-])(?:[a-z0-9-]+:)*(?:bg|from|via|to|border)-${FIJO}`, 'g'),
  new RegExp(`(?<![\\w-])(?:[a-z0-9-]+:)*text-${FIJO.replace('|white', '')}`, 'g'),
  /\b(?:background|backgroundColor|color|borderColor)\s*:\s*(['"`])(?:#[0-9a-fA-F]{3,8}|(?!rgb\(0 0 0 \/ 0\.[0-6]\))(?:rgb|hsl|oklch|oklab)a?\([^'"`]*|black|white)\1/g
);
const claseColumna = casos(/\b[a-z]+-sidebar(?:-[a-z-]+)?(?:\/\d+)?\b(?=['"`\s])|var\(--(?:color-)?sidebar[\w-]*\)/g);
const armazon = casos(/<AppShell\b|createElement\(\s*AppShell\b/g);

/** Etiquetas de apertura con su final, respetando llaves y comillas («=>» dentro de una propiedad no la cierra). */
function etiquetas(src: string): { nombre: string; texto: string; fin: number }[] {
  const out: { nombre: string; texto: string; fin: number }[] = [];
  for (const m of src.matchAll(/<([A-Za-z][\w.]*)(?=[\s/>])/g)) {
    let llaves = 0;
    let comilla = '';
    for (let i = m.index + m[0].length; i < src.length && i < m.index + 6000; i++) {
      const c = src[i];
      if (comilla) {
        if (c === comilla) comilla = '';
      } else if (llaves === 0 && (c === '"' || c === "'")) comilla = c;
      else if (c === '{') llaves++;
      else if (c === '}') llaves--;
      else if (c === '>' && llaves === 0) {
        out.push({ nombre: m[1], texto: src.slice(m.index, i + 1), fin: i + 1 });
        break;
      }
    }
  }
  return out;
}

const REM: Record<string, number> = { px: 1, rem: 16, em: 16 };
/** Ancho fijo de una columna (160 a 480 px): w-60, md:w-[220px]… No cuentan min-w ni max-w. */
const anchoFijo = (t: string) =>
  [...t.matchAll(/(?<![\w-])(?:[a-z0-9-]+:)*w-(?:(\d+)(?![\w/%.])|\[(\d+(?:\.\d+)?)(px|rem|em)\])/g)].some((m) => {
    const px = m[1] ? Number(m[1]) * 4 : Number(m[2]) * REM[m[3]];
    return px >= 160 && px <= 480;
  });
const pegada = (t: string) => /(?<![\w-])(?:[a-z0-9-]+:)*(?:sticky|fixed)(?![\w-])/.test(t);
const esMenu = (nombre: string) => /^(?:nav|aside)$|(?:Nav|Menu|Sidebar|Rail|Columna)$/.test(nombre);
const PRIMERA_FIJA = /grid-cols-\[(?:minmax\(\d+(?:\.\d+)?(?:px|rem|em)?,)?(\d+(?:\.\d+)?)(px|rem|em)\)?_/;

/** Columnas de navegación hechas a mano: fijas al lado del contenido, o la primera de una rejilla. */
function columnaPropia(src: string): string[] {
  const todas = etiquetas(src);
  const out: string[] = [];
  todas.forEach((e, i) => {
    const hijo = todas[i + 1];
    // Lo que hay entre la etiqueta y la siguiente no puede ser contenido: solo espacios o una condición («{x && (»).
    const directo = hijo && /^\s*(?:\{[^<]*)?$/.test(src.slice(e.fin, hijo.fin - hijo.texto.length)) ? hijo : null;
    const conMenu = esMenu(e.nombre) || (directo !== null && esMenu(directo.nombre));
    if (anchoFijo(e.texto) && (pegada(e.texto) || conMenu)) out.push(e.texto);
    const rejilla = e.texto.match(PRIMERA_FIJA);
    if (rejilla && directo && esMenu(directo.nombre) && Number(rejilla[1]) * REM[rejilla[2]] >= 160) out.push(e.texto);
  });
  // La misma columna, con las clases sacadas a una constante.
  for (const m of src.matchAll(/=\s*(['"`])([^'"`\n]*)\1/g)) if (anchoFijo(m[2]) && pegada(m[2]) && !out.some((t) => t.includes(m[2]))) out.push(m[2]);
  return out;
}

/** Rutas de un departamento dentro del armazón: la columna no puede cambiar según dónde estés. Ayuda y Conocimiento son enlaces del menú «Ayuda». */
const casoEspecial = casos(/(['"`])\/dashboard\/(?!ayuda\b|conocimiento\b)[a-z][^'"`]*\1/g, /\b(?:adsMode|isAdsPath|compactAds)\b/g);
const importaCss = casos(/(?:import|require)\b[^;\n]*\.(?:css|scss|sass|less)['"`]/g);

const EXCEPCIONES_COLUMNA: { file: string; motivo: string }[] = [
  { file: 'app/(dashboard)/dashboard/agentes/conversaciones/page.tsx', motivo: 'lista de chats: es el contenido de la pantalla, no un menú' },
  { file: 'app/(dashboard)/dashboard/ads/_tarea/marco.tsx', motivo: 'lista de tareas con la tarea abierta al lado: es el contenido de «Qué hacer», no un menú' }
];

const EXCEPCIONES_COLOR: { file: string; solo: RegExp; motivo: string }[] = [
  { file: 'app/(login)/login.tsx', solo: /oklch\(/, motivo: 'panel de marca de la entrada, fuera de la plataforma: igual con los dos temas' },
  { file: 'components/equipo/member-avatar.tsx', solo: /oklch\(/, motivo: 'un color por persona para reconocerla: identifica, no es un tema' },
  { file: ARMAZON, solo: /to-\[oklch\(0\.6_0\.2_25\)\]/, motivo: 'degradado del logotipo' }
];

const EXCEPCIONES_CSS: { file: string; motivo: string }[] = [
  { file: 'app/(dashboard)/dashboard/architecture/architecture-map-client.tsx', motivo: 'hoja de la librería que dibuja el diagrama del Mapa (@xyflow/react): mueve y encuadra los nodos, no es un tema' }
];

// --- Pruebas -------------------------------------------------------------------------------------------------------------

describe('una sola columna y un solo tema · el código', () => {
  it('lee de verdad las pantallas', () => {
    expect(ARCHIVOS.length).toBeGreaterThan(300);
    for (const f of [GLOBALS, RAIZ, ARMAZON, PANEL]) expect(ARCHIVOS.some((a) => a.file === f), `falta ${f}`).toBe(true);
    expect(TOKENS).toEqual(expect.arrayContaining(['background', 'sidebar', 'brand', 'radius']));
  });

  it('a) la única hoja de estilos es app/globals.css', () => {
    expect(lista('', /\.(css|scss|sass|less|styl)$/), `Sobra una hoja de estilos: usa las clases y los tokens comunes. ${REGLA}`).toEqual([GLOBALS]);
    expect(infracciones(casos(/<style\b/g), []), `Estilos sueltos en una etiqueta <style>. ${REGLA}`).toEqual([]);
  });
  it('b) el tema claro u oscuro solo lo pone el armazón: ninguna sección lo fuerza ni guarda el suyo', () => {
    expect(infracciones(temaPropio, [GLOBALS, RAIZ, ARMAZON]), `Tema propio. ${REGLA}`).toEqual([]);
  });
  it('c) los colores y medidas comunes solo se definen en app/globals.css', () => {
    expect(infracciones(tokenPropio, [GLOBALS]), `Token redefinido fuera de globals.css. ${REGLA}`).toEqual([]);
  });
  it('c2) ninguna pantalla pinta fondos, bordes o textos con colores fijos: así se fuerza un tema sin nombrarlo', () => {
    const vistas = infracciones(colorFijo, [GLOBALS, RAIZ]);
    const vale = (v: string, e: (typeof EXCEPCIONES_COLOR)[number]) => v.startsWith(`${e.file}: `) && e.solo.test(v);
    expect(vistas.filter((v) => !EXCEPCIONES_COLOR.some((e) => vale(v, e))), `Color fijo: usa los tokens comunes. ${REGLA}`).toEqual([]);
    expect(EXCEPCIONES_COLOR.filter((e) => !vistas.some((v) => vale(v, e))).map((e) => e.file), 'Excepciones que ya no hacen falta: quítalas de la lista.').toEqual([]);
  });
  it('d) una sola letra para toda la plataforma', () => {
    expect(infracciones(letraPropia, [GLOBALS, RAIZ]), `Letra propia. ${REGLA}`).toEqual([]);
  });
  it('e) los colores de la columna solo se usan en la columna global', () => {
    expect(infracciones(claseColumna, [GLOBALS, 'components/app-shell/']), `Clases de la columna (…-sidebar) fuera de components/app-shell/. ${REGLA}`).toEqual([]);
  });
  it('f) el armazón se monta una sola vez, en el marco del panel', () => {
    expect(ARCHIVOS.flatMap(({ file, src }) => armazon(src).map(() => file)), `AppShell solo se pinta en ${PANEL}. ${REGLA}`).toEqual([PANEL]);
  });
  it('f2) la página «no encontrada» del panel existe y conserva la columna, también con una dirección mal escrita (sin ellas se pinta la general, sin menú)', () => {
    for (const f of ['not-found.tsx', '[...resto]/page.tsx']) expect(ARCHIVOS.some((a) => a.file === `app/(dashboard)/dashboard/${f}`), f).toBe(true);
  });
  it('g) ninguna sección tiene su propia columna de navegación', () => {
    const vistas = infracciones(columnaPropia, [ARMAZON]);
    const de = (file: string) => vistas.some((v) => v.startsWith(`${file}: `));
    expect(vistas.filter((v) => !EXCEPCIONES_COLUMNA.some((e) => v.startsWith(`${e.file}: `))), `Columna de navegación propia: lleva esas entradas a components/app-shell/nav.ts o a pestañas. ${REGLA}`).toEqual([]);
    expect(EXCEPCIONES_COLUMNA.filter((e) => !de(e.file)).map((e) => e.file), 'Excepciones que ya no hacen falta: quítalas de la lista.').toEqual([]);
  });
  it('h) la columna global no hace casos especiales por departamento ni carga estilos', () => {
    for (const f of [ARMAZON, LISTA]) expect(casoEspecial(uno(f)), `${f} nombra un departamento: la columna es igual en todos. ${REGLA}`).toEqual([]);
    const conCss = infracciones(importaCss, [RAIZ]);
    const permitida = (v: string) => EXCEPCIONES_CSS.some((e) => v.startsWith(`${e.file}: `) && /['"]@xyflow\//.test(v));
    expect(conCss.filter((v) => !permitida(v)), `Solo ${RAIZ} importa una hoja de estilos. ${REGLA}`).toEqual([]);
    expect(EXCEPCIONES_CSS.filter((e) => !conCss.some((v) => v.startsWith(`${e.file}: `))).map((e) => e.file), 'Excepciones que ya no hacen falta: quítalas de la lista.').toEqual([]);
  });
});

describe('una sola columna y un solo tema · cada regla caza de verdad', () => {
  // La columna que tenía Google Ads y la del asistente SEO antiguo, tal como estaban.
  const ADS_ANTIGUA =
    '<aside aria-label="Menú de Google Ads" className={`${styles.root} flex w-full flex-col gap-4 border-b bg-[var(--ads-bg)] md:sticky md:top-14 md:h-[calc(100dvh-3.5rem)] md:w-60 md:shrink-0 md:overflow-y-auto`}>';
  const SEO_ANTIGUA = "<div className={`w-full ${collapsed ? 'lg:w-12' : 'lg:w-[220px]'} shrink-0 lg:sticky lg:top-6 lg:self-start`}><SeoWizardNav /></div>";

  it.each([
    ['b', temaPropio, ['.x { color-scheme: dark; }', "document.documentElement.classList.add('dark')", '<div className="dark min-h-screen">', "<div className={cn('dark', x)}>", "localStorage.setItem('theme', 'dark')", "localStorage.setItem('sidebar', 'open')", '<main data-theme="ads">']],
    ['c', tokenPropio, ['.mode { --background: #111; }', "<div style={{ '--background': '#111' }}>", "<div style={{ ['--sidebar']: 'red' }}>", '<div className="[--card:#111]">', '.x { --color-loquesea: red; }', "el.style.setProperty('--brand', 'red')"]],
    ['c2', colorFijo, ['<div className="min-h-dvh bg-[#0b0b0c] text-[#e4e4e7]">', 'bg-zinc-950 text-zinc-100', 'bg-black text-white', 'md:border-neutral-800', 'bg-[rgb(11,11,12)]', "<div style={{ background: '#0b0b0c', color: '#e4e4e7' }}>", 'bg-black/95', 'bg-white/90', 'bg-blue-950']],
    ['d', letraPropia, ['@font-face { }', "import { Inter } from 'next/font/google';", '.x { font-family: Inter; }', "<p style={{ fontFamily: 'Inter' }}>", "<p className=\"font-['Inter']\">"]],
    ['e', claseColumna, ['<nav className="bg-sidebar p-2">', "cn('text-sidebar-foreground')", '<div className="border-r border-sidebar-border">', 'bg-[var(--sidebar)]']],
    ['f', armazon, ['<AppShell>', 'createElement(AppShell, null)']],
    [
      'g',
      columnaPropia,
      [
        ADS_ANTIGUA,
        SEO_ANTIGUA,
        '<aside className="hidden w-64 shrink-0 border-r lg:block">',
        '<aside className="w-60 border-r"><nav>',
        '<nav className="md:w-56">',
        '<div className="w-60 border-r"><nav aria-label="Secciones">',
        '<div className="w-56 shrink-0"><nav aria-label="Secciones">',
        '<div className="lg:grid lg:grid-cols-[14rem_1fr]"><nav aria-label="Secciones">',
        '<div className="grid md:grid-cols-[minmax(12rem,16rem)_1fr]">{abierto && (<ModuloSidebar />)}',
        "const COLUMNA = 'md:sticky md:top-0 md:w-60';"
      ]
    ],
    ['h', casoEspecial, ["const adsMode = pathname.startsWith('/dashboard/ads');", "pathname === '/dashboard/operaciones'"]],
    ['h (estilos)', importaCss, ["import estilos from './ads-shell.module.css';", "import './propia.css';"]]
  ] as [string, (s: string) => string[], string[]][])('%s) señala los ejemplos que la incumplen', (_regla, detecta, malos) => {
    for (const malo of malos) expect(detecta(sinComentarios(malo)), malo).not.toEqual([]);
  });

  it.each([
    ['b', temaPropio, ['<p className="dark:bg-card bg-muted">', "localStorage.getItem('theme')", "localStorage.setItem('borrador', x)", "el.classList.add('ring-2')"]],
    ['c', tokenPropio, ['<p className="bg-[var(--chart-2)]">', "<i style={{ color: 'var(--brand)' }}>", "<i style={{ '--tour-target': 'x' }}>"]],
    ['c2', colorFijo, ['<div className="bg-black/40">', '<p className="bg-brand text-white">', 'bg-[var(--chart-2)] text-[13px]', 'border-white/10', 'bg-black/60', "<i style={{ background: 'var(--chart-2)' }}>"]],
    ['d', letraPropia, ['<p className="font-mono font-[550]">']],
    ['e', claseColumna, ['<p className="bg-card">']],
    [
      'g',
      columnaPropia,
      [
        '<nav aria-label="Pestañas" className="flex gap-1 overflow-x-auto border-b">',
        '<aside className="space-y-4">',
        '<div className="grid lg:grid-cols-[minmax(0,1fr)_16rem]"><nav>',
        '<select className="w-40 shrink-0">',
        '<th className="sticky left-0 min-w-44">',
        '<div className="sm:grid-cols-[14rem_minmax(0,1fr)]"><dt>'
      ]
    ],
    ['h', casoEspecial, ["href: '/dashboard/ayuda'", "'/dashboard'"]]
  ] as [string, (s: string) => string[], string[]][])('%s) no señala lo que sí vale', (_regla, detecta, buenos) => {
    for (const bueno of buenos) expect(detecta(sinComentarios(bueno)), bueno).toEqual([]);
  });

  it('un comentario no cuenta, y una dirección web no es un comentario', () => {
    expect(sinComentarios("a // color-scheme\n/* <AppShell> */ 'https://x.es' b").replace(/\s+/g, ' ')).toBe("a 'https://x.es' b");
    expect(temaPropio(sinComentarios('// color-scheme: dark\n{/* data-theme */}'))).toEqual([]);
  });
});

// --- Comportamiento: la columna pintada ------------------------------------------------------------------------------------

const ID = '00000000-0000-4000-8000-000000000001';
const RUTAS = ['/dashboard', '/dashboard/ads', `/dashboard/ads/cuentas/${ID}`, `/dashboard/projects/${ID}/resumen`, '/dashboard/operaciones'];

async function pinta(ruta: string, rol: string) {
  sesion.ruta = ruta;
  sesion.roles = [rol];
  const { AppShell } = await import('@/components/app-shell/app-shell');
  const html = renderToStaticMarkup(createElement(AppShell, null, createElement('p', null, 'Contenido')));
  const columnas = html.match(/<aside\b[\s\S]*?<\/aside>/g) ?? [];
  const columna = columnas[0] ?? '';
  return {
    columnas: columnas.length,
    raiz: html.match(/<div[^>]*\bid="app-root"[^>]*>/)?.[0] ?? '',
    apertura: columna.match(/^<aside[^>]*>/)?.[0] ?? '',
    // Todo lo que no es la lista de entradas (logotipo, buscador, «Nuevo», usuario, contraer): idéntico en cualquier sección.
    marco: columna.replace(/(<nav\b[^>]*>)[\s\S]*<\/nav>/, '$1</nav>').replace(/\s(?:id|aria-controls|aria-labelledby)="[^"]*"/g, ''),
    menus: (columna.match(/<nav\b/g) ?? []).length,
    boton: (columna.match(/<button\b[^>]*>/g) ?? []).find((b) => /aria-label="(?:Contraer|Expandir|Abrir) [^"]*"/.test(b)) ?? ''
  };
}

describe('una sola columna y un solo tema · la columna pintada', () => {
  it.each(['admin', 'editor', 'viewer'])('es idéntica en Inicio, Google Ads, una cuenta, SEO y Operaciones (%s)', async (rol) => {
    const inicio = await pinta(RUTAS[0], rol);
    expect(inicio.apertura, 'no se ha encontrado la columna').toContain('class="');
    for (const ruta of RUTAS) {
      const p = await pinta(ruta, rol);
      expect(p.columnas, `${ruta}: tiene que haber una sola columna. ${REGLA}`).toBe(1);
      expect(p.menus, `${ruta}: un solo menú dentro de la columna. ${REGLA}`).toBe(1);
      expect(p.apertura, `${ruta}: la columna cambia de aspecto o de ancho. ${REGLA}`).toBe(inicio.apertura);
      expect(p.raiz, `${ruta}: el contenedor lleva clases propias de una sección. ${REGLA}`).toBe(inicio.raiz);
      expect(p.marco, `${ruta}: cambia algo de la columna que no es la lista de entradas. ${REGLA}`).toBe(inicio.marco);
      expect(p.boton, `${ruta}: falta el botón de abrir y cerrar la columna. ${REGLA}`).not.toBe('');
      expect(p.boton, `${ruta}: el botón de abrir y cerrar está escondido. ${REGLA}`).not.toMatch(/\shidden(?:=|\s|>)|\sdisabled(?:=|\s|>)/);
    }
  });
});
