import { describe, it, expect } from 'vitest';
import type { PlanItemView } from '@/lib/ads/plan-views';
import { buildFeed, extraReviews, type ManualRow, type FeedRow } from '@/lib/ads/opportunity-feed';

const item = (o: Partial<PlanItemView> & { id: string }): PlanItemView =>
  ({
    title: o.id, priority: 1, risk: 'low', capability: 'bids', status: 'mal', operations:[{id:1,practiceHref:'/practice'}] as PlanItemView['operations'],
    kind: 'propuesta', lines: [], todo: [], response: null, appliedAt: null, ...o,
  }) as PlanItemView;

const manual = (o: Partial<ManualRow> & { id: string }): ManualRow => ({
  source: 'gsc', title: o.id, detail: '', href: `/x/${o.id}`, action: 'Revisar', priority: 1, ...o,
});

const ids = (rows: FeedRow[]) => rows.map((r) => (r.kind === 'manual' ? `m:${r.row.id}` : `p:${r.item.id}`));


describe('buildFeed', () => {
  it('ordena: manual urgente, plan preparable, revisión manual, bloqueadas', () => {
    const rows = buildFeed(
      [item({ id: 'b', operations: [] }), item({ id: 'a', priority: 2 }), item({ id: 'c', priority: 1 })],
      'ok',
      [manual({ id: 'r', priority: 3 }), manual({ id: 'u', priority: 0 })],
    );
    expect(ids(rows)).toEqual(['m:u', 'p:c', 'p:a', 'm:r', 'p:b']);
    expect(rows.find((r) => r.kind === 'plan' && r.item.id === 'b')).toMatchObject({ reason: expect.stringContaining('manual') });
  });

  it('pasa la medición y bloquea el plan si está rota', () => {
    const rows = buildFeed([item({ id: 'a' })], 'broken', [manual({ id: 'r', priority: 2 })]);
    expect(ids(rows)).toEqual(['m:r', 'p:a']);
  });

  it('excluye respondidas y aplicadas sin contar el catálogo', () => {
    const rows = buildFeed(
      [
        item({ id: 'ok' }),
        item({ id: 'resp', response: 'accepted' }),
        item({ id: 'apl', appliedAt: '2026-12-01' }),
        item({ id: 'cat', status: 'catalog' }),
      ],
      'ok',
      [],
    );
    expect(ids(rows)).toEqual(['p:ok']);
  });

  it('deduplica por id en cada fuente y manuales por título normalizado + destino', () => {
    const rows = buildFeed(
      [item({ id: 'a' }), item({ id: 'a', title: 'otro' }), item({ id: 'b', title: 'a' })],
      'ok',
      [
        manual({ id: 'm1', title: 'Corregir  Canónica', href: '/p/1' }),
        manual({ id: 'm2', title: 'corregir canónica ', href: '/p/1/' }),
        manual({ id: 'm1', title: 'Distinto', href: '/p/9' }),
        manual({ id: 'm3', title: 'Corregir canónica', href: '/p/2' }),
      ],
    );
    expect(ids(rows)).toEqual(['p:a', 'p:b', 'm:m1', 'm:m3']);
  });

  it('mantiene ids iguales entre fuentes como entidades distintas', () => {
    const rows = buildFeed([item({ id: 'same' })], 'ok', [manual({ id: 'same', priority: 0 })]);
    expect(ids(rows)).toEqual(['m:same', 'p:same']);
  });

  it('no muta las entradas', () => {
    const items = [item({ id: 'b', priority: 5 }), item({ id: 'a', priority: 1 })];
    const man = [manual({ id: 'r', priority: 4 }), manual({ id: 'u', priority: 0 })];
    const before = structuredClone({ items, man });
    buildFeed(Object.freeze(items) as PlanItemView[], 'unknown', Object.freeze(man) as ManualRow[]);
    expect({ items, man }).toEqual(before);
  });
});

it('incluye evidencias, tareas, horarios y búsquedas sin convertir la disponibilidad en propuestas',()=>{
  const plan={items:[item({id:'1',kind:'tarea'}),item({id:'2',kind:'evidencia'}),
    item({id:'3',kind:'evidencia',status:'bien'}),item({id:'4'})],
    checks:{options:[{id:2,observations:[{source:'hours',count:90},{source:'costlyHours',count:2,detail:'10 h'}]},
      {id:6,observations:[{source:'costlyHours',count:2,detail:'10 h'}]}]}} as unknown as Parameters<typeof extraReviews>[0];
  expect(extraReviews(plan,'/a',3).map(r=>r.id)).toEqual(['batch','1','2','costlyHours']);
  expect(extraReviews(null,'/a',0)).toEqual([]);
});

it('mantiene entidades y periodos distintos con el mismo título',()=>{
  const rows=['1','2','3'].map((id)=>manual({id,title:'Zona',href:'/zonas',
    period:id==='3'?'enero':'marzo',context:{campaignId:id==='1'?'1':'2',allowed:[7]}}));
  expect(buildFeed([],'ok',rows)).toHaveLength(3);
});
