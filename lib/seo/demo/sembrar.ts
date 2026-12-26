import 'server-only';

// SEO v2 · cuenta DEMO (26 dic 2026): siembra cuatro clientes inventados y sabe borrarlos. Cuenta propia (`demo-seo-v2`), dominios
// `.example` y correos `.invalid`: nada sale ni toca a un cliente real. Todo pide SEO_DEMO=1. Borrar enseña antes qué borraría.
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { sha1, simhash } from '@/lib/core/crawl-extract';
import { DEMO_SLUG, demoEnabled } from '@/lib/core/demo';
import { ensureGscPartition } from '@/lib/core/gsc';
import { textHash } from '@/lib/core/gsc-rules';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clientCompetitors, clientLocations, clients, crawlLinks, crawlPages, crawlRuns, findings, gscDaily, gscDailyTotals, gscPages, gscProperties, gscQueries, kbFeedItems, opsTeamProfiles, projectAssets, projects, roles, seoAiQuestions, seoArticles, seoContentOverlaps, seoDemand, seoDossierFacts, seoExperiments, seoLinkSuggestions, seoLocalPlaces, seoMasterPlanItems, seoMasterPlans, seoPlanItems, seoProjectSettings, seoRankChecks, seoRankKeywords, seoTasks, seoTopicQueries, seoTopics, tenants, userRoles, users } from '@/lib/db/schema';
import { advanceArticle } from '@/lib/seo/articulos/articulos';
import { seedActive, seedHistory, seedProposal, type Ctx, type Work } from '@/lib/seo/demo/estrategias';
import { localPackFor, monthlyFor, organicFor, rnd, volumeFor } from '@/lib/seo/demo/reglas';
import { buildInventory, decideOverlap, decideProposal } from '@/lib/seo/inventario/inventario';
import { matchNews } from '@/lib/seo/novedades/novedades';
import { addDays } from '@/lib/seo/tareas/rules';
import { answerTask, madridToday, syncTasks } from '@/lib/seo/tareas/tareas';

const need = () => {
  if (!demoEnabled()) throw new Error('La cuenta DEMO solo se siembra o se borra con SEO_DEMO=1');
};
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const monday = (ymd: string) => addDays(ymd, -((new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7));

type Spec = { name: string; type: string; city: string; domain: string; hours: number; trend: number; services: string[]; posts: [title: string, query: string, service: number][]; local: boolean; plan: 'aprobado' | 'propuesto' | null; strategy: 'propuesta' | 'activa' | 'historial' | null; /** Tendencia propia de algunas páginas, por orden. */ own?: { services: number[]; posts: number[] }; /** Servicios que subieron de puesto hace cuatro meses. */ rose?: number[]; empty?: boolean };
const SPECS: Spec[] = [
  {
    name: 'Clínica Dental Arrayán', type: 'Clínica dental', city: 'Zaragoza', domain: 'clinica-arrayan.example', hours: 12, trend: -0.28, local: true, plan: 'aprobado', strategy: 'propuesta',
    services: ['implantes dentales', 'ortodoncia invisible', 'blanqueamiento dental', 'endodoncia'],
    posts: [['Guía de implantes dentales', 'implantes dentales guia', 0], ['Cuánto cuesta un implante dental', 'precio implante dental', 0], ['Precio de un implante dental en 2026', 'precio implante dental', 0], ['¿Duele ponerse un implante?', 'duele un implante dental', 0], ['Ortodoncia invisible: guía completa', 'ortodoncia invisible guia', 1], ['Cuánto dura la ortodoncia invisible', 'cuanto dura ortodoncia invisible', 1], ['Blanqueamiento en casa o en clínica', 'blanqueamiento dental en casa', 2], ['Cuidados tras una endodoncia', 'cuidados despues de endodoncia', 3]]
  },
  {
    name: 'Reformas Tramontana', type: 'Reformas integrales', city: 'Girona', domain: 'reformas-tramontana.example', hours: 10, trend: 0.14, local: true, plan: 'aprobado', strategy: 'activa', own: { services: [0.3, 0.3, 0.3], posts: [-0.05, -0.05, -0.05] },
    services: ['reforma de baños', 'reforma de cocinas', 'reforma integral de pisos'],
    posts: [['Guía para reformar un baño', 'reformar baño guia', 0], ['Cuánto cuesta reformar un baño', 'cuanto cuesta reformar un baño', 0], ['Ideas para baños pequeños', 'ideas baños pequeños', 0], ['Permisos para una reforma integral', 'permisos reforma integral', 2], ['Encimeras de cocina: cuál elegir', 'encimeras de cocina', 1]]
  },
  {
    name: 'Academia Faro Norte', type: 'Academia de idiomas', city: 'Santander', domain: 'academia-faronorte.example', hours: 10, trend: 0.03, local: false, plan: 'propuesto', strategy: 'historial', rose: [0, 1],
    services: ['curso de inglés b2', 'preparación first certificate', 'clases de inglés para empresas'],
    posts: [['Cómo preparar el First en seis meses', 'preparar first certificate', 1], ['Diferencias entre B1 y B2', 'diferencia b1 b2 ingles', 0], ['Ejercicios de listening B2', 'listening b2 ejercicios', 0]]
  },
  { name: 'Fisioterapia Olmo Alto', type: 'Fisioterapia', city: 'Valladolid', domain: 'fisio-olmoalto.example', hours: 6, trend: 0, local: true, plan: null, strategy: null, services: ['fisioterapia deportiva', 'suelo pélvico'], posts: [], empty: true }
];
const PEOPLE = [
  { name: 'Jesús (DEMO)', email: 'editor@demo-seo.invalid', title: 'Especialista SEO', role: 'editor' },
  { name: 'Mayi (DEMO)', email: 'redaccion@demo-seo.invalid', title: 'Redacción', role: 'editor' },
  { name: 'Dirección (DEMO)', email: 'admin@demo-seo.invalid', title: 'Dirección', role: 'admin' }
];
const NEWS: [title: string, summary: string, kind: string, domain: 'seo' | 'seo_ext', days: number][] = [
  ['Actualización general del buscador (DEMO)', 'Noticia inventada para probar: el despliegue tarda unas dos semanas.', 'core_update', 'seo', 5],
  ['Nuevos datos estructurados para clínicas (DEMO)', 'Noticia inventada: cambia la documentación de structured data.', 'documentacion', 'seo', 9],
  ['Cambios en cómo se muestran las reseñas de la ficha (DEMO)', 'Noticia inventada sobre Google Maps y reviews.', 'novedad', 'seo_ext', 3],
  ['Los asistentes de IA citan más las guías largas (DEMO)', 'Opinión inventada del sector sobre AI Overviews y content.', 'novedad', 'seo_ext', 12]
];

export async function demoTenantId(): Promise<string | null> {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, DEMO_SLUG)).limit(1);
  return t?.id ?? null;
}

/** Siembra todo. Si la cuenta ya existe no la toca: primero se borra. `passwordHash`: para entrar en la vista previa. */
export async function seedDemo(passwordHash = 'sin-acceso', log: (s: string) => void = () => undefined): Promise<{ tenantId: string; projects: { id: string; name: string }[] }> {
  need();
  if (await demoTenantId()) throw new Error('La cuenta DEMO ya existe. Bórrala antes de volver a sembrar.');
  const today = madridToday();
  const last = addDays(today, -3);
  const [t] = await db.insert(tenants).values({ name: 'DEMO SEO v2 (datos inventados)', slug: DEMO_SLUG }).returning();
  const roleRows = await db.select().from(roles).where(inArray(roles.name, ['admin', 'editor']));
  const people: Record<string, { profile: string; user: number }> = {};
  for (const p of PEOPLE) {
    const [u] = await db.insert(users).values({ tenantId: t.id, name: p.name, email: p.email, passwordHash }).returning();
    const role = roleRows.find((r) => r.name === p.role);
    if (role) await db.insert(userRoles).values({ userId: u.id, roleId: role.id });
    const [pr] = await db.insert(opsTeamProfiles).values({ tenantId: t.id, userId: u.id, name: p.name, jobTitle: p.title }).returning();
    people[p.name] = { profile: pr.id, user: u.id };
  }
  const jesus = people[PEOPLE[0].name].profile;
  const mayi = people[PEOPLE[1].name].profile;
  for (const [title, summary, kind, domain, days] of NEWS) await db.insert(kbFeedItems).values({ tenantId: t.id, domain, sourceKey: 'demo', hash: sha1(title), title, summary, kind, url: `https://noticias-demo.example/${slug(title)}`, publishedAt: new Date(`${addDays(today, -days)}T08:00:00Z`) });
  const out: { id: string; name: string }[] = [];
  for (const s of SPECS) {
    const id = await seedClient(t.id, s, { owner: people[PEOPLE[2].name].user, editor: people[PEOPLE[0].name].user, jesus, mayi }, today, last);
    out.push({ id, name: s.name });
    log(`Sembrado ${s.name}`);
  }
  await matchNews(t.id);
  return { tenantId: t.id, projects: out };
}

async function seedClient(tenantId: string, s: Spec, who: { owner: number; editor: number; jesus: string; mayi: string }, today: string, last: string): Promise<string> {
  const web = `https://${s.domain}`;
  const [c] = await db.insert(clients).values({ tenantId, name: s.name, businessType: s.type, sector: s.type, offerings: s.services.join('\n'), area: s.city, business: `${s.type} inventada para la DEMO.` }).returning();
  const [p] = await db.insert(projects).values({ tenantId, name: `SEO ${s.name}`, clientId: c.id, domain: s.domain, location: `${s.city}, España`, createdBy: who.owner, service: 'seo', monthlyHours: s.hours.toFixed(1) }).returning();
  const [asset, gscAsset] = await db.insert(clientAssets).values([{ tenantId, clientId: c.id, kind: 'web', label: 'Web (DEMO)', value: web, isPrimary: true, access: 'si' }, { tenantId, clientId: c.id, kind: 'search_console', label: 'Search Console (DEMO)', value: `sc-domain:${s.domain}`, access: s.empty ? 'pendiente' : 'si' }]).returning();
  await db.insert(projectAssets).values([{ projectId: p.id, clientAssetId: asset.id }, { projectId: p.id, clientAssetId: gscAsset.id }]);
  await db.insert(clientLocations).values({ tenantId, clientId: c.id, name: s.name, address: 'Calle Inventada 1', city: s.city, country: 'España', isPrimary: true });
  await db.insert(seoProjectSettings).values({ projectId: p.id, tenantId, seoAssigneeId: who.jesus, articlesAssigneeId: who.mayi, imageProvider: 'simulado', updatedBy: 'DEMO' });
  await db.insert(seoDossierFacts).values([{ tenantId, projectId: p.id, field: 'servicios', value: s.services, source: 'persona', confidence: 100, status: 'confirmado', decidedBy: 'DEMO' }, { tenantId, projectId: p.id, field: 'zona', value: s.city, source: 'persona', confidence: 100, status: 'confirmado', decidedBy: 'DEMO' }]);
  if (s.empty) return p.id;

  await db.insert(clientCompetitors).values(['taller-central.example', 'expertos-cerca.example'].map((d) => ({ tenantId, clientId: c.id, name: `Competidor inventado ${d.split('.')[0]}`, website: `https://${d}` })) as (typeof clientCompetitors.$inferInsert)[]);
  if (s.local) await db.insert(seoLocalPlaces).values({ tenantId, clientId: c.id, role: 'cliente', cid: `9${Math.floor(rnd(s.name) * 1e15)}`, title: s.name, status: 'confirmada', decidedBy: 'DEMO' });

  // Páginas: portada, servicios, blog y artículos. La primera de cada servicio hace de guía.
  type Page = { url: string; title: string; h1: string; h2: string[]; words: number; queries: [string, number, number][]; to: [string, string][]; status?: number; noindex?: boolean; trend?: number; rose?: boolean };
  const svc = (i: number) => `${web}/${slug(s.services[i])}/`;
  const post = (title: string) => `${web}/blog/${slug(title)}/`;
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
  const pages: Page[] = [
    { url: `${web}/`, title: `${s.name} · ${s.type} en ${s.city}`, h1: s.name, h2: ['Servicios', 'Equipo', 'Dónde estamos'], words: 620, queries: [[s.name.toLowerCase(), 14, 1.3], [`${s.type.toLowerCase()} ${s.city.toLowerCase()}`, 22, 8.4]], to: [...s.services.map((x, i) => [svc(i), x] as [string, string]), [`${web}/blog/`, 'Blog']] },
    ...s.services.map((x, i): Page => ({ url: svc(i), title: `${cap(x)} en ${s.city} | ${s.name}`, h1: `${cap(x)} en ${s.city}`, h2: ['Precio', 'Cómo trabajamos', 'Preguntas frecuentes'], words: 480 + i * 130, trend: s.own?.services[i], rose: s.rose?.includes(i), queries: [[`${x} ${s.city.toLowerCase()}`, 18 + i * 4, 6.5 + i * 3], [x, 30, 14 + i * 3]], to: [[`${web}/`, 'Inicio'], [`${web}/contacto/`, 'Pide cita']] })),
    { url: `${web}/contacto/`, title: `Contacto | ${s.name}`, h1: 'Contacto', h2: ['Horario', 'Mapa'], words: 160, queries: [], to: [[`${web}/`, 'Inicio']] },
    { url: `${web}/blog/`, title: `Blog | ${s.name}`, h1: 'Blog', h2: s.posts.map((x) => x[0]), words: 240, queries: [], to: s.posts.map((x) => [post(x[0]), x[0]] as [string, string]) },
    ...s.posts.map(([title, query, i], n): Page => ({ url: post(title), title: `${title} | ${s.name}`, h1: title, h2: ['Lo más importante', 'Precio orientativo', 'Preguntas frecuentes'], words: 620 + Math.floor(rnd(title) * 1500), trend: s.own?.posts[n], queries: [[query, 26 - n * 2, 7 + rnd(title) * 9], [`${query} ${s.city.toLowerCase()}`, 7, 11]], to: n % 3 === 0 ? [[svc(i), s.services[i]]] : [[`${web}/blog/`, 'Volver al blog']] })),
    { url: `${web}/promo-antigua/`, title: 'Promoción', h1: 'Promoción', h2: [], words: 90, queries: [], to: [], status: 404 }
  ];
  pages[0].to.push([`${web}/promo-antigua/`, 'Promoción']);

  const [run] = await db.insert(crawlRuns).values({ tenantId, projectId: p.id, rootUrl: `${web}/`, status: 'hecho', pagesDone: pages.length, robotsTxt: 'User-agent: *\nAllow: /', sitemaps: [`${web}/sitemap.xml`], startedAt: new Date(), finishedAt: new Date() }).returning();
  await db.insert(crawlPages).values(pages.map((x) => ({ runId: run.id, url: x.url, urlHash: sha1(x.url), statusCode: x.status ?? 200, contentType: 'text/html', title: x.title, metaDescription: x.words > 700 ? `${x.h1}. Página inventada.` : null, h1: [x.h1], headings: { h2: x.h2, h3: [] }, canonical: x.url, lang: 'es', wordCount: x.words, contentHash: sha1(x.title), simhash: simhash(`${x.h1} ${x.h2.join(' ')} ${x.queries.map((q) => q[0]).join(' ')}`), linksInternal: x.to.length, linksExternal: 0, depth: x.url === `${web}/` ? 0 : 1, inSitemap: (x.status ?? 200) === 200, schemaTypes: [], imagesWithoutAlt: 1, bytes: 42_000, fetchMs: 380 })));
  const links = pages.flatMap((x) => x.to.map(([to, anchor]) => ({ runId: run.id, fromHash: sha1(x.url), toHash: sha1(to), anchor })));
  if (links.length) await db.insert(crawlLinks).values(links);

  // Search Console: ocho meses y medio, con la tendencia del cliente en los últimos 28 días.
  const DAYS = 260;
  const from = addDays(last, -(DAYS - 1));
  const [prop] = await db.insert(gscProperties).values({ tenantId, clientAssetId: gscAsset.id, siteUrl: `sc-domain:${s.domain}`, kind: 'dominio', firstDate: from, lastDate: last, status: 'activa', lastSyncAt: new Date() }).returning();
  const seen = pages.filter((x) => x.queries.length);
  const pageIds = new Map((await db.insert(gscPages).values(seen.map((x) => ({ propertyId: prop.id, url: x.url, urlHash: textHash(x.url), firstSeen: from }))).returning()).map((r) => [r.url, r.id]));
  const qs = [...new Set(seen.flatMap((x) => x.queries.map((q) => q[0])))];
  const queryIds = new Map((await db.insert(gscQueries).values(qs.map((q) => ({ propertyId: prop.id, query: q, queryHash: textHash(q), branded: q === s.name.toLowerCase(), firstSeen: from }))).returning()).map((r) => [r.query, r.id]));
  const daily: (typeof gscDaily.$inferInsert)[] = [];
  const totals: (typeof gscDailyTotals.$inferInsert)[] = [];
  for (let d = 0; d < DAYS; d++) {
    const date = addDays(from, d);
    if (d === 0 || date.endsWith('-01')) await ensureGscPartition(date);
    const weekend = [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) ? 0.7 : 1;
    const sum = { clicks: 0, impressions: 0, pos: 0 };
    for (const x of seen) {
      const drift = d >= DAYS - 28 ? 1 + (x.trend ?? s.trend) : 1;
      for (const [q, imp, pos] of x.queries) {
        const r = rnd(`${x.url}${q}${date}`);
        const impressions = Math.max(1, Math.round(imp * weekend * (0.75 + r * 0.5)));
        const position = Math.max(1, pos + (r - 0.5) * 3 - (drift - 1) * 6 - (x.rose && d >= DAYS - 130 ? 2 : 0));
        const ctr = Math.min(0.42, 0.42 / position ** 0.95);
        const clicks = Math.min(impressions, Math.floor(impressions * ctr * drift + rnd(`${date}${q}${x.url}c`)));
        daily.push({ propertyId: prop.id, date, searchType: 1, device: r > 0.4 ? 1 : 2, queryId: queryIds.get(q)!, pageId: pageIds.get(x.url)!, clicks, impressions, posSum: position * impressions });
        sum.clicks += clicks;
        sum.impressions += impressions;
        sum.pos += position * impressions;
      }
    }
    totals.push({ propertyId: prop.id, date, searchType: 1, clicks: sum.clicks, impressions: sum.impressions, posSum: sum.pos, queryClicks: sum.clicks });
  }
  for (let i = 0; i < daily.length; i += 2000) await db.insert(gscDaily).values(daily.slice(i, i + 2000));
  await db.insert(gscDailyTotals).values(totals);

  // Posiciones: ocho semanas ya medidas.
  const kws = [...s.services.map((x) => `${x} ${s.city.toLowerCase()}`), ...s.posts.map((x) => x[1])].filter((k, i, l) => l.indexOf(k) === i).slice(0, 14);
  const kwRows = await db.insert(seoRankKeywords).values(kws.map((k, i) => ({ tenantId, projectId: p.id, keyword: k, keywordKey: k, origin: i < s.services.length ? 'servicio_zona' : 'gsc', volume: volumeFor(k), volumeAt: new Date() }))).returning();
  for (let w = 7; w >= 0; w--) {
    const at = new Date(Date.now() - w * 7 * 86_400_000);
    const runId = randomUUID();
    await db.insert(seoRankChecks).values(
      kwRows.map((k) => {
        const url = seen.find((x) => x.queries.some((q) => q[0] === k.keyword))?.url ?? `${web}/`;
        const org = organicFor(k.keyword, { domain: s.domain, url }, at, 30);
        const mine = org.find((o) => o.domain === s.domain);
        const pack = s.local ? localPackFor(k.keyword, { title: s.name, domain: s.domain }, at) : [];
        const inPack = pack.find((x) => x.domain === s.domain);
        return { tenantId, projectId: p.id, keywordId: k.id, runId, taskId: `demo-${randomUUID()}`, status: 'hecha', locationName: 'Spain', position: mine?.rank ?? null, url: mine?.url ?? null, clientUrls: mine ? [mine.url] : [], localPack: pack.length > 0, localRank: inPack?.rank ?? null, aio: false, aioCites: false, features: [], top10: org.slice(0, 10).map((o) => o.domain), top10Urls: org.slice(0, 10).map((o) => o.url), costUsd: '0', postedAt: at, checkedAt: at, createdAt: at };
      })
    );
  }

  // Temas y demanda.
  for (const [i, x] of s.services.entries()) {
    const [topic] = await db.insert(seoTopics).values({ tenantId, projectId: p.id, topicKey: slug(x), name: cap(x), url: svc(i), origin: 'pagina', metrics: { impressions: 900 - i * 150, impresiones: 900 - i * 150, clicks: 40 }, runAt: new Date() }).returning();
    await db.insert(seoTopicQueries).values([{ topicId: topic.id, queryHash: textHash(x), query: x, source: 'gsc', impressions: 900 - i * 150, clicks: 40, position: 9 + i, volume: volumeFor(x) }]);
    const ideas = [`cómo elegir ${x}`, `${x} opiniones`, `errores habituales ${x}`, `cuánto dura ${x}`];
    await db.insert(seoDemand).values(ideas.map((k, j) => ({ tenantId, projectId: p.id, keyword: k, keywordKey: k, volume: volumeFor(k) + 40, cpc: 1.2, competition: 'LOW', monthly: monthlyFor(k, new Date()), volumeAt: new Date(), origin: 'idea', status: j === 3 ? 'nueva' : 'auto', seed: x, topicKey: slug(x), intent: j === 1 ? 'comercial' : 'informativa', pageType: 'articulo' }))).onConflictDoNothing();
  }
  await db.insert(seoAiQuestions).values(s.services.slice(0, 2).map((x) => ({ tenantId, projectId: p.id, question: `¿Dónde recomiendas ${x} en ${s.city}?`, questionKey: `donde ${x}`.slice(0, 150), origin: 'plantilla', status: 'activa' })));

  // Problemas técnicos y mejoras (una hecha, dos aprobadas, el resto por aprobar).
  const short = pages.filter((x) => x.words <= 700 && x.queries.length);
  await db.insert(findings).values([
    { tenantId, projectId: p.id, kind: 'seo.page_4xx', severity: s.trend < 0 ? 'critico' : 'importante', dedupeKey: `demo:404:${s.domain}`, url: `${web}/promo-antigua/`, metric: 'enlaces_internos', value: 1, source: 'demo' },
    ...short.slice(0, 3).map((x) => ({ tenantId, projectId: p.id, kind: 'seo.title_too_long', severity: 'aviso', dedupeKey: `demo:titulo:${x.url}`, url: x.url, source: 'demo' })),
    // Con qué armar la propuesta de estrategia: páginas cerca de los primeros puestos y otras que pierden visitas.
    ...(s.strategy === 'propuesta'
      ? [
          ...s.services.slice(0, 3).map((x, i) => ({ tenantId, projectId: p.id, kind: 'seo.striking_distance', severity: 'aviso', dedupeKey: `demo:cerca:${i}`, url: svc(i), query: `${x} ${s.city.toLowerCase()}`, evidence: { posicion: 6.5 + i * 3, impresiones: 1500 + i * 300, clicsMes: 22 - i * 5 }, source: 'demo' })),
          ...s.posts.slice(3, 6).map((x, i) => ({ tenantId, projectId: p.id, kind: 'seo.content_decay', severity: 'aviso', dedupeKey: `demo:cae:${i}`, url: post(x[0]), evidence: { antes: 90 - i * 15, ahora: 48 - i * 8 }, source: 'demo' }))
        ]
      : [])
  ]);
  const item = (key: string, title: string, technique: string, status: string, hours: string, urls: string[], priority: number, evidence: Record<string, unknown>) => ({ tenantId, projectId: p.id, planKey: `demo:${key}`, title, description: `${title} (dato inventado de la DEMO).`, technique, status, estHours: hours, urls, priority, score: 100 - priority * 20, evidence, hypothesis: { metric: 'clics', expected: 'Más clics en 28 días' }, decidedBy: status === 'pendiente' ? null : 'DEMO', decidedAt: status === 'pendiente' ? null : new Date() });
  await db.insert(seoPlanItems).values([
    item('404', 'Arreglar 1 página que da error y recibe enlaces', 'error_servidor_corregido', 'aprobada', '0.5', [`${web}/promo-antigua/`], 1, { severity: 'critico' }),
    item('titulos', `Reescribir el título de ${short.length} páginas`, 'titulo_reescrito', 'aprobada', '1.5', short.map((x) => x.url), 2, { impressions: 4200, gainPerMonth: 18 }),
    item('cerca', `Reforzar «${kws[0]}», que está cerca del top 10`, 'contenido_ampliado', 'pendiente', '2.0', [svc(0)], 2, { impressions: 2600, gainPerMonth: 25 }),
    item('https', 'Quitar redirecciones en cadena', 'redireccion_corregida', 'hecha', '0.5', [`${web}/`], 3, {})
  ]);

  // Rumbo del año.
  if (s.plan) {
    const startsOn = `${addDays(today, -45).slice(0, 7)}-01`;
    const [plan] = await db.insert(seoMasterPlans).values({ tenantId, projectId: p.id, version: 1, status: s.plan, horizonMonths: 12, startsOn, thesis: `Primero arreglar lo que frena a la web. Después, crecer en ${s.services[0]} con una guía y sus artículos.`, confidence: 'media', createdBy: 'DEMO', ...(s.plan === 'aprobado' ? { decidedBy: 'DEMO', decidedAt: new Date() } : {}) }).returning();
    const fr = (key: string, kind: string, title: string, a: number, b: number, sort: number) => ({ tenantId, planId: plan.id, projectId: p.id, frenteKey: key, kind, title, rationale: 'Frente inventado para la DEMO.', fromQuarter: a, toQuarter: b, sort });
    await db.insert(seoMasterPlanItems).values([fr('cimientos', 'tecnico', 'Dejar la web sin errores', 1, 1, 0), fr('contenido', 'contenido', `Guía de ${s.services[0]} y sus artículos`, 1, 3, 1), fr('autoridad', 'autoridad', 'Conseguir enlaces del sector', 2, 4, 2)]);
  }

  await buildInventory(tenantId, p.id);
  // Un poco de vida: un solape decidido, artículos en varios pasos, enlaces por poner y una tarea esperando.
  const [ov] = await db.select().from(seoContentOverlaps).where(and(eq(seoContentOverlaps.projectId, p.id), eq(seoContentOverlaps.status, 'abierto'))).limit(1);
  if (ov && ov.suggestion !== 'dejar' && s.trend > 0) await decideOverlap(tenantId, p.id, ov.id, ov.suggestion as 'unir' | 'diferenciar', 'DEMO');
  const arts = await db.select().from(seoArticles).where(and(eq(seoArticles.projectId, p.id), eq(seoArticles.decision, 'propuesta'))).orderBy(sql`${seoArticles.value} DESC NULLS LAST`).limit(4);
  for (const [i, a] of arts.slice(0, 3).entries()) {
    await decideProposal(tenantId, p.id, a.id, 'aprobada', 'DEMO');
    await db.update(seoArticles).set({ plannedOn: addDays(today, 3 + i * 7) }).where(eq(seoArticles.id, a.id));
    // El primero llega hasta el borrador; el segundo se queda escrito a medias; el tercero, por empezar.
    for (let k = 0; k < [8, 2, 0][i]; k++) await advanceArticle(tenantId, a.id);
  }
  // Estrategia: por decidir, en marcha o ya terminada.
  const ctx: Ctx = { tenantId, projectId: p.id, clientId: c.id, hours: s.hours, today, userId: who.editor, assignee: who.jesus };
  const upgrade = (i: number, week: number, done: boolean, measured?: Work['measured']) => ({ title: `Reforzar la página de ${s.services[i]}`, keyword: `${s.services[i]} ${s.city.toLowerCase()}`, url: svc(i), week, done, measured });
  const about = (verb: string, n: number, week: number, done: boolean, measured?: Work['measured']) => ({ title: `${verb}: ${s.posts[n][0]}`, keyword: s.posts[n][1], url: post(s.posts[n][0]), week, done, measured });
  const weekOne = monday(today);
  if (s.strategy === 'propuesta') await seedProposal(ctx);
  if (s.strategy === 'activa')
    await seedActive(ctx, addDays(weekOne, -42), [
      { playbook: 'refuerzo_al_alcance', works: [upgrade(0, 0, true), upgrade(1, 1, true), upgrade(2, 3, true), about('Reforzar', 3, 6, false), about('Reforzar', 4, 9, false)] },
      { playbook: 'enlazado_interno', works: [about('Enlazar', 0, 0, true), about('Enlazar', 1, 1, true), about('Enlazar', 2, 2, true), about('Enlazar', 3, 7, false), about('Enlazar', 4, 8, false), ...[0, 1, 2].map((i) => ({ ...upgrade(i, 9 + i, false), title: `Enlazar: página de ${s.services[i]}` }))] }
    ]);
  if (s.strategy === 'historial') {
    const first = monday(addDays(today, -196));
    // Entre las tres leídas hay un ejemplo de cada veredicto.
    await seedHistory(ctx, [
      { title: 'Más solicitudes de información', startsOn: addDays(first, -182), bets: [{ playbook: 'autoridad_enlaces', works: [about('Conseguir un enlace', 0, 2, true), about('Conseguir un enlace', 1, 6, true)] }] },
      { title: 'Más solicitudes de información', startsOn: addDays(first, -91), bets: [{ playbook: 'recuperacion_contenido', works: [about('Actualizar', 0, 1, true, 'no_funciono'), about('Actualizar', 1, 3, true, 'no_funciono')] }, { playbook: 'enlazado_interno', works: [about('Enlazar', 2, 2, true, 'funciono'), { ...upgrade(2, 4, true, 'no_concluyente'), title: `Enlazar: página de ${s.services[2]}` }] }] },
      { title: 'Más solicitudes de información', startsOn: first, bets: [{ playbook: 'refuerzo_al_alcance', works: [upgrade(0, 1, true, 'funciono'), upgrade(1, 3, true, 'funciono'), upgrade(2, 6, true, 'no_concluyente')] }, { playbook: 'contenido_cadencia', works: [about('Escribir', 0, 2, true), about('Escribir', 1, 5, false), about('Escribir', 2, 8, false)] }] },
      { title: 'Más matrículas para el First', startsOn: addDays(first, 91), bets: [{ playbook: 'enlazado_interno', works: [about('Enlazar', 0, 1, true), about('Enlazar', 1, 3, true), about('Enlazar', 2, 6, true)] }] }
    ]);
  }
  await syncTasks(tenantId, p.id);
  const open = await db.select({ id: seoTasks.id }).from(seoTasks).where(and(eq(seoTasks.projectId, p.id), eq(seoTasks.status, 'pendiente'))).limit(12);
  if (open.length > 3) await answerTask(tenantId, open[open.length - 1].id, { kind: 'esperar', reason: s.trend < 0 ? 'atascado' : 'cliente', note: 'No tengo acceso al editor de la web (DEMO).' }, { name: PEOPLE[0].name, userId: who.owner });
  if (s.trend > 0.1) await db.insert(seoExperiments).values({ tenantId, projectId: p.id, title: 'Precio en el título (DEMO)', hypothesis: 'Con el precio en el título entrará más gente desde Google.', change: 'Añadir «desde X €» al título de las páginas de prueba.', metric: 'clics', testUrls: [svc(0)], controlUrls: [svc(1), svc(2)], startsOn: addDays(today, -24), endsOn: addDays(today, 6), status: 'en_marcha', createdBy: 'DEMO' });
  await db.update(seoLinkSuggestions).set({ status: 'propuesto' }).where(eq(seoLinkSuggestions.projectId, p.id));
  return p.id;
}

/** Qué hay en la cuenta DEMO, tabla a tabla. No borra nada. */
export async function demoContents(): Promise<{ tenantId: string | null; tables: { table: string; rows: number }[] }> {
  const id = await demoTenantId();
  if (!id) return { tenantId: null, tables: [] };
  const cols = (await db.execute(sql`SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables x ON x.table_name = c.table_name AND x.table_schema = 'public' AND x.table_type = 'BASE TABLE' WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' ORDER BY 1`)) as unknown as { t: string }[];
  const tables: { table: string; rows: number }[] = [];
  for (const { t } of cols) {
    const [r] = (await db.execute(sql`SELECT count(*)::int AS n FROM ${sql.identifier(t)} WHERE tenant_id = ${id}`)) as unknown as { n: number }[];
    if (Number(r.n)) tables.push({ table: t, rows: Number(r.n) });
  }
  return { tenantId: id, tables };
}

/** Borra la cuenta DEMO y solo ella. `confirm` es su identificador, para que nadie la borre sin querer. */
export async function deleteDemo(confirm: string): Promise<{ deleted: boolean }> {
  need();
  if (confirm !== DEMO_SLUG) throw new Error(`Para borrar, confirma con «${DEMO_SLUG}»`);
  const id = await demoTenantId();
  if (!id) return { deleted: false };
  await db.transaction(async (tx) => {
    const us = (await tx.select({ id: users.id }).from(users).where(eq(users.tenantId, id))).map((u) => u.id);
    if (us.length) await tx.delete(userRoles).where(inArray(userRoles.userId, us));
    await tx.delete(projects).where(eq(projects.tenantId, id));
    await tx.delete(users).where(eq(users.tenantId, id));
    // Lo demás cae en cascada con la cuenta. Si algo lo impide, falla entero y no se borra nada.
    await tx.delete(tenants).where(and(eq(tenants.id, id), eq(tenants.slug, DEMO_SLUG)));
  });
  return { deleted: true };
}
