type Comment = { id: string; authorId: string; createdMs: number; text: string };

export type ClosureSource =
  | { kind: 'read'; comments: readonly Comment[] }
  | { kind: 'unavailable' };

export type ExpectedClosure = {
  personId: string;
  threadId: string;
  startMs: number;
  endMs: number;
  excused?: boolean;
};

type ClosureRow = ExpectedClosure & (
  | { status: 'closed'; comment: Comment }
  | { status: 'missing' | 'excused' | 'unavailable' }
);

export function resolvePrivateClosures(
  expectations: readonly ExpectedClosure[],
  sources: ReadonlyMap<string, ClosureSource>,
): ClosureRow[] {
  return expectations.map((expectation): ClosureRow => {
    if (expectation.excused) return { ...expectation, status: 'excused' };
    const source = sources.get(expectation.threadId);
    if (!source || source.kind === 'unavailable') {
      return { ...expectation, status: 'unavailable' };
    }

    let latest: Comment | undefined;
    for (const comment of source.comments) {
      if (comment.authorId !== expectation.personId ||
          !Number.isFinite(comment.createdMs) ||
          comment.createdMs < expectation.startMs ||
          comment.createdMs >= expectation.endMs ||
          !comment.text.trim()) continue;

      if (!latest || comment.createdMs > latest.createdMs ||
          (comment.createdMs === latest.createdMs && comment.id > latest.id)) {
        latest = comment;
      }
    }

    return latest
      ? { ...expectation, status: 'closed', comment: latest }
      : { ...expectation, status: 'missing' };
  });
}
