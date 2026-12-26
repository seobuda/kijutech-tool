// Estrategia SEO · contrato común (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md). PURO: tipos de lo que se guarda (viven
// en el esquema) y de lo que cada pieza enseña a las pantallas. Aquí no hay lógica ni base de datos.
import type { SeoClientNeed, SeoStrategyAlert, SeoStrategyNote, StrategyBet, StrategyDoc, StrategyFigure, StrategyForecast, StrategyGoal, StrategyTopic, ChangeDoc } from '@/lib/db/schema';

export type { ChangeDoc, StrategyArea, StrategyBet, StrategyDoc, StrategyFigure, StrategyForecast, StrategyGoal, StrategyNeed, StrategyTopic } from '@/lib/db/schema';

/** Error con un mensaje que puede leer la persona. */
export class StrategyError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

export type ProposalView = { id: string; kind: 'inicial' | 'siguiente' | 'cambio'; status: 'pendiente' | 'cambios' | 'aprobada' | 'rechazada' | 'caducada'; doc: StrategyDoc; change: ChangeDoc | null; decidedBy: string | null; decisionReason: string | null; decidedAt: string | null; createdAt: string; waitingStart: boolean };

/** Las tres preguntas, siempre por separado (nunca una nota única). */
export type Answer3 = {
  data: { state: 'bien' | 'faltan' | 'tarde'; text: string };
  done: { state: 'en_marcha' | 'retraso' | 'no_se_hace' | 'terminado' | 'sin_empezar'; donePct: number; doneItems: number; items: number; text: string };
  result: { state: 'pronto' | 'buena_senal' | 'sin_senal' | 'funciona' | 'no_funciona' | 'no_concluyente' | 'no_medible' | 'sin_juzgar'; text: string; checkOn: string | null; meanwhile: string | null };
};
export type BetProgress = { lineId: string; key: string; title: string; status: 'activa' | 'cancelada'; hoursPlanned: number; hoursDone: number; hoursReal: number | null; answers: Answer3; signals: { what: string; value: string; ok: boolean | null; byWeek: number }[]; items: { id: string; title: string; week: string; status: string; hours: number; keyword: string | null }[]; expect: StrategyForecast };

export type ActiveStrategy = { cycleId: string; name: string; startsOn: string; endsOn: string; extendedUntil: string | null; week: number; weeks: number; versionN: number; doc: StrategyDoc; bets: BetProgress[]; reserve: { hours: number; done: number }; now: StrategyFigure[] };

export type AlertView = Pick<SeoStrategyAlert, 'id' | 'kind' | 'severity' | 'title' | 'detail'> & { createdAt: string };
export type NoteView = Pick<SeoStrategyNote, 'id' | 'bet' | 'body' | 'byName' | 'answer' | 'answeredBy'> & { createdAt: string; answeredAt: string | null };
export type NeedView = Pick<SeoClientNeed, 'id' | 'bet' | 'title' | 'detail' | 'required' | 'dueOn' | 'status' | 'note'>;

export type VersionView = { id: string; cycleId: string; cycleName: string; n: number; kind: string; summary: string; reason: string | null; byName: string; createdAt: string };
export type PastStrategy = { cycleId: string; name: string; startsOn: string; endsOn: string; status: string; goal: StrategyGoal | null; bets: { title: string; verdict: Verdict | null; text: string }[]; close: CloseReport | null; read: ReadReport | null; readDueOn: string | null };
export type Verdict = 'funciono' | 'no_funciono' | 'no_concluyente' | 'no_se_hizo' | 'no_medible';
export type CloseReport = { closedOn: string; hoursPlanned: number; hoursReal: number | null; bets: { key: string; title: string; done: number; planned: number; signal: string }[]; figures: { start: StrategyFigure; end: number | null }[]; pendingClient: string[]; carried: string[] };
export type ReadReport = { readOn: string; bets: { key: string; title: string; verdict: Verdict; expected: StrategyForecast; real: number | null; text: string }[]; figures: { start: StrategyFigure; end: number | null }[] };

/** Consejo entre clientes: nunca lleva nombres ni datos de otro cliente. */
export type Lesson = { playbook: string; label: string; cases: number; clients: number; worked: number; notWorked: number; text: string; filter: string | null };

export type ReviewReading = { takenOn: string; votes: number; rating: number | null; source: 'manual' | 'automatica' };
export type ReviewProgram = {
  status: 'sin_empezar' | 'activo' | 'pausado' | 'terminado';
  startedOn: string | null;
  baseline: { votes: number | null; rating: number | null; monthly: number | null };
  now: { votes: number | null; rating: number | null; monthly: number | null; asOf: string | null };
  readings: ReviewReading[];
  rivals: { median: number | null; best: number | null; n: number };
  reviewUrl: string | null;
  kit: { whatsapp: string; email: { subject: string; body: string }; when: string[]; reply: { good: string; bad: string }; rules: string[] };
  deliveredOn: string | null;
  lastReminderOn: string | null;
  reminderDue: boolean;
  /** «Empezaste con 31 y tienes 58…»; nulo si faltan datos. Nunca atribuye las reseñas a la agencia. */
  clientText: string | null;
};

/** Para las tareas: a qué sirven. */
export type TaskPurpose = { lineId: string; bet: string; goal: string } | null;
export type { StrategyBet as Bet, StrategyTopic as Topic };
