import 'server-only';
// Calidad de la IA (agencia autónoma, fase 2): alta en el arranque (wireApp). Registra el trabajo y el proceso de la cola
// (la programación se crea de forma perezosa, M4) y el examen del prompt del juez. Los tipos de entregable los registra
// cada módulo con registerDeliverableType.
import { registerQualityJobs } from '@/lib/ai/quality/sampler';
import { registerQualityEvals } from '@/lib/ai/quality/evals';
import { registerFixApprovalSource } from '@/lib/ai/quality/approval-source';

export function registerAiQuality(): void {
  registerQualityJobs();
  registerQualityEvals();
  registerFixApprovalSource();
}
