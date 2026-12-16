import { localTimeMs, scheduledBounds, shiftDate, todayIn } from '@/lib/operaciones/jornada';
import { type Schedule, worksOn } from '@/lib/operaciones/team-profiles';

export const PRIVATE_BRIEF_TZ = 'Europe/Madrid';
export const PRIVATE_BRIEF_HOUR = '07:00';

export function briefWorkday(day: string): boolean {
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  return weekday > 0 && weekday < 6;
}

export function nextBriefCutoff(day: string): Date {
  do {
    day = shiftDate(day, 1);
  } while (!briefWorkday(day));
  return new Date(localTimeMs(PRIVATE_BRIEF_TZ, day, PRIVATE_BRIEF_HOUR));
}

export type BriefRow = {
  personId: string;
  name: string;
  workDate?: string;
  status: 'closed' | 'missing' | 'excused' | 'unavailable';
  summary?: string;
  decision?: string;
};

export function closureWindow(schedule: Schedule, cutoff: number) {
  const cutoffDate = todayIn(schedule.timezone, new Date(cutoff));
  for (let offset = 0; offset < 8; offset++) {
    const date = shiftDate(cutoffDate, -offset);
    if (!worksOn({ ...schedule, daysOff: undefined }, date)) continue;
    const { start, end } = scheduledBounds(schedule, date);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    if (end > cutoff) continue;
    const startMs = localTimeMs(schedule.timezone, date, '00:00');
    const nextMidnight = localTimeMs(schedule.timezone, shiftDate(date, 1), '00:00');
    return { date, startMs, endMs: cutoff, nextMidnight, excused: Boolean(schedule.daysOff?.has(date)) };
  }
  return null;
}

const CLOSURE = /^\s*cierre(?:\s+(\d{4}-\d{2}-\d{2}))?\s*:/i;

export function isClosureForDay(
  comment: { text: string; createdMs: number },
  window: NonNullable<ReturnType<typeof closureWindow>>,
): boolean {
  const match = CLOSURE.exec(comment.text);
  if (!match || !comment.text.slice(match[0].length).trim()) return false;
  return match[1] ? match[1] === window.date : comment.createdMs < window.nextMidnight;
}

export function closureSummary(text: string) {
  const lines = text.trim().split(/\r?\n/);
  const marker = /^\s*(decisi[oó]n|bloqueo)\s*:\s*/i;
  const decision = lines.find((line) => marker.test(line) && line.replace(marker, '').trim());
  return {
    summary: lines.filter((line) => !marker.test(line)).join('\n').replace(CLOSURE, '').trim().slice(0, 800),
    decision: decision?.trim().slice(0, 400),
  };
}
