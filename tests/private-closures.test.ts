import { describe, expect, it } from 'vitest';
import {
  resolvePrivateClosures, type ClosureSource, type ExpectedClosure,
} from '../lib/operaciones/private-closures';

const startMs = Date.parse('2026-12-15T00:00:00-04:00');
const endMs = Date.parse('2026-12-16T00:00:00-04:00');
const expected: ExpectedClosure[] = ['a', 'b', 'c'].map((personId) => ({
  personId, threadId: `hilo-${personId}`, startMs, endMs,
}));

describe('F1 · cierres privados simulados', () => {
  it('incluye un cierre dominicano después de medianoche en Madrid y distingue ausencia de 403', () => {
    const comment = {
      id: 'cierre-1', authorId: 'a', text: 'Avance ficticio',
      createdMs: Date.parse('2026-12-15T19:30:00-04:00'),
    };
    expect(new Date(comment.createdMs).toISOString()).toBe('2026-12-15T23:30:00.000Z');
    const sources = new Map<string, ClosureSource>([
      ['hilo-a', { kind: 'read', comments: [comment, comment] }],
      ['hilo-b', { kind: 'read', comments: [] }],
      ['hilo-c', { kind: 'unavailable' }],
    ]);
    const result = resolvePrivateClosures(expected, sources);
    expect(result.map(({ status }) => status)).toEqual(['closed', 'missing', 'unavailable']);
    expect(result[0]).toMatchObject({ comment });
    expect(resolvePrivateClosures(expected, sources)).toEqual(result);
  });

  it('usa autor estable y ventana semiabierta, aplica el desempate y respeta ausencias justificadas', () => {
    const base = { authorId: 'a', text: 'Cierre ficticio', createdMs: startMs };
    const sources = new Map<string, ClosureSource>([['hilo-a', { kind: 'read', comments: [
      { ...base, id: 'b' },
      { ...base, id: 'a' },
      { ...base, id: 'c', authorId: 'otro', createdMs: startMs + 1 },
      { ...base, id: 'd', createdMs: endMs },
      { ...base, id: 'e', text: ' ', createdMs: startMs + 2 },
    ] }]]);
    const result = resolvePrivateClosures([expected[0], { ...expected[1], excused: true }], sources);
    expect(result[0]).toMatchObject({ status: 'closed', comment: { id: 'b' } });
    expect(result[1].status).toBe('excused');
  });
});
