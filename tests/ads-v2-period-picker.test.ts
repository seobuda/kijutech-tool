// R2 / D2 · selector de fechas común: lo elegido sigue lo pedido y el texto dice qué días cuentan las cifras.
// Se comprueba el HTML de servidor. Limitación: el «Cargando…» de la navegación, el foco y los clics con teclas necesitan
// un navegador y NO quedan cubiertos aquí.
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ path: '/dashboard/ads/cuenta', search: '' }));

vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return {
    default: (props: Record<string, unknown>) => {
      const rest = { ...props };
      delete rest.scroll;
      delete rest.prefetch;
      return createElement('a', rest);
    }
  };
});
vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: () => undefined })
}));

import { PeriodPicker } from '@/app/(dashboard)/dashboard/ads/_ui/period-picker';
import { parsePeriod } from '@/lib/ads/datos';
import { day, dayRange } from '@/lib/ads/format';
import { maturePeriod, type PeriodQuery } from '@/lib/ads/periodo';

// Por si el JSX se compila con el modo clásico (React.createElement).
vi.stubGlobal('React', React);

const TODAY = '2026-12-21';
const ROLLING = `30 días hasta el ${day('2026-12-18')}, sin los 2 últimos días`;
type Props = React.ComponentProps<typeof PeriodPicker>;

const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]*>/g, '')).trim();
const attr = (attrs: string, name: string) => {
  const found = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs);
  return found ? decode(found[1]) : null;
};

function render(props: Props) {
  const html = renderToStaticMarkup(React.createElement(PeriodPicker, props));
  const links = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    label: text(m[2]),
    url: new URL(attr(m[1], 'href') ?? '', 'https://example.test'),
    current: attr(m[1], 'aria-current')
  }));
  return {
    all: text(html),
    status: text(/<span[^>]*role="status"[^>]*>([\s\S]*?)<\/span>/.exec(html)?.[1] ?? ''),
    summary: text(/<summary[^>]*id="periodo-selector"[^>]*>([\s\S]*?)<\/summary>/.exec(html)?.[1] ?? ''),
    dates: [...html.matchAll(/<input\b([^>]*)>/g)].map((m) => attr(m[1], 'value')),
    labels: links.map((l) => l.label),
    link: (label: string) => {
      const found = links.find((l) => l.label === label);
      if (!found) throw new Error(`No está el enlace «${label}»`);
      return found;
    }
  };
}

/** Como una pantalla migrada: en `period` llega a propósito el periodo efectivo, no el pedido. */
function renderMature(q: PeriodQuery, extra: Partial<Props> = {}, today = TODAY) {
  const maturity = maturePeriod(q, today);
  return render({ period: maturity.effective ?? maturity.requested, maturity, today, ...extra });
}

describe('PeriodPicker', () => {
  beforeEach(() => {
    nav.search = '';
  });

  it('sin maturity: conserva fechas y comparación de siempre y dice que incluye días que aún no cuentan', () => {
    const out = render({ period: parsePeriod({ p: '30' }, TODAY), today: TODAY });
    expect(out.summary).toContain(dayRange('2026-11-21', '2026-12-20'));
    expect(out.status).toBe(`30 días · frente a ${dayRange('2026-10-22', '2026-11-20')} · incluye días que aún no cuentan`);
  });

  it('con maturity: rotula la regla R2 y la comparación madura, sin ese aviso', () => {
    const out = renderMature({ p: '30' });
    expect(out.summary).toBe('Cambiar periodo, Últimos 30 días');
    expect(out.status).toBe(`${ROLLING} · frente a ${dayRange('2026-10-20', '2026-11-18')}`);
    expect(out.all).not.toContain('aún no cuentan');
  });

  it('fechas a mano: los campos guardan lo pedido y el texto da el rango recortado', () => {
    const out = renderMature({ desde: '2026-12-01', hasta: '2026-12-20' });
    expect(out.dates).toEqual(['2026-12-01', '2026-12-20']);
    expect(out.summary).toContain(dayRange('2026-12-01', '2026-12-20'));
    expect(out.status).toContain(`${dayRange('2026-12-01', '2026-12-18')}, sin los 2 últimos días`);
    expect(out.all).toContain('Puedes elegir hasta 400 días.');
    expect(out.all).not.toContain('acaban ayer');
  });

  it('«No comparar» conserva las fechas pedidas y los demás parámetros, y quita los de `drop`', () => {
    nav.search = 'desde=2026-12-01&hasta=2026-12-20&campaña=123&nivel=grupos&revisar=1&dia=2026-12-10';
    const { url } = renderMature({ desde: '2026-12-01', hasta: '2026-12-20' }, { drop: ['dia'] }).link('No comparar');
    expect(url.pathname).toBe(nav.path);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      desde: '2026-12-01', hasta: '2026-12-20', comparar: '0', campaña: '123', nivel: 'grupos', revisar: '1'
    });
  });

  it('una opción rápida sustituye las fechas a mano y conserva la vista', () => {
    nav.search = 'desde=2026-12-01&hasta=2026-12-20&nivel=grupos';
    const { url } = renderMature({ desde: '2026-12-01', hasta: '2026-12-20' }).link('7 días');
    expect(Object.fromEntries(url.searchParams)).toEqual({ p: '7', nivel: 'grupos' });
  });

  it('comparar=0: dice «sin comparar», lo mantiene al cambiar de periodo y deja volver a comparar', () => {
    nav.search = 'p=30&comparar=0';
    const out = renderMature({ p: '30', comparar: '0' });
    expect(out.status).toBe(`${ROLLING} · sin comparar`);
    expect(out.link('30 días').current).toBe('true');
    expect(out.link('14 días').url.search).toBe('?p=14&comparar=0');
    expect(out.link('Comparar con el periodo anterior').url.search).toBe('?p=30');
  });

  it('compare=false: ni enlace ni rótulo de comparación', () => {
    const out = renderMature({ p: '30' }, { compare: false });
    expect(out.status).toBe(ROLLING);
    expect(out.labels).toHaveLength(6);
    expect(out.all).not.toMatch(/comparar|frente a/i);
  });

  it('sin días maduros: solo lo dice, sin comparación, y se puede cambiar de periodo', () => {
    const out = renderMature({ p: 'mes' }, {}, '2026-12-02');
    expect(out.summary).toBe('Cambiar periodo, Este mes');
    expect(out.status).toBe('Sin días maduros');
    expect(out.all).not.toContain('frente a');
    expect(out.link('Mes pasado').url.search).toBe('?p=mes_pasado');
  });

  describe('con periodContext (Todas las cuentas: cada cuenta con su «hoy»)', () => {
    // Rótulos ficticios: aquí se prueba que el selector los respeta, no cómo los redacta la cartera.
    const LABEL = 'Días maduros de cada cuenta';
    const COMPARISON = 'cada cuenta frente a su periodo anterior';

    /** Como Cartera: lo pedido y el rótulo agregado, con o sin la madurez de la agencia (Madrid). */
    function renderCartera(q: PeriodQuery, comparison: string | null, extra: Partial<Props> = {}, today = TODAY) {
      return render({ period: maturePeriod(q, today).requested, periodContext: { label: LABEL, comparison }, today, ...extra });
    }

    it('Madrid sin días maduros y Tokio con ellos: manda el rótulo agregado y se sigue eligiendo este mes', () => {
      nav.search = 'p=mes&vista=cliente';
      const instant = new Date('2026-12-03T16:00:00Z');
      const localDay = (timeZone: string) => new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
      const madridDay = localDay('Europe/Madrid');
      const madrid = maturePeriod({ p: 'mes' }, madridDay);
      const tokyo = maturePeriod({ p: 'mes' }, localDay('Asia/Tokyo'));
      expect(madrid).toMatchObject({ status: 'pending', effective: null });
      expect(tokyo).toMatchObject({ status: 'ready', effective: { from: '2026-12-01', to: '2026-12-01' } });

      for (const maturity of [madrid, undefined]) {
        const out = renderCartera({ p: 'mes' }, COMPARISON, { maturity }, madridDay);
        expect(out.status).toBe(`${LABEL} · ${COMPARISON}`);
        expect(out.all).not.toContain('Sin días maduros');
        expect(out.all).not.toContain('aún no cuentan');
        expect(out.all).not.toContain(dayRange(madrid.requested.prevFrom, madrid.requested.prevTo));
        expect(out.summary).toBe('Cambiar periodo, Este mes');
        expect(Object.fromEntries(out.link('Mes pasado').url.searchParams)).toEqual({ p: 'mes_pasado', vista: 'cliente' });
        expect(Object.fromEntries(out.link('No comparar').url.searchParams)).toEqual({ p: 'mes', comparar: '0', vista: 'cliente' });
      }
    });

    it('fechas a mano: campos, título y enlaces guardan lo pedido aunque el rótulo sea otro', () => {
      nav.search = 'desde=2026-12-01&hasta=2026-12-20';
      const out = renderCartera({ desde: '2026-12-01', hasta: '2026-12-20' }, COMPARISON);
      expect(out.dates).toEqual(['2026-12-01', '2026-12-20']);
      expect(out.summary).toContain(dayRange('2026-12-01', '2026-12-20'));
      expect(out.status).toBe(`${LABEL} · ${COMPARISON}`);
      expect(out.all).toContain('Las cifras excluyen hoy y los dos últimos días cerrados.');
      expect(Object.fromEntries(out.link('No comparar').url.searchParams)).toEqual({ desde: '2026-12-01', hasta: '2026-12-20', comparar: '0' });
    });

    it('sin comparación en el contexto: no se inventa un periodo anterior, aunque la agencia sí lo tenga', () => {
      const maturity = maturePeriod({ p: '30' }, TODAY);
      expect(maturity.effective?.compare).toBe(true);
      for (const m of [maturity, undefined]) {
        const out = renderCartera({ p: '30' }, null, { maturity: m });
        expect(out.status).toBe(LABEL);
        expect(out.all).not.toContain('frente a');
      }
    });

    it.each([{ comparison: COMPARISON }, { comparison: null }])('comparar=0 dice «sin comparar» con comparación de contexto $comparison', ({ comparison }) => {
      nav.search = 'p=mes&comparar=0';
      const out = renderCartera({ p: 'mes', comparar: '0' }, comparison);
      expect(out.status).toBe(`${LABEL} · sin comparar`);
      expect(out.all).not.toContain(COMPARISON);
      expect(out.link('Mes pasado').url.search).toBe('?p=mes_pasado&comparar=0');
      expect(out.link('Comparar con el periodo anterior').url.search).toBe('?p=mes');
    });

    it('compare=false: no enseña la comparación del contexto ni ofrece comparar', () => {
      for (const q of [{ p: '30' }, { p: '30', comparar: '0' }]) {
        const out = renderCartera(q, COMPARISON, { compare: false });
        expect(out.status).toBe(LABEL);
        expect(out.labels).toHaveLength(6);
        expect(out.all).not.toMatch(/comparar|frente a/i);
      }
    });
  });
});
