// Tareas en Brain · la explicación para quien empieza (docs/tareas/ESPECIFICACION-TAREAS.md §3): todas las técnicas tienen ficha, caben en
// sus límites de palabras y no prometen nada.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GuiaTarea, TipoTarea } from '@/components/tareas/tipos';
import { TIPO_LABEL } from '@/components/tareas/tipos';
import { FOUNDATIONS } from '@/lib/seo/estrategia/caso-rules';
import { PLAYBOOKS } from '@/lib/seo/estrategia/playbooks';
import { KIND_TECHNIQUE, techniqueRecipe } from '@/lib/seo/plan/rules';
import { reminderTask } from '@/lib/seo/resenas/programa-rules';
import { CASOS, CIMIENTOS, FICHAS, type Ficha } from '@/lib/seo/tareas/guia-fichas';
import { cuentaPalabras, guiaDe, origenesDe, tecnicasDe, tipoDe, tituloEnlaces, tituloLimpio, tituloPlan, type EntradaGuia } from '@/lib/seo/tareas/guia';
import { articleTask, linkTasks, overlapTask, planTask, type TaskDraft } from '@/lib/seo/tareas/rules';

const W = 'https://ejemplo.com';
const leer = (f: string) => readFileSync(path.resolve(__dirname, '..', f), 'utf8');
// Las recetas no se exportan: se leen del archivo para que una nueva sin ficha haga fallar la prueba.
const RECETAS = [...new Set([...leer('lib/seo/plan/rules.ts').matchAll(/technique: '([a-z0-9_]+)'/g)].map((m) => m[1]))];
const TECNICAS = [...new Set([...RECETAS, ...Object.values(KIND_TECHNIQUE), ...Object.values(PLAYBOOKS).map((p) => p.technique).filter((t) => t !== 'otra')])];

const entrada = (d: TaskDraft, technique: string | null, extra: Partial<EntradaGuia> = {}): EntradaGuia => ({ origin: d.origin, technique, dedupeKey: d.dedupeKey, title: d.title, why: d.why, gain: d.gain, steps: d.steps, doneWhen: d.doneWhen, evidence: d.evidence, confidence: d.confidence, puntos: [], destino: null, purpose: null, ...extra });
type Plan = Parameters<typeof planTask>[0];
const plan = (technique: string, p: Partial<Plan> = {}, extra: Partial<EntradaGuia> = {}) => {
  const urls = p.urls ?? [];
  return entrada(planTask({ id: '1', title: 'Trabajo', technique, recipe: techniqueRecipe(technique), description: '', urls, estHours: 1, priority: 2, origin: 'reglas', evidence: {}, hypothesis: { metric: 'clics', windowDays: 56 }, requestRef: null, ...p }, 'p'), technique, { puntos: urls.map((url) => ({ url })), ...extra });
};
const urls = (n: number) => Array.from({ length: n }, (_, i) => `${W}/pagina-${i}/`);
/** El caso con más datos posibles: es el que más ocupa. */
const LLENO: Partial<Plan> = { urls: urls(12), evidence: { impressions: 34_000, gainPerMonth: 140, valor: 3, severity: 'importante' } };
const APUESTA = { purpose: { bet: 'Enlazar mejor las páginas de la web', goal: 'Más contactos' } };

const enlaces = (n: number) => entrada(linkTasks(urls(n).map((from, i) => ({ id: `${i}`, from, to: `${W}/destino/`, anchor: 'texto', reason: 'Mismo tema', priority: 2 })), 'p')[0], null, { puntos: urls(n).map((url) => ({ url })), destino: { url: `${W}/destino/`, titulo: 'Destino' } });
const articulo = (step: string, kind = 'nuevo') => entrada(articleTask({ id: 'a', title: 'Cómo elegir', keyword: 'primera bicicleta', kind, step, why: '480 búsquedas al mes y ninguna página', assigneeId: null, plannedOn: null }, 'p')!, null);
const solape = (decision: string) => entrada(overlapTask({ id: 's', urlA: `${W}/a/`, urlB: `${W}/b/`, score: 80, suggestion: '', decision, queries: ['x', 'y', 'z'], sharedImpressions: 10 }, 'p')!, null);
const recordatorio = (paso: string) => entrada(reminderTask({ id: 'r', estHours: '0.5', evidence: { paso } }, 'p'), 'campana_resenas');
const base: EntradaGuia = { origin: 'novedad', technique: null, dedupeKey: 'novedad:1', title: 'Comprueba', why: 'El cliente usa reseñas en su web.', gain: 'Adelantarse.', steps: ['Lee la novedad', 'Apunta qué habría que cambiar'], doneWhen: 'Queda escrito.', evidence: [{ text: 'https://blog.example/nota', confirmed: true }], confidence: 'por_comprobar', puntos: [], destino: null, purpose: null };
const ensayo: EntradaGuia = { ...base, origin: 'ensayo', dedupeKey: 'ensayo:1', why: 'Un título con el precio atrae más clics', steps: ['Añadir el precio al título', 'Aplícalo solo en las páginas de prueba'], evidence: [] };
const cimiento = (k: string) => {
  const b = FOUNDATIONS[k];
  return plan(b.technique, { title: b.title, description: `${b.why}\n\n${b.how}`, origin: 'ia' }, APUESTA);
};

const casos: [string, EntradaGuia][] = [
  ...TECNICAS.flatMap((t): [string, EntradaGuia][] => [
    [`${t} lleno`, plan(t, LLENO, APUESTA)],
    [`${t} grave`, plan(t, { urls: urls(1), evidence: { severity: 'critico' } })],
    [`${t} sin datos`, plan(t, { origin: 'ia' }, APUESTA)]
  ]),
  ...[1, 3, 15].map((n): [string, EntradaGuia] => [`enlaces ${n}`, { ...enlaces(n), ...APUESTA }]),
  ['artículo en control', articulo('control')],
  ['artículo en borrador', articulo('borrador')],
  ['artículo que se renueva', articulo('control', 'actualizar')],
  ['artículo para una página que ya existe', articulo('borrador', 'actualizar')],
  ['solape unir', solape('unir')],
  ['solape diferenciar', solape('diferenciar')],
  ['reseñas entrega', recordatorio('entregar')],
  ['reseñas recordatorio', recordatorio('recordar')],
  ['novedad', base],
  ['ensayo', ensayo],
  ...Object.keys(FOUNDATIONS).map((k): [string, EntradaGuia] => [k, cimiento(k)]),
  ['genérico', plan('otra', { description: 'Haz esto. Y luego lo otro.' })],
  ['plan sin técnica', { ...plan('otra', { ...LLENO, description: 'Haz esto.' }), technique: null }],
  ['origen desconocido', { ...base, origin: 'raro' }]
];

const frases = (s: string) => s.split(/(?<=[.!?:])\s+/).filter(Boolean);
const textos = (g: GuiaTarea) => [g.para, g.que, g.gana, g.certeza.texto, g.concepto?.pregunta ?? '', g.concepto?.respuesta ?? '', ...g.pasos, g.bien, g.error ?? ''];

describe('explicación de las tareas de SEO', () => {
  it('toda técnica de las recetas y de la estrategia tiene ficha propia', () => {
    expect(RECETAS.length).toBeGreaterThan(40);
    expect(RECETAS.filter((t) => !techniqueRecipe(t))).toEqual([]);
    expect(TECNICAS.filter((t) => !FICHAS[t])).toEqual([]);
    for (const t of TECNICAS) expect(guiaDe(plan(t)).para, t).toBe(FICHAS[t].para);
    // Los cimientos sin técnica propia se reconocen por el título: si cambia allí, falla aquí.
    const propios = Object.values(FOUNDATIONS).filter((b) => b.technique !== 'investigar_caida').map((b) => b.title);
    expect(Object.keys(CIMIENTOS).sort()).toEqual(propios.sort());
    for (const [k, b] of Object.entries(FOUNDATIONS)) expect(guiaDe(cimiento(k)).para, k).toBe((CIMIENTOS[b.title] ?? FICHAS.investigar_caida).para);
  });

  it('se puede importar en el navegador: ni rules.ts, ni recetas, ni servidor', () => {
    const de = ['lib/seo/tareas/guia.ts', 'lib/seo/tareas/guia-fichas.ts'].flatMap((f) => [...leer(f).matchAll(/^import .*from '(.+)';$/gm)].map((m) => m[1]));
    expect([...new Set(de)].sort()).toEqual(['@/components/tareas/tipos', '@/lib/seo/tareas/guia-fichas']);
  });

  it.each(casos)('respeta los límites de palabras: %s', (_n, t) => {
    const g = guiaDe(t);
    const n = cuentaPalabras;
    expect(n(g.para), g.para).toBeLessThanOrEqual(18);
    expect(n(g.que), g.que).toBeLessThanOrEqual(45);
    expect(n(g.gana), g.gana).toBeLessThanOrEqual(28);
    expect(n(g.certeza.texto), g.certeza.texto).toBeLessThanOrEqual(30);
    const concepto = g.concepto ? `${g.concepto.pregunta} ${g.concepto.respuesta}` : '';
    expect(n(concepto), concepto).toBeLessThanOrEqual(35);
    expect(n(g.bien), g.bien).toBeLessThanOrEqual(20);
    expect(n(g.error ?? ''), g.error ?? '').toBeLessThanOrEqual(20);
    expect(n([g.para, g.que, g.gana, concepto, g.bien, g.error ?? ''].join(' '))).toBeLessThanOrEqual(150);
    expect(g.pasos.length).toBeGreaterThan(0);
    expect(g.pasos.length).toBeLessThanOrEqual(5);
    for (const p of g.pasos) expect(n(p), p).toBeLessThanOrEqual(20);
    for (const x of textos(g)) {
      for (const f of frases(x)) expect(n(f), f).toBeLessThan(25);
      expect(x).not.toMatch(/[\u2013\u2014]|garanti|\(s\)/i);
      expect(x).not.toMatch(/\b(undefined|null|NaN)\b/);
      if (x) expect(x, x).toMatch(/[.?:…]$/);
    }
    // Lo que se gana no lleva cifras de resultado.
    expect(g.gana).not.toMatch(/\d/);
  });

  it('las fichas escritas a mano dejan sitio a los datos del caso', () => {
    const fichas: Ficha[] = [...Object.values(FICHAS), ...Object.values(CASOS), ...Object.values(CIMIENTOS)];
    for (const f of fichas) for (const q of [f.que, f.queUna ?? '']) expect(cuentaPalabras(q), q).toBeLessThanOrEqual(24);
    for (const f of fichas) expect(f.pasos.length, f.para).toBeLessThanOrEqual(5);
  });

  it('no pierde los datos del caso', () => {
    for (const t of TECNICAS) {
      const g = guiaDe(plan(t, LLENO));
      expect(g.que, t).toContain('Es importante y afecta a 12 páginas, con 34.000 apariciones en Google en 90 días.');
      expect(g.que, t).toContain('Toca un servicio prioritario del cliente.');
      if (t !== 'campana_resenas') expect(g.certeza.texto, t).toContain('unos 140 clics más al mes');
    }
    expect(guiaDe(plan('error_servidor_corregido', { urls: urls(1), evidence: { severity: 'critico' } })).que).toBe(`${FICHAS.error_servidor_corregido.queUna} Es grave.`);
    expect(guiaDe(plan('titulo_reescrito', { urls: urls(1), evidence: { severity: 'importante', impressions: 900 } })).que).toContain('Es importante: suma 900 apariciones en Google en 90 días.');
    expect(guiaDe(plan('velocidad', { urls: urls(1), evidence: { severity: 'critico' } })).que).toContain('Es grave y afecta a una página.');
    // Una búsqueda sin página concreta también suma apariciones.
    expect(guiaDe(plan('nueva_pagina_tema', { evidence: { impressions: 900 } })).que).toContain('Suma 900 apariciones en Google en 90 días.');
    expect(guiaDe(plan('pagina_zona', {}, APUESTA)).que).toContain('Forma parte de «Enlazar mejor las páginas de la web».');
    // Un porqué escrito para el caso va delante.
    expect(guiaDe({ ...plan('meta_descripcion'), why: 'El cliente lo ha pedido para la feria.' }).que).toMatch(/^El cliente lo ha pedido para la feria\. A estas páginas/);
    expect(guiaDe(articulo('control')).que).toContain('480 búsquedas al mes y ninguna página.');
    expect(guiaDe(articulo('control')).gana).toContain('«primera bicicleta»');
    expect(guiaDe(solape('unir')).que).toContain('Google duda entre las dos en 3 búsquedas.');
    expect(guiaDe(base).que).toContain(base.why);
    expect(guiaDe(base).pasos).toEqual(['Lee la novedad.', 'Apunta qué habría que cambiar.']);
    expect(guiaDe(ensayo).que).toContain(ensayo.why);
    expect(guiaDe(ensayo).pasos[0]).toBe('Añadir el precio al título.');
    expect(guiaDe(plan('otra', { description: 'Haz esto. Y luego lo otro.' })).pasos).toEqual(['Haz esto.', 'Y luego lo otro.']);
  });

  it('enlaces: cuenta las páginas, da el destino y distingue los concretos de las páginas aisladas', () => {
    expect(guiaDe(enlaces(3)).que).toMatch(/^Hay 3 páginas de la web/);
    expect(guiaDe(enlaces(1)).que).toMatch(/^Hay una página de la web que podría/);
    expect(guiaDe(enlaces(3)).destino).toBe(`${W}/destino/`);
    // Sin destino conocido no se ofrece la página de origen como si lo fuera.
    expect(guiaDe({ ...enlaces(1), destino: null }).destino).toBeNull();
    const concretos = plan('enlazado_interno', { urls: [`${W}/destino/`], description: `- Desde ${W}/a/, con el texto «uno»\n- Desde ${W}/b/, con el texto «dos»` }, { puntos: urls(2).map((url) => ({ url })), destino: { url: `${W}/destino/`, titulo: null } });
    expect(guiaDe(concretos).para).toBe(CASOS.enlaces.para);
    expect(guiaDe(concretos).que).toMatch(/^Hay 2 páginas/);
    expect(guiaDe(plan('enlazado_interno', { urls: urls(4) })).para).toBe(FICHAS.enlazado_interno.para);
  });

  it('destino: la única página, la noticia o nada', () => {
    expect(guiaDe(plan('titulo_reescrito', { urls: urls(1) })).destino).toBe(urls(1)[0]);
    expect(guiaDe(plan('titulo_reescrito', { urls: urls(2) })).destino).toBeNull();
    expect(guiaDe(base).destino).toBe('https://blog.example/nota');
  });

  it('certeza: el nivel sale de la confianza y dice si faltan datos', () => {
    const nivel = (confidence: string) => guiaDe({ ...plan('velocidad'), confidence }).certeza.nivel;
    expect([nivel('confirmado'), nivel('probable'), nivel('por_comprobar')]).toEqual(['Alta', 'Media', 'Baja']);
    expect(guiaDe(plan('velocidad')).certeza.texto).toContain('no trae datos de Search Console');
    expect(guiaDe(plan('velocidad', { evidence: { impressions: 50 } })).certeza.texto).toContain('Hay datos de Search Console');
  });

  it('un cambio en la web que no va de contactar usa sus propios pasos', () => {
    const t = plan('web_cambio', { title: 'Cambiar el menú', description: 'Mueve Precios al principio. Quita Noticias.' });
    expect(guiaDe(t).pasos).toEqual(['Mueve Precios al principio.', 'Quita Noticias.']);
    expect(guiaDe(plan('web_cambio', { title: 'Revisar el contacto en /a/', description: PLAYBOOKS.conversion.description })).pasos).toEqual(FICHAS.web_cambio.pasos);
  });
});

describe('tipo de tarea', () => {
  const TIPOS = Object.keys(TIPO_LABEL) as TipoTarea[];
  it('tipoDe, tecnicasDe y origenesDe dicen lo mismo', () => {
    for (const tipo of TIPOS) {
      for (const t of tecnicasDe(tipo)) expect(tipoDe('plan', t), t).toBe(tipo);
      for (const o of origenesDe(tipo)) expect(tipoDe(o), o).toBe(tipo);
    }
    const todas = TIPOS.flatMap(tecnicasDe);
    expect(new Set(todas).size).toBe(todas.length);
    expect(TECNICAS.filter((t) => !todas.includes(t))).toEqual([]);
    expect(TIPOS.flatMap(origenesDe).sort()).toEqual(['articulo', 'enlaces', 'ensayo', 'hallazgo', 'novedad', 'solape']);
  });
  it('lo desconocido es «otro»', () => {
    for (const t of [null, undefined, 'no_existe', 'constructor']) expect(tipoDe('plan', t)).toBe('otro');
    expect(tipoDe('raro')).toBe('otro');
    expect([tipoDe('enlaces'), tipoDe('articulo'), tipoDe('plan', 'error_servidor_corregido'), tipoDe('plan', 'titulo_reescrito')]).toEqual(['enlaces', 'contenido', 'error', 'estructura']);
  });
});

describe('títulos', () => {
  it('quita la marca del final y nada más', () => {
    expect(tituloLimpio('Cómo elegir una escalera | Marca')).toBe('Cómo elegir una escalera');
    expect(tituloLimpio('Cómo elegir una escalera - Marca')).toBe('Cómo elegir una escalera');
    expect(tituloLimpio('Cómo elegir una escalera \u2013 Marca')).toBe('Cómo elegir una escalera');
    expect(tituloLimpio('Escaleras anti-caídas')).toBe('Escaleras anti-caídas');
    expect([tituloLimpio(null), tituloLimpio('  ')]).toEqual([null, null]);
  });

  it('enlaces: singular, plural, marca, portada y sin título', () => {
    const url = `${W}/blog/como-elegir-escalera/`;
    expect(tituloEnlaces(3, { url, titulo: 'Cómo elegir una escalera | Marca' })).toBe('Añadir 3 enlaces internos hacia «Cómo elegir una escalera»');
    expect(tituloEnlaces(1, { url, titulo: 'Cómo elegir una escalera - Marca' })).toBe('Añadir un enlace interno hacia «Cómo elegir una escalera»');
    expect(tituloEnlaces(2, { url, titulo: null })).toBe('Añadir 2 enlaces internos hacia «Como elegir escalera»');
    expect(tituloEnlaces(2, { url: `${W}/tama%C3%B1os.html`, titulo: ' ' })).toBe('Añadir 2 enlaces internos hacia «Tamaños»');
    expect(tituloEnlaces(2, { url: `${W}/`, titulo: null })).toBe('Añadir 2 enlaces internos hacia la portada');
    expect(tituloEnlaces(2, { url: W, titulo: 'Marca | Cerrajeros' })).toBe('Añadir 2 enlaces internos hacia la portada');
    const largo = tituloEnlaces(2, { url, titulo: 'a'.repeat(900) });
    expect(largo.length).toBeLessThanOrEqual(300);
    expect(largo.endsWith('…»')).toBe(true);
  });

  it('plan: nombra la página cuando es una sola y respeta los demás', () => {
    const una = [`${W}/escaleras/`];
    const de = () => 'Escaleras a medida | Marca';
    expect(tituloPlan('titulo_reescrito', 'Reescribir el título de 1 página', una, de)).toBe('Reescribir el título de «Escaleras a medida»');
    expect(tituloPlan('error_servidor_corregido', 'Arreglar 1 página que dan error', una, () => null)).toBe('Arreglar «Escaleras», que da error');
    expect(tituloPlan('redireccion_corregida', 'Corregir 1 redirección', una, () => null)).toBe('Corregir las redirecciones de «Escaleras»');
    expect(tituloPlan('optimizar_al_alcance', 'Reforzar /escaleras/ para «escaleras»', una, de)).toBe('Reforzar «Escaleras a medida» para «escaleras»');
    expect(tituloPlan('web_cambio', 'Revisar el contacto en /', [`${W}/`], de)).toBe('Revisar el contacto en la portada');
    expect(tituloPlan('recuperar_pagina', 'Poner al día /tama%C3%B1os/', [`${W}/tama%C3%B1os/`], () => null)).toBe('Poner al día «Tamaños»');
    expect(tituloPlan('titulo_reescrito', 'Reescribir el título de 3 páginas', urls(3), de)).toBe('Reescribir el título de 3 páginas');
    expect(tituloPlan('velocidad', 'Mejorar la velocidad del servidor', [], de)).toBe('Mejorar la velocidad del servidor');
    expect(tituloPlan('titulo_reescrito', 'Título de la feria', una, de)).toBe('Título de la feria');
  });
});
