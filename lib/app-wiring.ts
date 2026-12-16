import 'server-only';

// Conexión de los módulos con el núcleo al arrancar (capa de aplicación: NO es un módulo, por eso puede importar varios).
// Operaciones publica sus herramientas y su salida por Telegram y correo; Agentes atiende los mensajes libres, publica las
// suyas (trabajos e integraciones) y programa sus tareas. Se llama desde instrumentation.ts, la ruta del webhook de
// Telegram y las pantallas de Agentes; es idempotente.
import { registerOperacionesCapabilities } from '@/lib/operaciones/agent-capabilities';
import { registerPrivateBrief } from '@/lib/operaciones/private-brief';
import { wireExecutionRecorder } from '@/lib/operaciones/cabina';
import { registerAgentesCapabilities } from '@/lib/agentes/register';
import { registerRendimientoCapabilities } from '@/lib/rendimiento/register';
import { registerEstrategiaCapabilities } from '@/lib/estrategia/register';
import { registerErrorCapabilities } from '@/lib/core/errors';
import { registerKnowledgeCapabilities } from '@/lib/core/knowledge';
import { registerOperacionesPromptEvals } from '@/lib/operaciones/prompt-evals';
import { registerSeoJefePromptEvals } from '@/lib/seo/jefe/plan-evals';
import { registerPlatformCapabilities } from '@/lib/core/platform';
import { registerSeoCapabilities } from '@/lib/seo/register';
import { registerAdsCapabilities } from '@/lib/ads/register';
import { setMorningBriefProvider } from '@/lib/core/capabilities';
import { buildPriorityBrief } from '@/lib/inicio/resumen-matinal';
import { registerAiQuality } from '@/lib/ai/quality/register';
import { registerOperacionesQualityTypes } from '@/lib/operaciones/quality-types';
import { registerAgentesQualityTypes } from '@/lib/agentes/quality-types';
import { registerSeoQualityTypes } from '@/lib/seo/quality-types';
import { registerWebCapabilities } from '@/lib/web/register';

let wired = false;
export function wireApp(): void {
  if (wired) return;
  wired = true;
  registerPlatformCapabilities(); // cimientos (23 nov 2026): cola de trabajos, mensajes a clientes, Search Console, rastreador
  registerSeoCapabilities(); // Hito 1 SEO (23 nov 2026): hallazgos de Salud técnica y la auditoría en la cola
  registerAdsCapabilities(); // Google Ads paso 1 (28 nov 2026): descarga de solo lectura en la cola y MED-00 en Salud
  registerWebCapabilities(); // agente de Desarrollo web (11 dic 2026): webs Astro nuevas y WordPress con el conector, apagado de serie
  registerOperacionesCapabilities();
  registerPrivateBrief();
  // Cabina del piloto (M1, 13 dic 2026): lo que ejecutan los agentes queda pendiente de verificar.
  wireExecutionRecorder();
  registerAgentesCapabilities();
  registerRendimientoCapabilities();
  registerEstrategiaCapabilities();
  registerErrorCapabilities(); // registro de errores del núcleo: herramientas del Técnico de mantenimiento, botones y limpieza
  registerKnowledgeCapabilities(); // base de conocimiento del núcleo: herramientas, botones de revisión y embeddings
  registerOperacionesPromptEvals(); // examen del prompt «Convertir nota en encargos» (IA → Prompts)
  registerSeoJefePromptEvals(); // examen del plan de servicio del Jefe SEO (IA → Prompts)
  setMorningBriefProvider(buildPriorityBrief); // agencia, fase 1: bloque priorizado del parte (solo con «Agencia: resumen priorizado»)
  // Agencia, fase 2: juez de calidad y mecánico (núcleo IA) y los tipos de entregable de cada módulo (solo con «Agencia: juez de calidad»).
  registerAiQuality();
  registerOperacionesQualityTypes();
  registerAgentesQualityTypes();
  registerSeoQualityTypes();
}
