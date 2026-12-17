// ADS-17-SUBASTAUI · pantalla del informe de subastas (Visibilidad de la cuenta). Datos sintéticos (dominios .example).
//  - Ayudantes puros de auctions-view.tsx: ejemplo utilizable, archivo (nombre, tamaño, BOM), periodo, cifras y fallos.
//  - Pintado con renderToStaticMarkup: plegado, sin datos del servidor, señales, «nuevo», «< 10 %», ver todos.
//  - Lo que no debe hacer: ninguna acción del servidor, red, almacenamiento ni enlaces; integrado solo en Visibilidad.
// Sin base de datos ni red.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AUCTION_MAX_FILE_BYTES,
  AUCTIONS_EXAMPLE_CSV,
  AUCTIONS_LIMITS_TEXT,
  AuctionsReport,
  AuctionsView,
  auctionCellText,
  auctionChangeText,
  auctionFileProblem,
  auctionPeriodText,
  buildAuctionsModel,
  decodeAuctionBytes,
  type AuctionsModel
} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/auctions-view';

const DIR = join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]');
const SRC = readFileSync(join(DIR, 'auctions-view.tsx'), 'utf8');
const paint = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/[  ]/g, ' ');
const okModel = (m: AuctionsModel) => {
  expect(m.ok, m.ok ? '' : m.error).toBe(true);
  return m as Extract<AuctionsModel, { ok: true }>;
};

describe('Subastas · ejemplo sintético utilizable', () => {
  it('se lee en castellano, con dos semanas, tu fila y tres competidores', () => {
    const m = okModel(buildAuctionsModel(AUCTIONS_EXAMPLE_CSV, { scope: 'general', campaign: null }));
    expect(m.analysis.periods).toEqual(['2026-12-01', '2026-12-08']);
    expect(m.analysis.comparedWith).toBe('periodos');
    expect(m.analysis.self).not.toBeNull();
    expect(m.analysis.competitors.map((c) => c.domain).sort()).toEqual(['casa-nueva.example', 'obras-rapidas.example', 'reformas-norte.example']);
    expect(m.columns).toHaveLength(6);
    expect(m.rowsRead).toBe(7);
    expect(m.periodText).toMatch(/^Del .+ al .+ · 2 periodos/);
  });

  it('da las señales esperadas: nuevo, crece, te supera, tu cuota baja y datos parciales', () => {
    const m = okModel(buildAuctionsModel(AUCTIONS_EXAMPLE_CSV, { scope: 'general', campaign: null }));
    const keys = m.analysis.signals.map((s) => `${s.key}:${s.domain ?? '-'}`);
    expect(keys).toEqual(
      expect.arrayContaining([
        'competidor_nuevo:casa-nueva.example',
        'competidor_crece:reformas-norte.example',
        'te_supera:reformas-norte.example',
        'cuota_propia_baja:-',
        'datos_parciales:-'
      ])
    );
    expect(keys.some((k) => k.startsWith('pujan_marca'))).toBe(false);
    expect(m.analysis.signals[0].level).toBe('alto');
  });

  it('en marca avisa de quien puja por la marca (T25)', () => {
    const m = okModel(buildAuctionsModel(AUCTIONS_EXAMPLE_CSV, { scope: 'marca', campaign: null }));
    expect(m.analysis.signals.filter((s) => s.key === 'pujan_marca').map((s) => s.domain).sort()).toEqual(['casa-nueva.example', 'obras-rapidas.example', 'reformas-norte.example']);
  });

  it('solo usa dominios ficticios (.example) y nada parecido a un dato personal', () => {
    expect(AUCTIONS_EXAMPLE_CSV).not.toMatch(/@|\.(com|es|net|org)\b|gclid|\+?\d{9,}/i);
  });
});

describe('Subastas · campaña, segmentos y periodos', () => {
  const byCampaign = [
    'Campaign\tDisplay URL domain\tImpression share\tOverlap rate\tPosition above rate',
    'Marca\tYou\t90.00%\t--\t--',
    'Marca\trival-a.example\t20.00%\t30.00%\t10.00%',
    'Genérica\tYou\t40.00%\t--\t--',
    'Genérica\trival-b.example\t> 90%\t70.00%\t60.00%'
  ].join('\n');

  it('filtra por una campaña existente y descarta una que no viene en el archivo', () => {
    const m = okModel(buildAuctionsModel(byCampaign, { scope: 'general', campaign: 'Genérica' }));
    expect(m.campaigns).toEqual(['Marca', 'Genérica']);
    expect(m.analysis.campaign).toBe('Genérica');
    expect(m.analysis.competitors.map((c) => c.domain)).toEqual(['rival-b.example']);
    const other = okModel(buildAuctionsModel(byCampaign, { scope: 'general', campaign: 'Otra cuenta' }));
    expect(other.analysis.campaign).toBeNull();
    expect(other.analysis.competitors).toHaveLength(2);
  });

  it('sin fechas lo dice; un periodo y periodos no reconocidos se enseñan tal cual', () => {
    expect(auctionPeriodText([])).toMatch(/^Sin fechas/);
    expect(auctionPeriodText(['2026-12-01'])).toMatch(/^Periodo: .*2026/);
    expect(auctionPeriodText(['Q4 raro', 'Q1 raro'])).toContain('Del Q4 raro al Q1 raro');
    const m = okModel(buildAuctionsModel(byCampaign, { scope: 'general', campaign: null }));
    expect(m.periodText).toMatch(/^Sin fechas/);
    expect(m.analysis.comparedWith).toBeNull();
  });
});

describe('Subastas · cifras', () => {
  it('«sin datos», límites y cifras exactas; nunca 0 inventado', () => {
    expect(auctionCellText({ value: null, bound: null })).toBe('sin datos');
    expect(auctionCellText({ value: 0.1, bound: 'lt' }).replace(/[  ]/g, ' ')).toBe('< 10 %');
    expect(auctionCellText({ value: 0.9, bound: 'gt' }).replace(/[  ]/g, ' ')).toBe('> 90 %');
    expect(auctionCellText({ value: 0.452, bound: null }).replace(/[  ]/g, ' ')).toBe('45 %');
  });
  it('cambio en puntos con signo', () => {
    expect(auctionChangeText(null)).toBe('—');
    expect(auctionChangeText(0.122)).toBe('+12 puntos');
    expect(auctionChangeText(-0.138)).toBe('−14 puntos');
    expect(auctionChangeText(0.135)).toBe('+14 puntos');
    expect(auctionChangeText(0.001)).toBe('0 puntos');
  });
  it('los límites que se enseñan son los del importador', () => {
    expect(AUCTIONS_LIMITS_TEXT).toContain('2 MB');
    expect(AUCTIONS_LIMITS_TEXT).toContain('5.000 filas');
    expect(AUCTIONS_LIMITS_TEXT).toContain('300 dominios');
    expect(AUCTIONS_LIMITS_TEXT).toContain('60 periodos');
    expect(AUCTIONS_LIMITS_TEXT).toContain('100 campañas');
  });
});

describe('Subastas · excepciones', () => {
  it('archivo: Excel, extensión rara, vacío y demasiado grande', () => {
    expect(auctionFileProblem('informe.xlsx', 100)).toMatch(/CSV/);
    expect(auctionFileProblem('informe.pdf', 100)).toMatch(/CSV/);
    expect(auctionFileProblem('informe.json', 100)).toMatch(/\.csv/);
    expect(auctionFileProblem('informe.csv', 0)).toMatch(/vacío/);
    expect(auctionFileProblem('informe.csv', AUCTION_MAX_FILE_BYTES + 1)).toMatch(/demasiado grande/);
    expect(auctionFileProblem('Informe.CSV', 1000)).toBeNull();
    expect(auctionFileProblem('informe.tsv', 1000)).toBeNull();
  });

  it('texto: vacío, sin columna de dominio, sin cifras y demasiado grande vuelven como mensaje, sin lanzar', () => {
    for (const bad of ['', '   ', 'hola;adios\n1;2', 'Dominio de la URL visible;Otra\nrival.example;x', `Dominio;Cuota de impresiones\n${'a'.repeat(2_000_001)}`]) {
      const m = buildAuctionsModel(bad, { scope: 'general', campaign: null });
      expect(m.ok).toBe(false);
      if (!m.ok) expect(m.error.length).toBeGreaterThan(5);
    }
  });

  it('una entrada que no es texto no rompe la pantalla', () => {
    const m = buildAuctionsModel(null as unknown as string, { scope: 'general', campaign: null });
    expect(m.ok).toBe(false);
  });

  it('cifras ilegibles y filas sin dominio quedan como avisos, no como ceros', () => {
    const csv = ['Dominio;Cuota de impresiones;Porcentaje de coincidencia', 'Tú;50 %;--', 'rival.example;abc;30 %', 'no es un dominio;10 %;10 %'].join('\n');
    const m = okModel(buildAuctionsModel(csv, { scope: 'general', campaign: null }));
    expect(m.warnings.join(' ')).toMatch(/no se entendieron/);
    expect(m.warnings.join(' ')).toMatch(/sin un dominio válido/);
    expect(m.analysis.competitors[0].metrics.impressionShare.value).toBeNull();
  });

  it('decodifica UTF-8 con BOM y UTF-16 LE/BE como los descarga Google', () => {
    const text = 'Dominio;Cuota de impresiones\nTú;50 %\nrival.example;30 %';
    const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)]);
    const le = new Uint8Array(2 + text.length * 2);
    const be = new Uint8Array(2 + text.length * 2);
    le.set([0xff, 0xfe]);
    be.set([0xfe, 0xff]);
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      le[2 + i * 2] = c & 0xff;
      le[3 + i * 2] = c >> 8;
      be[2 + i * 2] = c >> 8;
      be[3 + i * 2] = c & 0xff;
    }
    for (const bytes of [utf8, le, be]) {
      const m = okModel(buildAuctionsModel(decodeAuctionBytes(bytes), { scope: 'general', campaign: null }));
      expect(m.analysis.competitors.map((c) => c.domain)).toEqual(['rival.example']);
      expect(m.analysis.self).not.toBeNull();
    }
  });

  it('un dominio con HTML no se inyecta: se descarta y React escapa el resto', () => {
    const csv = ['Campaña;Dominio;Cuota de impresiones', '<img src=x onerror=alert(1)>;rival.example;30 %', 'x;<script>alert(1)</script>;20 %'].join('\n');
    const m = okModel(buildAuctionsModel(csv, { scope: 'general', campaign: '<img src=x onerror=alert(1)>' }));
    const html = paint(createElement(AuctionsReport, { model: m }));
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('Subastas · pintado', () => {
  it('el acceso está plegado, vacío al cargar y con el ejemplo y los límites a mano', () => {
    const html = paint(createElement(AuctionsView));
    expect(html.startsWith('<details')).toBe(true);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html).toContain('Competidores en la subasta');
    expect(html).toContain('importar CSV');
    expect(html).toContain('Ver con el ejemplo');
    expect(html).toContain('accept=".csv,.tsv,.txt,text/csv,text/plain"');
    expect(html).toContain('no se guarda ni se sube');
    expect(html).toContain('5.000 filas');
    expect(html).not.toMatch(/<a\s/);
  });

  it('el informe enseña señales, tu fila, «nuevo», «< 10 %» y el cambio de cuota', () => {
    const m = okModel(buildAuctionsModel(AUCTIONS_EXAMPLE_CSV, { scope: 'general', campaign: null }));
    const html = paint(createElement(AuctionsReport, { model: m }));
    expect(html).toContain('Tu cuenta');
    expect(html).toContain('casa-nueva.example');
    expect(html).toContain('nuevo');
    expect(html).toContain('&lt; 10 %');
    expect(html).toContain('Cambio de cuota');
    expect(html).toContain('−12 puntos');
    expect(html).toContain('+12 puntos');
    expect(html).toContain('Competidor nuevo');
    expect(html).toContain('no es la lista completa');
    expect(html).not.toMatch(/<a\s/);
  });

  it('con muchos competidores enseña 15 y ofrece ver todos', () => {
    const lines = ['Dominio;Cuota de impresiones;Porcentaje de coincidencia', 'Tú;50 %;--'];
    for (let i = 0; i < 20; i++) lines.push(`rival-${i}.example;${i + 1} %;${i + 5} %`);
    const m = okModel(buildAuctionsModel(lines.join('\n'), { scope: 'general', campaign: null }));
    const short = paint(createElement(AuctionsReport, { model: m }));
    expect((short.match(/rival-\d+\.example/g) ?? []).length).toBe(15);
    expect(short).toContain('Ver los 20 competidores');
    const all = paint(createElement(AuctionsReport, { model: m, showAll: true }));
    expect((all.match(/rival-\d+\.example/g) ?? []).length).toBe(20);
    expect(all).not.toContain('Ver los 20');
    expect(short).not.toContain('Cambio de cuota');
  });

  it('sin señales lo dice en vez de quedarse en blanco', () => {
    const m = okModel(buildAuctionsModel('Dominio;Cuota de impresiones\nTú;50 %\nrival.example;30 %', { scope: 'general', campaign: null }));
    expect(m.analysis.signals).toHaveLength(0);
    expect(paint(createElement(AuctionsReport, { model: m }))).toContain('Sin señales');
  });
});

describe('Subastas · límites de la pantalla', () => {
  it('no guarda ni envía nada: sin acciones del servidor, red, almacenamiento ni enlaces', () => {
    expect(SRC.startsWith("'use client';")).toBe(true);
    expect(SRC).not.toMatch(/'use server'|from '@\/lib\/db|from '@\/lib\/auth|actions'|server-only/);
    expect(SRC).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|document\.cookie/);
    expect(SRC).not.toMatch(/<a\s|<Link\b|href=/);
    expect(SRC).not.toMatch(/process\.env/);
  });

  it('no recibe datos del servidor (no puede mezclar cuentas ni clientes) y solo se integra en Visibilidad', () => {
    expect(SRC).toMatch(/export function AuctionsView\(\)/);
    const vis = readFileSync(join(DIR, 'visibility-section.tsx'), 'utf8');
    expect(vis).toContain("import { AuctionsView } from './auctions-view';");
    expect(vis).toContain('<AuctionsView />');
  });

  it('respeta los patrones de Ads: sin formateadores locales, title, confirm ni Flash propio', () => {
    expect(SRC).not.toMatch(/new Intl\.|toLocale\w*\(|\.toFixed\(/);
    expect(SRC).not.toMatch(/<[a-z][a-z0-9]*\b[^<>]*?\stitle=/);
    expect(SRC).not.toMatch(/\bconfirm\(|\bfunction Flash\b|text-\[\d+px\]|\buppercase\b/);
  });
});
