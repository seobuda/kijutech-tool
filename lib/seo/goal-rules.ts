// SEO · reglas PURAS de los pasos de objetivos (agencia, fase 4 / bloque H, 11 dic 2026). Sin IA a propósito (directiva
// de optimización de IA: agrupar y enlazar son problemas de código): la estructura (transaccional e informativa, pilares
// y satélites) sale de la intención de cada búsqueda y de sus palabras en común; el enlazado, de la estructura.

export type KwIdea = { keyword: string; volume: number | null; intent?: string | null };
export type Pillar = { keyword: string; volume: number; satellites: { keyword: string; volume: number }[] };
export type Structure = { pillars: Pillar[]; informational: { keyword: string; volume: number }[] };

const INFO_RE = /\b(qu[eé]|c[oó]mo|cu[aá]nto|cu[aá]ndo|por qu[eé]|d[oó]nde|gu[ií]a|ideas|consejos|tipos|ejemplos|significa|diferencia|mejores|trucos|paso a paso)\b/i;
const TRANS_RE = /\b(precio|precios|presupuesto|contratar|comprar|empresa|empresas|agencia|servicio|servicios|barato|baratos|oferta|tienda|cerca|madrid|barcelona|valencia|sevilla)\b/i;
const STOP = new Set(['de', 'la', 'el', 'en', 'y', 'a', 'los', 'las', 'para', 'por', 'con', 'un', 'una', 'del', 'al', 'que', 'como', 'qué', 'cómo', 'mi', 'tu', 'su', 'es', 'se', 'o']);

/** Intención por la propia búsqueda (si la SERP ya la dio, manda esa). */
export function intentOf(k: KwIdea): 'transaccional' | 'informativa' {
  if (k.intent === 'informacional') return 'informativa';
  if (k.intent === 'transaccional' || k.intent === 'local') return 'transaccional';
  if (INFO_RE.test(k.keyword)) return 'informativa';
  if (TRANS_RE.test(k.keyword)) return 'transaccional';
  // Búsquedas cortas sin pregunta suelen ser de servicio; las largas, de información.
  return k.keyword.trim().split(/\s+/).length <= 3 ? 'transaccional' : 'informativa';
}

export function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9ñ]+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

function overlap(a: string[], b: string[]): number {
  const sb = new Set(b);
  return a.filter((t) => sb.has(t)).length;
}

/**
 * Pilares: las búsquedas transaccionales con más volumen que no se solapan entre sí (como mucho `maxPillars`). Satélites:
 * cada búsqueda informativa va al pilar con el que comparte más palabras (si no comparte ninguna, queda suelta en
 * «informativas», que sirven de artículos generales del blog). Las transaccionales que no son pilar van como satélite
 * de su pilar más parecido (variantes del servicio).
 */
export function buildStructure(ideas: KwIdea[], maxPillars = 6): Structure {
  const clean = new Map<string, { keyword: string; volume: number; intent: 'transaccional' | 'informativa' }>();
  for (const i of ideas) {
    const kw = i.keyword.trim().toLowerCase().slice(0, 200);
    if (kw.length < 3 || clean.has(kw)) continue;
    clean.set(kw, { keyword: kw, volume: Math.max(0, Number(i.volume) || 0), intent: intentOf(i) });
  }
  const all = [...clean.values()].sort((a, b) => b.volume - a.volume || a.keyword.localeCompare(b.keyword));
  const pillars: Pillar[] = [];
  for (const k of all.filter((x) => x.intent === 'transaccional')) {
    if (pillars.length >= maxPillars) break;
    if (pillars.some((p) => overlap(tokens(p.keyword), tokens(k.keyword)) >= Math.min(tokens(k.keyword).length, 2))) continue;
    pillars.push({ keyword: k.keyword, volume: k.volume, satellites: [] });
  }
  const informational: { keyword: string; volume: number }[] = [];
  for (const k of all) {
    if (pillars.some((p) => p.keyword === k.keyword)) continue;
    let best: Pillar | null = null;
    let bestScore = 0;
    for (const p of pillars) {
      const s = overlap(tokens(p.keyword), tokens(k.keyword));
      if (s > bestScore) {
        best = p;
        bestScore = s;
      }
    }
    if (best) best.satellites.push({ keyword: k.keyword, volume: k.volume });
    else informational.push({ keyword: k.keyword, volume: k.volume });
  }
  return { pillars, informational };
}

/** Lista de artículos a escribir, en orden: los satélites informativos de cada pilar por turnos, después los sueltos. */
export function articleQueue(s: Structure): string[] {
  const queues = s.pillars.map((p) => p.satellites.filter((x) => INFO_RE.test(x.keyword) || x.keyword.split(/\s+/).length > 3).map((x) => x.keyword));
  const out: string[] = [];
  for (let i = 0; queues.some((q) => q.length > i); i++) for (const q of queues) if (q[i]) out.push(q[i]);
  return [...out, ...s.informational.map((x) => x.keyword)];
}

export function parseStructure(text: string | null | undefined): Structure | null {
  if (!text) return null;
  try {
    const o = JSON.parse(text) as Structure;
    if (!Array.isArray(o.pillars)) return null;
    return { pillars: o.pillars.filter((p) => p && typeof p.keyword === 'string').map((p) => ({ keyword: p.keyword, volume: Number(p.volume) || 0, satellites: Array.isArray(p.satellites) ? p.satellites : [] })), informational: Array.isArray(o.informational) ? o.informational : [] };
  } catch {
    return null;
  }
}

export function slugOf(s: string): string {
  return tokens(s).join('-').slice(0, 80) || 'pagina';
}

export type LinkPlan = { from: string; to: string; anchor: string }[];

/** Enlazado interno: portada → pilares; pilar ↔ sus satélites; cada satélite → 2 hermanos. */
export function linkPlan(s: Structure): LinkPlan {
  const plan: LinkPlan = [];
  for (const p of s.pillars) {
    const pUrl = `/${slugOf(p.keyword)}/`;
    plan.push({ from: '/', to: pUrl, anchor: p.keyword });
    const sats = p.satellites.map((x) => ({ kw: x.keyword, url: `/blog/${slugOf(x.keyword)}/` }));
    sats.forEach((x, i) => {
      plan.push({ from: pUrl, to: x.url, anchor: x.kw });
      plan.push({ from: x.url, to: pUrl, anchor: p.keyword });
      for (const sib of [sats[i + 1], sats[i + 2]]) if (sib) plan.push({ from: x.url, to: sib.url, anchor: sib.kw });
    });
  }
  return plan;
}

export function linkPlanText(plan: LinkPlan, max = 80): string {
  return plan
    .slice(0, max)
    .map((l) => `${l.from} → ${l.to} («${l.anchor}»)`)
    .join('\n');
}

/** Instrucciones para dar de alta la web en Search Console y Analytics (no hay API de alta: lo hace una persona). */
export function altaInstructions(domain: string | null): string {
  const d = domain ? domain.replace(/^https?:\/\//, '').replace(/\/$/, '') : 'la web';
  return [
    `Alta de ${d} en Search Console y Analytics (no hay forma de hacerlo por API: lo hace una persona).`,
    '',
    '1. Search Console → Añadir propiedad → «Dominio» → ' + d + '. Copia el registro TXT y créalo en el DNS (Cloudflare). Pulsa «Verificar».',
    '2. En Search Console → Sitemaps, envía /sitemap-index.xml (o /sitemap.xml).',
    '3. Analytics → Administrar → Crear propiedad (zona horaria Madrid, euros) → flujo web con la URL de la web. Copia el ID de medición (G-…) y ponlo en la web.',
    '4. En Analytics → Administrar → Vinculaciones de productos → Search Console, vincula la propiedad del paso 1.',
    '5. En la herramienta: Clientes → la ficha del cliente propio → Activos, asigna la propiedad de Search Console y la de Analytics al proyecto (así la métrica del objetivo la lee sola).',
    '6. Cierra esta tarea cuando esté verificada (los datos de Search Console tardan 2-3 días en aparecer).'
  ].join('\n');
}

/** Plan de linkbuilding como tareas de persona: hacia cada pilar, con tácticas concretas. */
export function linkbuildingInstructions(s: Structure, domain: string | null): string {
  const d = domain ? domain.replace(/^https?:\/\//, '').replace(/\/$/, '') : 'la web';
  const lines = s.pillars.slice(0, 6).map((p) => `- /${slugOf(p.keyword)}/ («${p.keyword}»): 2 enlaces este mes.`);
  return [
    `Plan de linkbuilding de ${d} (lo hace una persona; nada se compra sin aprobarlo).`,
    '',
    'Páginas que deben recibir enlaces:',
    ...(lines.length ? lines : ['- La portada.']),
    '',
    'Tácticas, por orden de seguridad:',
    '1. Perfiles y directorios de calidad del sector y locales (Google Business Profile, cámaras de comercio, asociaciones).',
    '2. Menciones sin enlace: busca el nombre de la marca y pide el enlace.',
    '3. Colaboraciones y artículos invitados en webs del sector (temas de los satélites).',
    '4. Nada de enlaces comprados ni redes de blogs. Si una opción cuesta dinero, pide aprobación antes.',
    '',
    'Apunta en la tarea cada enlace conseguido (URL de origen, destino y fecha) y ciérrala al terminar el mes.'
  ].join('\n');
}
