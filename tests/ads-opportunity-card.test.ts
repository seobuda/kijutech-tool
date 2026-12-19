import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OpportunityCard, type CardRow } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/opportunity-card';

function row(id: string, state: CardRow['state']): CardRow {
  return {
    id, state, title: 'Revisión de ' + id, source: 'Auditoría', period: '1–30 nov',
    details: h('p', null, state === 'review' ? 'Cambios posteriores al análisis' : 'Evidencia de ' + id),
    action: h('a', {href:'/dashboard/ads/' + id}, state === 'ready' ? 'Preparar mejora' : 'Ver detalle')
  };
}

function paint(rows: CardRow[], notice='') {
  return renderToStaticMarkup(h(OpportunityCard, { rows, notice, coverage:h('span', null, 'Cobertura de prueba') }));
}

describe('Tarjeta de oportunidades en Resumen', () => {
  it('mezcla los tres estados y conserva el periodo, la causa del bloqueo y los enlaces', () => {
    const html = paint([row('alfa','ready'), row('beta','review'), row('gamma','manual')]);
    for (const id of ['alfa','beta','gamma']) {
      expect(html).toContain('Revisión de ' + id);
      expect(html).toContain('href="/dashboard/ads/' + id + '"');
    }
    expect(html).toContain('1–30 nov');
    expect(html).toContain('Cambios posteriores al análisis');
    expect(html.match(/Preparar mejora/g)).toHaveLength(1);
    expect(html).toContain('Cobertura de prueba');
  });
  it('la primera página presenta tres filas y permite filtrar o avanzar', () => {
    const html = paint(['uno','dos','tres','cuatro'].map(id=>row(id,'manual')));
    expect(html.match(/Revisión de /g)).toHaveLength(3);
    expect(html).not.toContain('Revisión de cuatro');
    expect(html).toMatch(/siguiente/i);
    expect(html).toMatch(/filtrar|filtro|<select|todas/i);
  });
  it('una fuente sin cargar no se interpreta como cero oportunidades', () => {
    const html=paint([], 'No se pudo cargar la auditoría.');
    expect(html).toContain('No se pudo cargar la auditoría.');
    expect(html).not.toMatch(/0 oportunidades|todo al día|no (hay|quedan) oportunidades/i);
    expect(html).not.toContain('Preparar mejora');
  });
  it('conserva los datos parciales y escapa títulos largos externos', () => {
    const title = 'Zona'.repeat(50) + '<b>ejemplo</b>';
    const html=paint([{...row('delta','review'),title}], 'Falta la revisión.');
    expect(html).toContain('Falta la revisión.');
    expect(html).toContain('Zona'.repeat(50) + '&lt;b&gt;ejemplo&lt;/b&gt;');
    expect(html).not.toContain('Preparar mejora');
  });
});
