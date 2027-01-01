import 'server-only';

// Módulo SEO: alta en el núcleo al arrancar (Hito 1, 23 nov 2026). Lo llama wireApp() en la web y en el trabajador.
// Registra los tipos de hallazgo de Salud técnica y los trabajos de la cola: auditoría, expediente y plan de mejora.
import { registerSeoMudanzas } from '@/lib/seo/paginas/mudar';
import { registerSeoEjecuciones } from '@/lib/seo/tareas/ejecucion';
import { registerSaludAudit } from '@/lib/seo/salud/audit';
import { registerSeoApprovalSource } from '@/lib/seo/approval-source';
import { registerDossierJobs } from '@/lib/seo/expediente/collect';
import { registerPlanJobs } from '@/lib/seo/plan/plan';
import { registerSeoWatch } from '@/lib/seo/id/watch';
import { registerVigilancia } from '@/lib/seo/vigilancia/vigilancia';
import { registerExternosJob } from '@/lib/seo/salud/externos';
import { registerAltaJobs } from '@/lib/seo/alta/alta';
import { registerPosicionesJobs } from '@/lib/seo/posiciones/posiciones';
import { registerLocalJobs } from '@/lib/seo/local/ficha';
import { registerGeogridJobs } from '@/lib/seo/local/geogrid';
import { registerPuertasJob } from '@/lib/seo/local/puertas';
import { registerMapaJobs } from '@/lib/seo/mapa/mapa';
import { registerCompetenciaJobs } from '@/lib/seo/competencia/competencia';
import { registerPreguntasJobs } from '@/lib/seo/preguntas/preguntas';
import { registerProjectDossierProvider } from '@/lib/core/capabilities';
import { seoProjectDossier } from '@/lib/seo/dossier-provider';
import { registerSeoEvidence } from '@/lib/seo/medir/evidence';
import { registerBriefJobs } from '@/lib/seo/contenido/briefs';
import { registerAiPanelJobs } from '@/lib/seo/panel-ia/panel';
import { registerStrategyAlerts } from '@/lib/seo/estrategia/avisos';
import { strategyPass } from '@/lib/seo/estrategia/pasada';
import { advanceAll } from '@/lib/seo/arranque/arranque';
import { registerJefeTools } from '@/lib/seo/jefe/tools';
import { registerJefePlanJobs } from '@/lib/seo/jefe/plan';
import { jefeRevisionPass } from '@/lib/seo/jefe/revision';
import { registerScheduled } from '@/lib/core/capabilities';
import { demoMode } from '@/lib/core/demo';
import { seoWeeklyLines } from '@/lib/seo/informe-semanal';
import { registerSeoAgentTools } from '@/lib/seo/agente-tool';
import { registerReportSection } from '@/lib/core/capabilities';
import { registerSeoGoalSteps } from '@/lib/seo/goal-steps';
import { registerInventarioJobs } from '@/lib/seo/inventario/inventario';
import { registerTemasDemanda } from '@/lib/seo/demanda/agrupar';
import { registerPaginasJobs } from '@/lib/seo/paginas/paginas';
import { registerEnlaces } from '@/lib/seo/enlaces/enlaces';
import { registerPreparaJobs } from '@/lib/seo/prepara/prepara';
import { registerArticleJobs } from '@/lib/seo/articulos/articulos';
import { registerDemo } from '@/lib/seo/demo/simulador';
import { registerTaskChecks } from '@/lib/seo/tareas/comprobar';
import { seoV2Pass } from '@/lib/seo/tareas/pasada';
import { madridToday } from '@/lib/seo/tareas/tareas';

export function registerSeoCapabilities(): void {
  registerSaludAudit();
  registerSeoApprovalSource(); // agencia, fase 1: el plan de mejora como fuente de aprobaciones delegables
  registerSeoGoalSteps(); // agencia, fase 4 (bloque H): pasos de objetivos y métricas de Search Console por el núcleo
  registerDossierJobs(); // expediente provisional (ficha, web, Wayback, Search Console)
  registerPlanJobs(); // plan de mejora por reglas, al terminar cada auditoría
  registerMapaJobs(); // Hito 2: mapa de palabras sobre Search Console
  registerCompetenciaJobs(); // Hito 2: competencia en Google (DataForSEO por el núcleo)
  registerPreguntasJobs(); // Hito 2: correo de 3 preguntas y lectura de la respuesta del cliente
  registerSeoWatch();
  registerPuertasJob(); // parte 5c: páginas puerta (texto propio comparado), tras cada auditoría
  // Simulación del 27 nov: apartado SEO del informe semanal (lo grave de cada proyecto, sin abrirlos uno a uno).
  registerReportSection('seo', { title: '🔎 SEO de los proyectos', order: 22, weekly: (t, from, to) => seoWeeklyLines(t, from, to) });
  registerSeoAgentTools(); // simulación del 27 nov: «seo_proyecto» para el jefe de Operaciones y el principal
  registerBriefJobs(); // parte 9a: briefs de contenido (SERP real y competencia)
  registerAiPanelJobs(); // parte 11: panel de IA (un trabajo por pregunta)
  registerJefeTools(); // Jefe SEO D1: expediente estratégico y pronóstico para los agentes (solo lectura)
  registerJefePlanJobs(); // Jefe SEO D2: plan de servicio a 12-24 meses (Opus, en sombra hasta que un admin lo aprueba)
  // Estrategia SEO (docs/seo/ESTRATEGIA-ESPECIFICACION.md): una pasada al día por cuenta con el relevo, los encargos de lo aprobado, el
  // seguimiento, los avisos y los cierres. Una caída fuerte o la web rota salen al momento, por los avisos de la vigilancia.
  const G = globalThis as unknown as { __kijuCyclesDay?: Map<string, string> };
  registerScheduled('seo: encargar las tareas de las estrategias', async (tenantId) => {
    const day = madridToday();
    const seen = (G.__kijuCyclesDay ??= new Map());
    if (seen.get(tenantId) === day) return;
    seen.set(tenantId, day);
    if ((await demoMode(tenantId)) === 'bloqueada') return;
    // Jefe SEO D6: propone revisar el plan de servicio cuando hay motivo (0 $; la versión nueva solo si un admin la pide).
    await jefeRevisionPass(tenantId).catch((e) => console.error('[seo] jefe: revisión del plan:', e instanceof Error ? e.message : e));
    await strategyPass(tenantId);
  });
  registerStrategyAlerts();
  // Análisis inicial (docs/PLAN-SEO-JEFE.md, D0): un solo proceso por cuenta, cada 10 min, avanza las ejecuciones abiertas.
  const G2 = globalThis as unknown as { __kijuSetupTick?: Map<string, number> };
  registerScheduled('seo: avanzar el análisis inicial de los proyectos', async (tenantId) => {
    const tick = Math.floor(Date.now() / 600_000);
    const seen = (G2.__kijuSetupTick ??= new Map());
    if (seen.get(tenantId) === tick) return;
    seen.set(tenantId, tick);
    await advanceAll(tenantId);
  });
  // SEO v2 (26 dic 2026, docs/seo/SEO-V2-ESPECIFICACION.md): mapa de contenidos, artículos y tareas explicadas.
  registerInventarioJobs();
  registerTemasDemanda(); // búsquedas sueltas juntas en temas (1 ene 2027)
  registerPaginasJobs(); // contexto del proyecto y qué hacer con cada artículo (30 dic 2026)
  registerArticleJobs();
  registerEnlaces(); // webs que pueden enlazar al cliente: mirar, escribir el mensaje y comprobar (2 ene 2027)
  registerPreparaJobs(); // textos para copiar e informe mensual solo (31 dic 2026)
  registerSeoMudanzas(); // una página cambia de dirección: lo que SEO guarda de ella también (1 ene 2027)
  registerSeoEjecuciones(); // «Que lo haga Brain» (30 dic 2026): se entera de cómo va cada trabajo
  registerTaskChecks(); // comprobar una tarea en cuanto se marca hecha
  registerScheduled('seo: tareas explicadas', seoV2Pass);
  registerDemo(); // solo con SEO_DEMO=1: la cuenta DEMO usa el simulador; las demás, la fuente real
  registerSeoEvidence(); // parte 8: fecha real de las intervenciones (registro de cambios) para medir si funcionaron
  registerGeogridJobs(); // parte 5b: recogida del mapa por zonas
  registerLocalJobs(); // parte 5a: confirmación de «ficha cerrada» antes de avisar
  registerPosicionesJobs(); // parte 4: recogida de las posiciones enviadas a la cola de DataForSEO
  registerAltaJobs(); // parte 2: la IA propone la ficha (servicios, zona…) tras cada expediente
  registerExternosJob(); // parte 1: enlaces rotos hacia otras webs, tras cada auditoría
  registerVigilancia(); // parte 0: vigilancia, auditoría, velocidad y detectores programados por proyecto
  // Hito 2: lo que SEO sabe de cada proyecto, para el expediente del estratega (por el núcleo).
  registerProjectDossierProvider('seo', seoProjectDossier); // I+D fase A: fuentes oficiales de Google (cada 3 h) y resumen semanal
}
