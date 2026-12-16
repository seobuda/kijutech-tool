type TaskComment = { id: string; authorId: string; createdMs: number; text: string };
type Cursor = { start: string; start_id: string };
const PAGE_SIZE = 25;
const MAX_PAGES = 10;

function scalarId(value: unknown): string {
  return typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value))
    ? String(value).trim() : '';
}

/** Devuelve cobertura completa o falla. Una página parcial nunca acredita ausencia. */
export async function collectTaskComments(
  earliestMs: number,
  readPage: (cursor?: Cursor) => Promise<unknown>,
): Promise<TaskComment[]> {
  const found = new Map<string, TaskComment>();
  let cursor: Cursor | undefined;
  let previousMs = Infinity;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await readPage(cursor);
    if (!data || typeof data !== 'object' || !('comments' in data) || !Array.isArray(data.comments)) {
      throw new Error('Respuesta de comentarios no válida');
    }
    const comments = data.comments as { id?: unknown; date?: unknown; user?: { id?: unknown }; comment_text?: unknown }[];
    for (const raw of comments) {
      const id = scalarId(raw?.id);
      const date = scalarId(raw?.date);
      const createdMs = Number(date);
      if (!id || !date || !Number.isSafeInteger(createdMs) || createdMs <= 0 || createdMs > previousMs) {
        throw new Error('Paginación de comentarios no válida');
      }
      previousMs = createdMs;
      if (createdMs < earliestMs) return [...found.values()];
      const authorId = scalarId(raw.user?.id);
      if (typeof raw.comment_text === 'string' && raw.comment_text.trim()) {
        if (!authorId) throw new Error('Comentario sin autor verificable');
        if (!found.has(id)) found.set(id, { id, authorId, createdMs, text: raw.comment_text });
      }
    }
    if (comments.length < PAGE_SIZE) return [...found.values()];
    const last = comments[comments.length - 1];
    const next = { start: scalarId(last.date), start_id: scalarId(last.id) };
    if (cursor?.start === next.start && cursor.start_id === next.start_id) {
      throw new Error('Cursor de comentarios repetido');
    }
    cursor = next;
  }
  throw new Error('No se pudo completar la ventana de comentarios');
}
