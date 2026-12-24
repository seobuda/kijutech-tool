// Arreglos del bloque C de usabilidad (docs/ux/PRUEBAS-UX-PERFILES-11DIC.md, «Veredicto del juez (Fable)», «Aplicar ya»).
// Pruebas puras y de código fuente: no tocan la base de datos ni la red.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { foreignChangeLine, type ChangeIn } from '@/lib/ads/finding-rules';
import { changeFieldLabel, changeLabel } from '@/lib/ads/glossary';
import { telHref } from '@/lib/core/client-rules';

const ROOT = process.cwd();
const src = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n'); // la copia de trabajo en Windows puede venir con CRLF
const ADS = 'app/(dashboard)/dashboard/ads';
const OPS = 'app/(dashboard)/dashboard/operaciones';

// --- Contraste WCAG desde oklch (misma fórmula con la que el juez recalculó) ---------------------------------------------
function oklchToLinear([L, C, h]: number[]): number[] {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ].map((v) => Math.min(1, Math.max(0, v)));
}
const luminance = (c: number[]) => {
  const [r, g, b] = oklchToLinear(c);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (x: number[], y: number[]) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};
/** Valor oklch de una variable del bloque `:root` (tema claro) de globals.css. */
function rootToken(css: string, name: string): number[] {
  const start = css.search(/^:root \{/m);
  const root = css.slice(start, css.indexOf('\n.dark {', start));
  const m = root.match(new RegExp(`--${name}:\\s*oklch\\(([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\)`));
  if (!m) throw new Error(`No encuentro --${name} en :root`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Valor oklch de una variable del bloque `.dark` (tema oscuro) de globals.css. */
function darkToken(css: string, name: string): number[] {
  const start = css.indexOf('\n.dark {');
  const dark = css.slice(start, css.indexOf('\n}', start));
  const m = dark.match(new RegExp(`--${name}:\\s*oklch\\(([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\)`));
  if (!m) throw new Error(`No encuentro --${name} en .dark`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
/** Color `fg` con opacidad `alpha` sobre `bg`, mezclado en sRGB como lo pinta el navegador (p. ej. `hover:bg-brand/90`). */
function over(fg: number[], alpha: number, bg: number[]): number[] {
  const enc = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  const dec = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const f = oklchToLinear(fg).map(enc);
  const b = oklchToLinear(bg).map(enc);
  return f.map((v, i) => dec(alpha * v + (1 - alpha) * b[i]));
}
const lumLinear = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const contrastLinear = (x: number[], y: number[]) => {
  const [hi, lo] = [lumLinear(x), lumLinear(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};

describe('Tanda 2 (H-01): el naranja de marca llega a 4,5:1 en claro y en oscuro', () => {
  const css = src('app/globals.css');
  const WHITE = [1, 0, 0];
  const L = (n: string) => rootToken(css, n);
  const D = (n: string) => darkToken(css, n);

  it('claro: --brand es el tono aprobado por Enric (≈ #c23800)', () => {
    expect(L('brand')).toEqual([0.54, 0.19, 44]);
  });
  it('claro: texto blanco y --brand-foreground sobre --brand (botones), también con el hover bg-brand/90', () => {
    expect(contrast(WHITE, L('brand'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(L('brand-foreground'), L('brand'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastLinear(oklchToLinear(WHITE), over(L('brand'), 0.9, L('card')))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['card', 'background', 'muted', 'brand-soft', 'sidebar'])('claro: texto --brand (enlaces, insignias) sobre --%s', (bg) => {
    expect(contrast(L('brand'), L(bg))).toBeGreaterThanOrEqual(4.5);
  });
  it('claro: texto --brand sobre los fondos suaves bg-brand/5 y bg-brand/10 (pestañas y píldoras activas)', () => {
    for (const a of [0.05, 0.1]) expect(contrastLinear(oklchToLinear(L('brand')), over(L('brand'), a, L('card')))).toBeGreaterThanOrEqual(4.5);
  });
  it('oscuro: el blanco sobre --brand NO llega (por eso la regla de abajo), --brand-foreground sí, también en hover', () => {
    expect(contrast(WHITE, D('brand'))).toBeLessThan(4.5);
    expect(contrast(D('brand-foreground'), D('brand'))).toBeGreaterThanOrEqual(4.5);
    for (const bg of ['card', 'background']) expect(contrastLinear(oklchToLinear(D('brand-foreground')), over(D('brand'), 0.9, D(bg)))).toBeGreaterThanOrEqual(4.5);
  });
  it('oscuro: los botones `bg-brand text-white` pasan a --brand-foreground con una regla fuera de @layer', () => {
    expect(css).toMatch(/\n\.dark \.bg-brand\.text-white \{\n\s*color: var\(--brand-foreground\);\n\}/);
    // Fuera de capa: la regla no puede estar dentro de un bloque @layer (perdería frente a la utilidad text-white).
    // Entre el último `@layer … {` anterior y la regla tiene que cerrarse ese bloque (una «}» en la columna 0).
    const at = css.indexOf('\n.dark .bg-brand.text-white');
    const lastLayer = css.lastIndexOf('\n@layer ', at);
    expect(lastLayer).toBeGreaterThan(0);
    expect(css.slice(lastLayer, at)).toMatch(/\n\}\n/);
  });
  it.each(['card', 'background', 'muted', 'popover', 'brand-soft', 'sidebar', 'sidebar-accent'])('oscuro: texto --brand sobre --%s', (bg) => {
    expect(contrast(D('brand'), D(bg))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('Foco del teclado y contador urgente (24 dic 2026)', () => {
  const css = src('app/globals.css');
  /** --ring con su opacidad, si la lleva. */
  const ring = (dark: boolean): { c: number[]; a: number } => {
    const start = dark ? css.indexOf('\n.dark {') : css.search(/^:root \{/m);
    const m = css.slice(start).match(/--ring:\s*oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/)!;
    return { c: [Number(m[1]), Number(m[2]), Number(m[3])], a: m[4] ? Number(m[4]) : 1 };
  };
  it.each(['card', 'background', 'sidebar'])('el foco llega a 3:1 sobre --%s, en claro y en oscuro, con su opacidad compuesta', (bg) => {
    for (const dark of [false, true]) {
      const { c, a } = ring(dark);
      const back = dark ? darkToken(css, bg) : rootToken(css, bg);
      expect(contrastLinear(over(c, a, back), oklchToLinear(back)), dark ? 'oscuro' : 'claro').toBeGreaterThanOrEqual(3);
    }
  });
  it('ni el contorno de base ni el anillo de botones y campos se quedan a la mitad', () => {
    expect(css).toMatch(/@apply outline-ring;/);
    expect(css).toMatch(/\n\.focus-visible\\:ring-ring\\\/50:focus-visible:not\(\[aria-invalid='true'\]\) \{\n\s*--tw-ring-color: var\(--ring\);/);
  });
  it('oscuro: el texto sobre --destructive pasa a oscuro (4,5:1), salvo en el botón que rebaja el fondo, donde vale el blanco', () => {
    expect(css).toMatch(/\n\.dark \.bg-destructive\.text-white:not\(\[class\*='dark:bg-destructive\/'\]\) \{\n\s*color: var\(--brand-foreground\);/);
    expect(contrast(darkToken(css, 'brand-foreground'), darkToken(css, 'destructive'))).toBeGreaterThanOrEqual(4.5);
    expect(src('components/ui/button.tsx')).toContain('dark:bg-destructive/60');
    for (const bg of ['card', 'background', 'popover']) expect(contrastLinear(oklchToLinear([1, 0, 0]), over(darkToken(css, 'destructive'), 0.6, darkToken(css, bg)))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('Texto de estado sobre su fondo suave en oscuro (24 dic 2026)', () => {
  const css = src('app/globals.css');
  it.each(['success', 'destructive', 'info'])('--%s llega a 4,5:1', (name) => {
    expect(contrast(darkToken(css, name), darkToken(css, `${name}-soft`))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('H-04: colores de estado con contraste AA en el tema claro', () => {
  const css = src('app/globals.css');
  const WHITE = [1, 0, 0];
  it.each(['success', 'destructive', 'info'])('--%s llega a 4,5:1 sobre blanco y sobre su fondo suave', (name) => {
    const c = rootToken(css, name);
    expect(contrast(c, WHITE)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c, rootToken(css, `${name}-soft`))).toBeGreaterThanOrEqual(4.5);
  });
  it('el texto blanco sobre --destructive llega a 4,5:1', () => {
    expect(contrast(rootToken(css, 'destructive-foreground'), rootToken(css, 'destructive'))).toBeGreaterThanOrEqual(4.5);
  });
  it('el gris de texto sin opacidad en Encargos y en los grupos de la barra lateral', () => {
    expect(src(`${OPS}/encargos/page.tsx`)).not.toMatch(/text-muted-foreground\/\d+/);
    expect(src('components/app-shell/app-shell.tsx')).not.toMatch(/text-muted-foreground\/80/);
  });
});

describe('H-02, H-05, H-06: maquetación de Ads y Proyectos', () => {
  it('H-02: el contenedor con scroll de la Cartera es relative (los sr-only absolutos no escapan)', () => {
    // Tanda 2: además con altura máxima y scroll propio, para que la barra horizontal quede a la vista.
    expect(src(`${ADS}/cartera/cartera-table.tsx`)).toMatch(/role="region" aria-label="[^"]+" tabIndex=\{0\} className="relative max-h-\[65dvh\] overflow-auto/);
  });
  it('H-05: «Abrir el hallazgo» y «Ver estos datos» miden al menos 24 px de alto', () => {
    const card = src(`${ADS}/finding-card.tsx`);
    for (const label of ['Abrir el hallazgo', 'Ver estos datos']) {
      const i = card.indexOf(label);
      const link = card.slice(card.lastIndexOf('<Link', i), i);
      expect(link).toMatch(/inline-flex min-h-6 items-center/);
    }
  });
  it('H-05: las bandas de «Por hacer» y los nombres de «Salud de la cartera» miden al menos 24 px', () => {
    expect(src(`${ADS}/hoy-franja.tsx`)).toMatch(/hash: b\.band \}\)\} className=\{cn\('inline-flex min-h-6 items-center/);
    expect(src(`${ADS}/_ui/health-split.tsx`)).toMatch(/href=\{href\(r\.accountId\)\} className="inline-flex min-h-6 items-center/);
  });
  it('H-06: la insignia «sin comprobar desde…» (corta desde el 12 dic) y la rejilla de proyectos no se ensancha', () => {
    // Tanda 2 (12 dic): «sin comprobar» es un estado gris con icono (PA-06), no un aviso naranja.
    expect(src(`${ADS}/finding-card.tsx`)).toMatch(/<UncheckedBadge>sin comprobar desde/);
    expect(src(`${ADS}/finding-card.tsx`)).toMatch(/function UncheckedBadge[\s\S]{0,80}<Badge tone="neutral">/);
  });
  it('recorte del 12 dic: receta plegada (abierta en la pantalla del hallazgo) y Urgente en filas con la primera abierta', () => {
    const card = src(`${ADS}/finding-card.tsx`);
    expect(card).toMatch(/<details open=\{guideOpen \|\| undefined\}/);
    expect(card).toContain('Cómo se resuelve');
    expect(src(`${ADS}/hallazgos/[findingId]/page.tsx`)).toMatch(/<FindingCard f=\{f\} canEdit=\{canEdit\} guideOpen \/>/);
    const hoy = src(`${ADS}/hoy-views.tsx`);
    expect(hoy).toMatch(/export const URGENTE_COMPACTO = true;/);
    expect(hoy).toMatch(/const urgentCard = cardOf\(ctx, URGENTE_COMPACTO, false, true\);/);
    expect(hoy).toMatch(/view\.urgent\.map\(\(f, i\) => urgentCard\(f, i\)\)/);
    expect(src('app/(dashboard)/dashboard/projects/page.tsx')).toMatch(/<ul className="grid grid-cols-1 gap-4/);
  });
});

describe('H-03 a): «Ir a Ajustes ClickUp» solo para administración', () => {
  it('el botón vive en una pieza que lo enseña solo con isAdmin y, si no, dice a quién pedírselo', () => {
    const piece = src(`${OPS}/clickup-admin-action.tsx`);
    expect(piece).toMatch(/if \(!isAdmin\) return/);
    expect(piece).toContain('Pide a un administrador que conecte ClickUp.');
  });
  it.each(['page.tsx', 'nuevo/page.tsx', 'equipo-hoy/page.tsx', 'sync-pending.tsx'])('%s no pinta el enlace a mano', (f) => {
    const code = src(`${OPS}/${f}`);
    expect(code).not.toContain('>Ir a Ajustes ClickUp<');
    expect(code).toContain('<ClickUpAdminAction');
  });
  it.each(['page.tsx', 'nuevo/page.tsx', 'equipo-hoy/page.tsx'])('%s decide el permiso en el servidor con checkPermission(admin)', (f) => {
    expect(src(`${OPS}/${f}`)).toMatch(/isAdmin=\{\(await checkPermission\('admin'\)\)\.ok\}/);
  });
});

describe('Baratos: H-08, H-12, H-19, H-21', () => {
  it('H-08: la fecha límite de Encargos usa el formateador corto, no toLocaleDateString', () => {
    const page = src(`${OPS}/encargos/page.tsx`);
    expect(page).not.toMatch(/toLocaleDateString/);
    expect(page).toMatch(/timeZone: 'UTC', day: 'numeric', month: 'short' \}\);/);
  });
  it('H-12: telHref quita separadores y conserva el +', () => {
    expect(telHref('+34 600 12-34.56')).toBe('tel:+34600123456');
    expect(telHref('(93) 123 45 67')).toBe('tel:931234567');
    expect(telHref('  ')).toBeNull();
    expect(telHref(null)).toBeNull();
    expect(telHref('sin número')).toBeNull();
  });
  it('H-12: con dos números o una extensión no se enlaza (marcaría números pegados)', () => {
    expect(telHref('600 123 123 / 934 000 000')).toBeNull();
    expect(telHref('600123123 ext. 12')).toBeNull();
    expect(telHref('12')).toBeNull();
  });
  it('H-08: la fecha límite lleva el año solo si no es el actual', () => {
    const page = src(`${OPS}/encargos/page.tsx`);
    expect(page).toMatch(/\{r\.dueDate \? fmtDue\(r\.dueDate\) : '—'\}/);
    expect(page).toMatch(/day\.slice\(0, 4\) === thisYear \? fmtDay\.format\(d\) : fmtDayYear\.format\(d\)/);
  });
  it('H-12: los teléfonos de contactos y locales son enlaces', () => {
    const tab = src('app/(dashboard)/dashboard/clientes/[id]/tab-contactos.tsx');
    expect(tab).toMatch(/Tel\. <PhoneLink phone=\{p\.phone\} \/>/);
    expect(tab).toMatch(/Tel\. <PhoneLink phone=\{l\.phone\} \/>/);
  });
  it('H-19: enlace «Saltar al contenido» hacia <main id="contenido">', () => {
    const shell = src('components/app-shell/app-shell.tsx');
    expect(shell).toMatch(/href="#contenido"\s+className="sr-only focus:not-sr-only/);
    expect(shell).toContain('Saltar al contenido');
    expect(shell).toMatch(/<main id="contenido" tabIndex=\{-1\}/);
  });
  it('H-21: «proponlo» sin tilde', () => {
    const view = src('app/(dashboard)/dashboard/conocimiento/conocimiento-view.tsx');
    expect(view).not.toContain('propónlo');
    expect(view).toContain('proponlo');
  });
});

describe('H-07: el cambio ajeno en castellano y con «anterior → nuevo»', () => {
  const base: ChangeIn = {
    changeAt: new Date('2026-11-24T10:00:00Z'),
    userEmail: 'dueno@gmail.com',
    actorClass: 'cliente',
    clientType: null,
    resourceType: 'CAMPAIGN_BUDGET',
    campaignNativeId: '1',
    operation: 'UPDATE',
    changedFields: ['amount_micros'],
    oldValue: { campaignBudget: { amountMicros: '30000000' } },
    newValue: { campaignBudget: { amountMicros: '45000000' } }
  };
  const line = (over: Partial<ChangeIn>, camp: string | null = '«Marca»', cur: string | null = 'EUR') =>
    foreignChangeLine({ ...base, ...over }, '2026-11-24', camp, cur);
  // Identificadores de la API que no deben salir nunca en la línea.
  const API_ID = /[A-Z]{2,}_[A-Z_]+|[a-z]+_[a-z_]+|\b[a-z]+[A-Z][A-Za-z]*\b|\((update|create|remove)\)/;

  it('presupuesto con los dos valores: «presupuesto diario 30 € → 45 €»', () => {
    const l = line({});
    expect(l).toMatch(/^24 nov · Cambio en presupuesto en «Marca»: presupuesto diario 30\s€ → 45\s€$/);
    expect(l).not.toMatch(API_ID);
  });
  it('presupuesto sin cifras: lo dice claro', () => {
    expect(line({ oldValue: null, newValue: null })).toMatch(/cambió el presupuesto \(Google no da la cifra\)$/);
    expect(line({ changedFields: [], oldValue: null, newValue: null })).toMatch(/cambió el presupuesto \(Google no da la cifra\)$/);
  });
  it('en la moneda de la cuenta', () => {
    expect(line({}, null, 'USD')).toMatch(/30,00\sUS\$ → 45,00\sUS\$|30\sUS\$ → 45\sUS\$/);
  });
  it('estado de campaña, CPA objetivo y ROAS objetivo con sus valores', () => {
    expect(line({ resourceType: 'CAMPAIGN', changedFields: ['campaign.status'], oldValue: { campaign: { status: 'ENABLED' } }, newValue: { campaign: { status: 'PAUSED' } } })).toMatch(
      /^24 nov · Cambio en campaña en «Marca»: estado activado → en pausa$/
    );
    expect(
      line({ resourceType: 'CAMPAIGN', changedFields: ['maximize_conversions.target_cpa_micros'], oldValue: { campaign: { maximizeConversions: { targetCpaMicros: '40000000' } } }, newValue: { campaign: { maximizeConversions: { targetCpaMicros: '25000000' } } } })
    ).toMatch(/CPA objetivo 40\s€ → 25\s€$/);
    expect(line({ resourceType: 'CAMPAIGN', changedFields: ['target_roas.target_roas'], oldValue: { campaign: { targetRoas: { targetRoas: 3 } } }, newValue: { campaign: { targetRoas: { targetRoas: 4.5 } } } })).toMatch(
      /ROAS objetivo 300 % → 450 %$/
    );
  });
  it('un campo conocido sin valores sale con su nombre; uno desconocido, como «otro ajuste», nunca el identificador', () => {
    const l = line({ resourceType: 'CAMPAIGN', changedFields: ['network_settings.target_search_network', 'some_weird_field', 'anotherWeirdOne'], oldValue: null, newValue: null });
    expect(l).toMatch(/: socios de búsqueda; otros 2 ajustes$/);
    expect(l).not.toMatch(API_ID);
  });
  it('sin campos ni campaña: solo el qué', () => {
    expect(line({ resourceType: 'AD_GROUP_AD', operation: 'CREATE', changedFields: [], oldValue: null, newValue: null }, null)).toBe('24 nov · Alta de anuncio');
  });
  it('como mucho tres detalles, y «y N más»', () => {
    const l = line({ resourceType: 'CAMPAIGN', changedFields: ['name', 'start_date', 'end_date', 'status', 'tracking_url_template'], oldValue: null, newValue: null });
    expect(l).toMatch(/: nombre; fecha de inicio; fecha de fin y 2 más$/);
  });
  it('un tipo o una operación desconocidos no enseñan el nombre de la API', () => {
    const l = line({ resourceType: 'UNSPECIFIED_THING', operation: 'WEIRD_OP', changedFields: [], oldValue: null, newValue: null }, null);
    expect(l).toBe('24 nov · Cambio en otro elemento');
    expect(line({ resourceType: 'CAMPAIGN', operation: 'REMOVE', changedFields: [], oldValue: null, newValue: null })).toBe('24 nov · Baja de campaña en «Marca»');
  });
  it('el estado no se toma de un sub-recurso anidado', () => {
    const l = line({ resourceType: 'CAMPAIGN', changedFields: ['status'], oldValue: { campaign: { biddingStrategy: { status: 'ENABLED' } } }, newValue: { campaign: { status: 'PAUSED' } } });
    expect(l).toMatch(/: estado, ahora en pausa$/);
  });
  it('el glosario traduce tipos y campos; lo desconocido de campo devuelve null', () => {
    expect(changeLabel('campaign_budget', 'update')).toBe('Cambio en presupuesto');
    expect(changeFieldLabel('campaign.status')).toBe('estado');
    expect(changeFieldLabel('amountMicros')).toBe('presupuesto diario');
    expect(changeFieldLabel('xyz_nada')).toBeNull();
  });
  it('la regla recibe el valor anterior desde la base de datos', () => {
    expect(src('lib/ads/findings-store.ts')).toMatch(/changes: changes\.map\(\(c\) => \(\{[^\n]*oldValue: c\.oldValue \?\? null/);
  });
});
