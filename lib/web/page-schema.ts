// Módulo Web · esquema editable de una página WordPress y parches (11 dic 2026; docs/web/DISENO-AGENTE-WEB.md §Conector).
// Implementación de REFERENCIA en TypeScript, sin base de datos ni red. El plugin PHP hace lo mismo
// (integrations/wordpress-connector/kijutech-connector/includes/class-schema.php): mismos identificadores de nodo, mismo
// hash y mismas reglas. La usan las pruebas (tests/web-esquema.test.ts) y el simulador del conector. Si cambias una
// regla aquí, cámbiala también en el PHP.
//
// Un nodo editable es {id, tipo, campo, texto, hash}: solo textos, enlaces e imágenes, nunca estilos ni estructura.
//   - Elementor: id «el:<id del elemento>», campo = ajuste del widget (title, editor, text, link.url…).
//   - Gutenberg y Divi 5: id «gb:<ruta de índices>», campo «texto:<n>» (n-ésimo trozo de texto del HTML del bloque),
//     «href:<n>» (n-ésimo enlace) o, en bloques divi/*, «attr:<ruta>» (textos dentro de innerContent del JSON).
//   - Divi 4: id «d4:<orden del shortcode>», campo «attr:<nombre>» (title, button_text…) o «contenido» (cuerpo de un módulo hoja).
// Un parche lleva el hash del texto que se vio: si no coincide, alguien editó entretanto y se rechaza.
import { createHash } from 'crypto';

export type Builder = 'elementor' | 'divi4' | 'divi5' | 'gutenberg' | 'clasico';
export type EditableNode = { id: string; tipo: string; campo: string; texto: string; hash: string };
export type PageInput = { content: string; elementorData?: string | null; editMode?: string | null };
export type PatchOp = { id: string; campo: string; hash_anterior: string; valor_nuevo: string };
export type PatchChange = { id: string; campo: string; antes: string; despues: string };
export type PatchResult =
  | { ok: true; builder: Builder; cambios: PatchChange[]; output: { content?: string; elementorData?: string } }
  | { ok: false; errores: string[] };

export const MAX_PATCH_OPS = 50;
export const MAX_VALUE_LEN = 20_000;

export function textHash(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16);
}

export function detectBuilder(p: PageInput): Builder {
  if (p.editMode === 'builder' && p.elementorData && p.elementorData.trim().startsWith('[')) return 'elementor';
  if (p.content.includes('<!-- wp:divi/')) return 'divi5';
  if (p.content.includes('[et_pb_section')) return 'divi4';
  if (p.content.includes('<!-- wp:')) return 'gutenberg';
  return 'clasico';
}

// --- Saneado de valores --------------------------------------------------------------------------------------------
// HTML permitido en campos de HTML (editor de texto, cuerpo de Divi): etiquetas de formato y enlaces con href seguro.
// En el plugin lo hace wp_kses con la misma lista. En campos de texto plano no se admite ninguna etiqueta.
const BLOCK_TAGS = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'a', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'blockquote']);
const INLINE_TAGS = new Set(['br', 'strong', 'b', 'em', 'i', 'span']);

export function safeUrl(u: string): boolean {
  const s = u.trim();
  if (/^(https:\/\/|\/(?!\/)|#|mailto:|tel:)/i.test(s)) return !/[\s"'<>]/.test(s);
  return false;
}

export function sanitizeHtml(html: string, allowed: Set<string> = BLOCK_TAGS): string {
  let s = html.replace(/<(script|style|iframe|object|embed|template)[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(\/?)([a-zA-Z0-9]+)([^>]*)>/g, (_m, close: string, tag: string, attrs: string) => {
    const t = tag.toLowerCase();
    if (!allowed.has(t)) return '';
    if (close) return `</${t}>`;
    if (t === 'a') {
      const href = /\bhref\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? /\bhref\s*=\s*'([^']*)'/i.exec(attrs)?.[1] ?? '';
      return safeUrl(href) ? `<a href="${href.replace(/&(?!amp;)/g, '&amp;')}">` : '<a>';
    }
    return `<${t}>`;
  });
  // Lo que quede de «<» suelto (etiqueta rota) se escapa.
  return s.replace(/<(?![a-z/])/gi, '&lt;');
}

export function plainText(s: string): string {
  return s.replace(/<[^>]*>/g, '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// --- Elementor -----------------------------------------------------------------------------------------------------
// Campos de texto de los widgets clásicos (V3). «html» = admite HTML saneado; «url» = solo URL segura; «text» = plano con
// formato en línea.
export const ELEMENTOR_FIELDS: Record<string, 'html' | 'text' | 'url'> = {
  title: 'text',
  editor: 'html',
  text: 'text',
  description_text: 'html',
  title_text: 'text',
  button_text: 'text',
  testimonial_content: 'html',
  'link.url': 'url',
  'image.url': 'url'
};

type ElNode = { id?: string; elType?: string; widgetType?: string; settings?: Record<string, unknown>; elements?: ElNode[] };

function getPath(o: Record<string, unknown> | undefined, path: string): unknown {
  let cur: unknown = o;
  for (const k of path.split('.')) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}
function setPath(o: Record<string, unknown>, path: string, value: string): void {
  const keys = path.split('.');
  let cur: Record<string, unknown> = o;
  for (const k of keys.slice(0, -1)) cur = cur[k] as Record<string, unknown>;
  cur[keys[keys.length - 1]] = value;
}

function walkElementor(els: ElNode[], fn: (el: ElNode) => void): void {
  for (const el of els) {
    if (!el || typeof el !== 'object') continue;
    fn(el);
    if (Array.isArray(el.elements)) walkElementor(el.elements, fn);
  }
}

function parseElementor(data: string | null | undefined): ElNode[] | null {
  try {
    const v = JSON.parse(data ?? '');
    return Array.isArray(v) ? (v as ElNode[]) : null;
  } catch {
    return null;
  }
}

function elementorNodes(data: string | null | undefined): EditableNode[] {
  const tree = parseElementor(data);
  if (!tree) return [];
  const out: EditableNode[] = [];
  walkElementor(tree, (el) => {
    if (el.elType !== 'widget' || !el.id || !el.settings) return;
    for (const campo of Object.keys(ELEMENTOR_FIELDS)) {
      const v = getPath(el.settings, campo);
      if (typeof v === 'string' && v.trim()) out.push({ id: `el:${el.id}`, tipo: el.widgetType ?? 'widget', campo, texto: v, hash: textHash(v) });
    }
  });
  return out;
}

function cleanForField(kind: 'html' | 'text' | 'url', v: string): string | null {
  if (kind === 'url') return safeUrl(v) ? v.trim() : null;
  if (kind === 'html') return sanitizeHtml(v);
  return sanitizeHtml(v, INLINE_TAGS);
}

// --- Gutenberg (y Divi 5, que imita sus bloques) ---------------------------------------------------------------------
// Analizador equivalente a parse_blocks() para lo que hace falta aquí: bloques con nombre, atributos JSON y su HTML
// interior, guardando las posiciones en el texto original para poder parchear sin reescribir el resto.
type Block = {
  name: string;
  attrs: Record<string, unknown>;
  attrsStart: number; // posición del JSON de atributos (-1 si no tiene)
  attrsEnd: number;
  inner: Block[];
  /** Trozos de HTML propio (fuera de los bloques hijos): [inicio, fin] en el texto original. */
  html: [number, number][];
};

const BLOCK_RE = /<!--\s+(\/)?wp:([a-z][a-z0-9_-]*\/)?([a-z][a-z0-9_-]*)\s+(\{(?:(?!-->).)*?\}\s+)?(\/)?-->/gs;

export function parseBlocks(content: string): Block[] {
  const root: Block = { name: '', attrs: {}, attrsStart: -1, attrsEnd: -1, inner: [], html: [] };
  const stack: { block: Block; htmlFrom: number }[] = [{ block: root, htmlFrom: 0 }];
  BLOCK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BLOCK_RE.exec(content))) {
    const [whole, closer, ns, name, json, selfClose] = m;
    const top = stack[stack.length - 1];
    const fullName = `${ns ?? 'core/'}${name}`;
    if (closer) {
      if (stack.length > 1 && top.block.name === fullName) {
        top.block.html.push([top.htmlFrom, m.index]);
        stack.pop();
        stack[stack.length - 1].htmlFrom = m.index + whole.length;
      }
      continue;
    }
    let attrs: Record<string, unknown> = {};
    let attrsStart = -1;
    let attrsEnd = -1;
    if (json) {
      const trimmed = json.trimEnd();
      attrsStart = m.index + whole.indexOf(json);
      attrsEnd = attrsStart + trimmed.length;
      try {
        attrs = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        attrs = {};
      }
    }
    const block: Block = { name: fullName, attrs, attrsStart, attrsEnd, inner: [], html: [] };
    top.block.html.push([top.htmlFrom, m.index]);
    top.block.inner.push(block);
    if (selfClose) {
      top.htmlFrom = m.index + whole.length;
    } else {
      top.htmlFrom = m.index + whole.length;
      stack.push({ block, htmlFrom: m.index + whole.length });
    }
  }
  return root.inner;
}

type Span = { start: number; end: number; text: string };

/** Trozos de texto (no vacíos) y valores de href dentro de un tramo de HTML, con su posición en el texto original. */
function htmlSpans(content: string, ranges: [number, number][]): { texts: Span[]; hrefs: Span[] } {
  const texts: Span[] = [];
  const hrefs: Span[] = [];
  for (const [a, b] of ranges) {
    const chunk = content.slice(a, b);
    const tagRe = /<[^>]*>/g;
    let last = 0;
    let t: RegExpExecArray | null;
    const pushText = (from: number, to: number) => {
      const raw = chunk.slice(from, to);
      if (!raw.trim()) return;
      const lead = raw.length - raw.trimStart().length;
      const trail = raw.length - raw.trimEnd().length;
      texts.push({ start: a + from + lead, end: a + to - trail, text: raw.trim() });
    };
    while ((t = tagRe.exec(chunk))) {
      pushText(last, t.index);
      const href = /\bhref="([^"]*)"/.exec(t[0]);
      if (href && /^<a\b/i.test(t[0])) {
        const off = t.index + t[0].indexOf(href[0]) + 6;
        hrefs.push({ start: a + off, end: a + off + href[1].length, text: href[1] });
      }
      last = t.index + t[0].length;
    }
    pushText(last, chunk.length);
  }
  return { texts, hrefs };
}

/** Rutas de los textos de un bloque divi/* (hojas de texto dentro de «innerContent»). */
function diviAttrLeaves(attrs: unknown, prefix = ''): { path: string; value: string }[] {
  const out: { path: string; value: string }[] = [];
  if (!attrs || typeof attrs !== 'object') return out;
  for (const [k, v] of Object.entries(attrs as Record<string, unknown>)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      if (/(^|\.)innerContent\./.test(p) && v.trim()) out.push({ path: p, value: v });
    } else if (v && typeof v === 'object' && !Array.isArray(v)) out.push(...diviAttrLeaves(v, p));
  }
  return out;
}

function walkBlocks(blocks: Block[], fn: (b: Block, path: string) => void, prefix = ''): void {
  blocks.forEach((b, i) => {
    const path = prefix ? `${prefix}.${i}` : String(i);
    fn(b, path);
    walkBlocks(b.inner, fn, path);
  });
}

function blockNodes(content: string): EditableNode[] {
  const out: EditableNode[] = [];
  walkBlocks(parseBlocks(content), (b, path) => {
    const id = `gb:${path}`;
    if (b.name.startsWith('divi/')) {
      for (const leaf of diviAttrLeaves(b.attrs)) out.push({ id, tipo: b.name, campo: `attr:${leaf.path}`, texto: leaf.value, hash: textHash(leaf.value) });
      return;
    }
    if (b.inner.length) return; // solo bloques hoja: en los contenedores, el texto vive en los hijos
    const { texts, hrefs } = htmlSpans(content, b.html);
    texts.forEach((s, n) => out.push({ id, tipo: b.name, campo: `texto:${n}`, texto: s.text, hash: textHash(s.text) }));
    hrefs.forEach((s, n) => out.push({ id, tipo: b.name, campo: `href:${n}`, texto: s.text, hash: textHash(s.text) }));
  });
  return out;
}

/** Igual que serialize_block_attributes() de WordPress: JSON con «--», «<», «>», «&» y comillas escapados. */
export function serializeBlockAttributes(attrs: Record<string, unknown>): string {
  return JSON.stringify(attrs)
    .replace(/--/g, '\\u002d\\u002d')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\\"/g, '\\u0022');
}

function escText(s: string): string {
  return s.replace(/&(?![a-z]+;|#\d+;)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// --- Divi 4 (shortcodes) -------------------------------------------------------------------------------------------
export const DIVI4_ATTRS = ['title', 'heading', 'subhead', 'button_text', 'button_one_text', 'button_two_text', 'alt', 'button_url', 'url'];
const DIVI4_URL_ATTRS = new Set(['button_url', 'url']);

type Shortcode = { tag: string; ordinal: number; attrs: { name: string; start: number; end: number; value: string }[]; body: [number, number] | null; children: number };

/** Shortcodes et_pb_* en orden de aparición (el mismo orden que recorre el plugin con get_shortcode_regex). */
export function parseDivi4(content: string): Shortcode[] {
  const out: Shortcode[] = [];
  const open: { sc: Shortcode; bodyFrom: number }[] = [];
  const re = /\[(\/)?(et_pb_[a-z0-9_]+)((?:\s+[a-z0-9_-]+="[^"]*")*)\s*(\/)?\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const [whole, closer, tag, attrStr, selfClose] = m;
    if (closer) {
      for (let i = open.length - 1; i >= 0; i--) {
        if (open[i].sc.tag === tag) {
          open[i].sc.body = [open[i].bodyFrom, m.index];
          open.splice(i);
          break;
        }
      }
      continue;
    }
    if (open.length) open[open.length - 1].sc.children++;
    const attrs: Shortcode['attrs'] = [];
    const attrRe = /([a-z0-9_-]+)="([^"]*)"/g;
    let a: RegExpExecArray | null;
    const base = m.index + 1 + tag.length;
    while ((a = attrRe.exec(attrStr))) {
      const valueStart = base + a.index + a[1].length + 2;
      attrs.push({ name: a[1], start: valueStart, end: valueStart + a[2].length, value: a[2] });
    }
    const sc: Shortcode = { tag, ordinal: out.length, attrs, body: null, children: 0 };
    out.push(sc);
    if (!selfClose) open.push({ sc, bodyFrom: m.index + whole.length });
  }
  return out;
}

const decodeDiviAttr = (v: string) => v.replace(/%22/g, '"').replace(/%91/g, '[').replace(/%93/g, ']');
const encodeDiviAttr = (v: string) => v.replace(/"/g, '%22').replace(/\[/g, '%91').replace(/\]/g, '%93');

function divi4Nodes(content: string): EditableNode[] {
  const out: EditableNode[] = [];
  for (const sc of parseDivi4(content)) {
    const id = `d4:${sc.ordinal}`;
    for (const a of sc.attrs) {
      if (!DIVI4_ATTRS.includes(a.name) || !a.value.trim()) continue;
      const v = decodeDiviAttr(a.value);
      out.push({ id, tipo: sc.tag, campo: `attr:${a.name}`, texto: v, hash: textHash(v) });
    }
    if (sc.body && sc.children === 0) {
      const body = content.slice(sc.body[0], sc.body[1]);
      if (body.trim()) out.push({ id, tipo: sc.tag, campo: 'contenido', texto: body.trim(), hash: textHash(body.trim()) });
    }
  }
  return out;
}

// --- API pública ----------------------------------------------------------------------------------------------------

export function extractNodes(p: PageInput, builder: Builder = detectBuilder(p)): EditableNode[] {
  switch (builder) {
    case 'elementor':
      return elementorNodes(p.elementorData);
    case 'divi4':
      return divi4Nodes(p.content);
    case 'divi5':
    case 'gutenberg':
      return blockNodes(p.content);
    default:
      return [];
  }
}

/** Valida y aplica un parche. No escribe nada: devuelve el contenido nuevo (el plugin lo guarda con la API de cada maquetador). */
export function applyPatch(p: PageInput, ops: PatchOp[], builder: Builder = detectBuilder(p)): PatchResult {
  const errores: string[] = [];
  if (!Array.isArray(ops) || !ops.length) return { ok: false, errores: ['El parche está vacío.'] };
  if (ops.length > MAX_PATCH_OPS) return { ok: false, errores: [`Como mucho ${MAX_PATCH_OPS} cambios por parche.`] };
  if (builder === 'clasico') return { ok: false, errores: ['Esta página no usa un maquetador conocido: no hay nodos editables.'] };
  const nodes = extractNodes(p, builder);
  const seen = new Set<string>();
  for (const op of ops) {
    const key = `${op.id}|${op.campo}`;
    if (seen.has(key)) errores.push(`${key}: repetido en el parche.`);
    seen.add(key);
    if (typeof op.valor_nuevo !== 'string' || op.valor_nuevo.length > MAX_VALUE_LEN) errores.push(`${key}: valor no válido.`);
    const node = nodes.find((n) => n.id === op.id && n.campo === op.campo);
    if (!node) errores.push(`${key}: no existe ese nodo editable (vuelve a leer el esquema).`);
    else if (node.hash !== op.hash_anterior) errores.push(`${key}: el texto cambió desde que se leyó (hash distinto). Vuelve a leer el esquema.`);
  }
  if (errores.length) return { ok: false, errores };

  if (builder === 'elementor') {
    const tree = parseElementor(p.elementorData)!;
    const cambios: PatchChange[] = [];
    for (const op of ops) {
      const kind = ELEMENTOR_FIELDS[op.campo];
      const clean = kind ? cleanForField(kind, op.valor_nuevo) : null;
      if (clean === null) return { ok: false, errores: [`${op.id}|${op.campo}: valor no permitido (URL no segura o campo no editable).`] };
      walkElementor(tree, (el) => {
        if (`el:${el.id}` === op.id && el.settings) {
          const antes = String(getPath(el.settings, op.campo));
          setPath(el.settings, op.campo, clean);
          cambios.push({ id: op.id, campo: op.campo, antes, despues: clean });
        }
      });
    }
    return { ok: true, builder, cambios, output: { elementorData: JSON.stringify(tree) } };
  }

  // Bloques y shortcodes: sustituciones por posición en el texto original, de atrás hacia delante.
  type Rep = { start: number; end: number; value: string; change: PatchChange };
  const reps: Rep[] = [];
  if (builder === 'divi4') {
    const scs = parseDivi4(p.content);
    for (const op of ops) {
      const sc = scs[Number(op.id.slice(3))];
      if (op.campo === 'contenido' && sc?.body) {
        const raw = p.content.slice(sc.body[0], sc.body[1]);
        const lead = raw.length - raw.trimStart().length;
        const trail = raw.length - raw.trimEnd().length;
        const value = sanitizeHtml(op.valor_nuevo).replace(/\[/g, '&#91;').replace(/\]/g, '&#93;');
        reps.push({ start: sc.body[0] + lead, end: sc.body[1] - trail, value, change: { id: op.id, campo: op.campo, antes: raw.trim(), despues: value } });
      } else if (op.campo.startsWith('attr:') && sc) {
        const name = op.campo.slice(5);
        const a = sc.attrs.find((x) => x.name === name);
        if (!a) continue;
        if (DIVI4_URL_ATTRS.has(name) && !safeUrl(op.valor_nuevo)) return { ok: false, errores: [`${op.id}|${op.campo}: URL no segura.`] };
        const value = encodeDiviAttr(DIVI4_URL_ATTRS.has(name) ? op.valor_nuevo.trim() : plainText(op.valor_nuevo));
        reps.push({ start: a.start, end: a.end, value, change: { id: op.id, campo: op.campo, antes: decodeDiviAttr(a.value), despues: decodeDiviAttr(value) } });
      }
    }
  } else {
    const blocks: { b: Block; path: string }[] = [];
    walkBlocks(parseBlocks(p.content), (b, path) => blocks.push({ b, path }));
    const attrEdits = new Map<Block, { attrs: Record<string, unknown>; changes: PatchChange[] }>();
    for (const op of ops) {
      const found = blocks.find((x) => `gb:${x.path}` === op.id);
      if (!found) continue;
      const { b } = found;
      if (op.campo.startsWith('attr:')) {
        const entry = attrEdits.get(b) ?? { attrs: JSON.parse(JSON.stringify(b.attrs)) as Record<string, unknown>, changes: [] };
        const path = op.campo.slice(5);
        const antes = String(getPath(entry.attrs, path));
        // Enlaces: solo URL segura. «…desktop.value» es contenido enriquecido (párrafos); el resto, texto con formato en línea.
        const isUrl = /url$/i.test(path);
        if (isUrl && !safeUrl(op.valor_nuevo)) return { ok: false, errores: [`${op.id}|${op.campo}: URL no segura.`] };
        const value = isUrl ? op.valor_nuevo.trim() : sanitizeHtml(op.valor_nuevo, /\.value$/.test(path) ? BLOCK_TAGS : INLINE_TAGS);
        setPath(entry.attrs, path, value);
        entry.changes.push({ id: op.id, campo: op.campo, antes, despues: value });
        attrEdits.set(b, entry);
        continue;
      }
      const [what, nStr] = op.campo.split(':');
      const spans = htmlSpans(p.content, b.html);
      const span = (what === 'href' ? spans.hrefs : spans.texts)[Number(nStr)];
      if (!span) continue;
      if (what === 'href' && !safeUrl(op.valor_nuevo)) return { ok: false, errores: [`${op.id}|${op.campo}: URL no segura.`] };
      const value = what === 'href' ? op.valor_nuevo.trim().replace(/"/g, '%22') : escText(op.valor_nuevo);
      reps.push({ start: span.start, end: span.end, value, change: { id: op.id, campo: op.campo, antes: span.text, despues: value } });
    }
    for (const [b, e] of attrEdits) {
      reps.push({ start: b.attrsStart, end: b.attrsEnd, value: serializeBlockAttributes(e.attrs), change: e.changes[0] });
      // Las demás modificaciones del mismo bloque van en la misma sustitución.
      for (const c of e.changes.slice(1)) reps.push({ start: -1, end: -1, value: '', change: c });
    }
  }
  let content = p.content;
  const real = reps.filter((r) => r.start >= 0).sort((a, b) => b.start - a.start);
  for (let i = 1; i < real.length; i++) if (real[i].end > real[i - 1].start) return { ok: false, errores: ['Dos cambios se solapan en el mismo texto.'] };
  for (const r of real) content = content.slice(0, r.start) + r.value + content.slice(r.end);
  return { ok: true, builder, cambios: reps.map((r) => r.change), output: { content } };
}

/** Esquema compacto para el modelo: una línea por nodo, texto recortado (ahorra tokens). */
/** Texto de un nodo dentro del bloque <datos_web>: nadie puede cerrar ni abrir el delimitador desde la web. */
const fenceSafe = (t: string) => t.replace(/<(\/?\s*datos_web)/gi, '&lt;$1').replace(/\s+/g, ' ');

export function compactSchema(nodes: EditableNode[], maxText = 160): string {
  return nodes.map((n) => [n.id, n.campo, n.tipo, n.hash, n.texto.slice(0, maxText)].map(fenceSafe).join(' | ')).join('\n');
}

/**
 * Etiquetas y atributos que tenía el texto anterior y que el saneado quita del nuevo (p. ej. «<a target>», «<img>» o
 * «<span style>»). El saneado reescribe el campo entero, así que quien aprueba tiene que verlo antes.
 */
export function markupLost(antes: string, despues: string): string[] {
  const sig = (html: string) => {
    const out = new Set<string>();
    for (const m of html.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g)) {
      const tag = m[1].toLowerCase();
      out.add(`<${tag}>`);
      for (const a of m[2].matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=/g)) out.add(`<${tag} ${a[1].toLowerCase()}>`);
    }
    return out;
  };
  const after = sig(despues);
  return [...sig(antes)].filter((x) => !after.has(x));
}
