#!/usr/bin/env node
// Comprobación del Mapa Visual del Sistema (módulo Operaciones).
// Falla (código 1) si algo registrado en el código no tiene su entrada en lib/operaciones/process-map.ts:
//   - una automatización del panel (lib/operaciones/automations.ts)  → `automation: 'clave'`
//   - una tarea del planificador (telegram-worker.ts)                 → `runs: ['funcion']`
//   - un prompt de IA usado en lib/operaciones                        → `prompts: ['clave']`
//   - una tabla ops_* del esquema (lib/db/schema.ts)                  → `tables: ['ops_...']`
// y también si el mapa está roto: archivos que no existen, enlaces a mapas o pasos inexistentes,
// proveedores de «última ejecución» sin implementar o ids de paso repetidos.
// Es JavaScript plano que solo lee texto: se puede ejecutar en el host (`node scripts/check-architecture-map.js`)
// o en el contenedor. Regla de CLAUDE.md: ejecutarla antes de cada commit de cierre de paso.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const problems = [];
const fail = (msg) => problems.push(msg);

const mapSrc = read('lib/operaciones/process-map.ts');
const registrySrc = read('lib/architecture-map/registry.ts');
const automationsSrc = read('lib/operaciones/automations.ts');
const workerSrc = read('lib/operaciones/telegram-worker.ts');
const schemaSrc = read('lib/db/schema.ts');
const liveSrc = read('lib/operaciones/map-live.ts');

const all = (re, src, group = 1) => [...src.matchAll(re)].map((m) => m[group]);
const listOf = (re, src) =>
  all(re, src).flatMap((body) => all(/'([^']+)'/g, body));
const uniq = (a) => [...new Set(a)];

// 1. Automatizaciones del panel
const automationKeys = all(/^ {4}key: '([a-z_]+)',/gm, automationsSrc);
const mappedAutomations = new Set(all(/automation: '([a-z_]+)'/g, mapSrc));
for (const k of automationKeys) if (!mappedAutomations.has(k)) fail(`Automatización «${k}» (panel) sin entrada en el mapa: añade settings: [{ automation: '${k}' }] al paso que afecta.`);
for (const k of mappedAutomations) if (!automationKeys.includes(k)) fail(`El mapa referencia la automatización «${k}», que no existe en automations.ts.`);

// Campos citados en settings: deben existir en alguna automatización.
const fieldKeys = new Set(all(/\{ key: '([A-Za-z]+)', label:/g, automationsSrc));
for (const body of all(/fields: \[([^\]]*)\]\s*\}/g, mapSrc)) {
  for (const f of all(/'([^']+)'/g, body)) if (!fieldKeys.has(f)) fail(`El mapa cita el campo «${f}», que no existe en ninguna automatización.`);
}

// 2. Tareas del planificador
// Cada paso va aislado en step('nombre', () => tarea(t)); también vale la forma antigua
// `await tarea(cfg.tenantId)`.
const schedulerTasks = uniq(all(/\b((?:process|run|retriage|retry)[A-Za-z]+)\((?:cfg\.tenantId|t)\)/g, workerSrc));
const mappedRuns = new Set(listOf(/runs: \[([^\]]*)\]/g, mapSrc));
for (const t of schedulerTasks) if (!mappedRuns.has(t)) fail(`Tarea del planificador «${t}()» sin entrada en el mapa: añade runs: ['${t}'] al paso que la ejecuta.`);
for (const t of mappedRuns) if (!schedulerTasks.includes(t)) fail(`El mapa cita la tarea «${t}()», que no está en el planificador (telegram-worker.ts).`);

// 3. Tablas ops_*
const tables = uniq(all(/pgTable\(\s*'(ops_[a-z_]+)'/g, schemaSrc));
const mappedTables = new Set(listOf(/tables: \[([^\]]*)\]/g, mapSrc));
for (const t of tables) if (!mappedTables.has(t)) fail(`Tabla «${t}» sin entrada en el mapa: añádela a tables: [...] del paso que la usa.`);
// Operaciones también puede citar las tablas del cliente del núcleo (clients, client_*), si existen.
const coreClientTables = uniq(all(/pgTable\(\s*'(clients|client_[a-z_]+)'/g, schemaSrc));
for (const t of mappedTables) if (!tables.includes(t) && !coreClientTables.includes(t)) fail(`El mapa cita la tabla «${t}», que no existe en el esquema.`);

// 4. Prompts de IA usados en lib/operaciones (cadenas 'ops_...' que no son tablas)
const opsFiles = fs.readdirSync(path.join(root, 'lib/operaciones')).filter((f) => f.endsWith('.ts') && f !== 'process-map.ts');
const promptKeys = new Set();
for (const f of opsFiles) {
  for (const k of all(/'(ops_[a-z_]+)'/g, read(`lib/operaciones/${f}`))) {
    if (!tables.includes(k) && !k.endsWith('_check')) promptKeys.add(k);
  }
}
const mappedPrompts = new Set(listOf(/prompts: \[([^\]]*)\]/g, mapSrc));
for (const k of promptKeys) if (!mappedPrompts.has(k)) fail(`Prompt de IA «${k}» sin entrada en el mapa: añade prompts: ['${k}'] al paso que lo usa.`);
for (const k of mappedPrompts) if (!promptKeys.has(k)) fail(`El mapa cita el prompt «${k}», que no se usa en lib/operaciones.`);
if (!liveSrc.includes(`'ops_transcribe_audio'`)) fail('map-live.ts no consulta la lista de prompts de Operaciones.');
for (const k of promptKeys) if (!liveSrc.includes(`'${k}'`)) fail(`map-live.ts no incluye el prompt «${k}» (se muestra su nombre y estado en el mapa).`);

// 5. Archivos citados
for (const f of uniq(all(/file: '([^']+)'/g, mapSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa cita un archivo que no existe: ${f}`);

// 5b. Mapa de Seguridad (lib/auth/security-process-map.ts): sus archivos deben existir
const securitySrc = read('lib/auth/security-process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, securitySrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Seguridad cita un archivo que no existe: ${f}`);
if (all(/^ {4}id: '([\w-]+)',/gm, securitySrc).length < 5) fail('El mapa de Seguridad parece vacío o roto (menos de 5 pasos).');

// 5c. Mapa del módulo Agentes (lib/agentes/process-map.ts): sus archivos y tablas deben existir
const agentesSrc = read('lib/agentes/process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, agentesSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Agentes cita un archivo que no existe: ${f}`);
const agtTables = uniq(all(/pgTable\(\s*'(agt_\w+)'/g, schemaSrcForAgt()));
for (const t of agtTables) if (!agentesSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (módulo Agentes) no aparece en el mapa de Agentes.`);
// 5d. Mapa de la ficha del cliente (núcleo, lib/core/clients-process-map.ts): archivos, y todas sus tablas citadas.
const clientesSrc = read('lib/core/clients-process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, clientesSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Clientes cita un archivo que no existe: ${f}`);
for (const t of coreClientTables) if (!clientesSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (cliente del núcleo) no aparece en el mapa de Clientes.`);
for (const t of listOf(/tables: \[([^\]]*)\]/g, clientesSrc)) if (!coreClientTables.includes(t) && !tables.includes(t)) fail(`El mapa de Clientes cita la tabla «${t}», que no existe en el esquema.`);
// 5e. Mapa del módulo Rendimiento (lib/rendimiento/process-map.ts): archivos y todas sus tablas perf_*.
const perfSrc = read('lib/rendimiento/process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, perfSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Rendimiento cita un archivo que no existe: ${f}`);
for (const t of uniq(all(/pgTable\(\s*'(perf_\w+)'/g, schemaSrc))) if (!perfSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (módulo Rendimiento) no aparece en el mapa de Rendimiento.`);
if (!/registerScheduled\('rendimiento de clientes'/.test(read('lib/rendimiento/register.ts'))) fail('La tarea del planificador de Rendimiento no está registrada (lib/rendimiento/register.ts).');
// 5f. Mapa del módulo Estrategia (lib/estrategia/process-map.ts): archivos, todas sus tablas est_*, la tarea del
// planificador y los prompts de IA que usa el módulo.
const estSrc = read('lib/estrategia/process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, estSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Estrategia cita un archivo que no existe: ${f}`);
for (const t of uniq(all(/pgTable\(\s*'(est_\w+)'/g, schemaSrc))) if (!estSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (módulo Estrategia) no aparece en el mapa de Estrategia.`);
if (!/registerScheduled\('estrategia de clientes'/.test(read('lib/estrategia/register.ts'))) fail('La tarea del planificador de Estrategia no está registrada (lib/estrategia/register.ts).');
const estPromptSrc = fs.readdirSync(path.join(root, 'lib/estrategia')).filter((f) => f.endsWith('.ts')).map((f) => read(`lib/estrategia/${f}`)).join('\n');
for (const k of uniq(all(/PROMPT\s*=\s*'(est_\w+)'/g, estPromptSrc))) if (!estSrc.includes(`'${k}'`)) fail(`Prompt de IA «${k}» (Estrategia) sin entrada en el mapa de Estrategia.`);
// 5g. Registro central de errores (núcleo, lib/core/errors-process-map.ts): archivos, todas sus tablas sys_* y la tarea
// del planificador.
const errSrc = read('lib/core/errors-process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, errSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Errores cita un archivo que no existe: ${f}`);
for (const t of uniq(all(/pgTable\(\s*'(sys_\w+)'/g, schemaSrc))) if (!errSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (registro de errores) no aparece en el mapa de Errores.`);
if (!/registerScheduled\('registro de errores'/.test(read('lib/core/errors.ts'))) fail('La tarea del planificador del registro de errores no está registrada (lib/core/errors.ts).');
// 5h. Base de conocimiento (núcleo, lib/core/knowledge-process-map.ts): archivos, todas sus tablas kb_*, sus prompts de
// IA (cadenas 'kb_...' de lib/core/knowledge.ts que no son tablas) y la tarea del planificador.
const kbSrc = read('lib/core/knowledge-process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, kbSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Conocimiento cita un archivo que no existe: ${f}`);
const kbTables = uniq(all(/pgTable\(\s*'(kb_\w+)'/g, schemaSrc));
for (const t of kbTables) if (!kbSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (base de conocimiento) no aparece en el mapa de Conocimiento.`);
const kbCode = read('lib/core/knowledge.ts');
for (const k of uniq(all(/'(kb_[a-z_]+)'/g, kbCode))) if (!kbTables.includes(k) && !kbSrc.includes(`prompts: ['${k}'`)) fail(`Prompt de IA «${k}» (base de conocimiento) sin entrada en el mapa de Conocimiento.`);
if (!/registerScheduled\('base de conocimiento'/.test(kbCode)) fail('La tarea del planificador de la base de conocimiento no está registrada (lib/core/knowledge.ts).');
// 5h-bis. Calidad de la IA (agencia autónoma, fase 2, núcleo IA, lib/ai/quality/process-map.ts): archivos, todas sus
// tablas (ai_rubrics, ai_quality_*, ai_eval_cases, ai_fix_proposals), su registro en el mapa y sus prompts.
const aiqSrc = read('lib/ai/quality/process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, aiqSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Calidad de la IA cita un archivo que no existe: ${f}`);
for (const t of uniq(all(/pgTable\(\s*'((?:ai_rubrics|ai_quality_\w+|ai_eval_cases|ai_fix_proposals))'/g, schemaSrc))) if (!aiqSrc.includes(t)) fail(`La tabla «${t}» (calidad de la IA) no aparece en el mapa de Calidad de la IA.`);
if (!registrySrc.includes("case 'ai_calidad'")) fail('El mapa de Calidad de la IA no está registrado en lib/architecture-map/registry.ts.');
for (const k of ['ai_quality_judge', 'ai_quality_mechanic']) if (!aiqSrc.includes(k)) fail(`Prompt de IA «${k}» (calidad de la IA) sin entrada en el mapa de Calidad de la IA.`);
// 5i. Plataforma (cimientos, núcleo, lib/core/platform-process-map.ts, 23 nov 2026): archivos, todas sus tablas
// (alcance del proyecto, cola de trabajos, Search Console en detalle, rastreador y hallazgos) y sus tipos de trabajo.
const pltSrc = read('lib/core/platform-process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, pltSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Plataforma cita un archivo que no existe: ${f}`);
const pltTables = uniq(all(/pgTable\(\s*'((?:project_assets|jobs|job_schedules|gsc_\w+|crawl_\w+|findings|client_messages|interventions))'/g, schemaSrc));
for (const t of pltTables) if (!pltSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (plataforma) no aparece en el mapa de Plataforma.`);
for (const k of uniq(all(/registerJobKind\(\{\s*kind: '([a-z.]+)'/g, ['lib/core/comms.ts', 'lib/core/gsc.ts', 'lib/core/crawler.ts'].map(read).join(' ')))) {
  const prefix = k.split('.')[0];
  const lanes = { comms: 'plt-comms', gsc: 'plt-gsc', crawl: 'plt-rastreo' };
  if (!lanes[prefix] || !pltSrc.includes(`id: '${lanes[prefix]}'`)) fail(`El trabajo «${k}» de la cola no tiene su paso en el mapa de Plataforma.`);
}
// Registro de intervenciones (Hito 1, migración 0061): su trabajo horario tiene su paso en el mapa de Plataforma.
if (/registerJobKind\(\{ kind: INTERVENTIONS_SYNC/.test(read('lib/core/interventions.ts')) && !pltSrc.includes("id: 'plt-intervenciones'")) fail('El trabajo «core.interventions.sync» no tiene su paso en el mapa de Plataforma.');

// 5j. SEO · Salud técnica (Hito 1, lib/seo/salud/process-map.ts, 23 nov 2026): archivos y tipos de trabajo del módulo SEO.
const saludSrc = read('lib/seo/salud/process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, saludSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Salud técnica cita un archivo que no existe: ${f}`);
// Hito 1 completo (migración 0061): también los trabajos del expediente, el plan y la vigilancia de I+D, y las tablas
// seo_* nuevas (las del SEO antiguo, seo_stage_progress y compañía, tienen su propio mapa).
const seoJobSrc = ['lib/seo/salud/audit.ts', 'lib/seo/expediente/collect.ts', 'lib/seo/plan/plan.ts', 'lib/seo/id/watch.ts', 'lib/seo/mapa/mapa.ts', 'lib/seo/competencia/competencia.ts'].map(read).join(' ');
const seoJobKinds = [...all(/kind: '(seo\.[a-z.]+)',\s*timeoutS/g, seoJobSrc), ...all(/export const ID_\w+ = '(seo\.[a-z.]+)'/g, seoJobSrc)];
for (const k of uniq(seoJobKinds)) {
  if (!saludSrc.includes(`«${k}»`)) fail(`El trabajo «${k}» de la cola no aparece en el mapa de SEO (Salud técnica).`);
}
for (const t of ['seo_dossier_facts', 'seo_plan_items', 'seo_reviews', 'seo_topics', 'seo_topic_queries', 'seo_text_embeddings']) {
  if (!schemaSrc.includes(`'${t}'`)) fail(`Falta la tabla «${t}» en el esquema.`);
  else if (!saludSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (SEO v2) no aparece en el mapa de SEO (Salud técnica).`);
}

// 5k. Módulo Google Ads (lib/ads/process-map.ts, 28 nov 2026): archivos, todas sus tablas ads_*, todos sus tipos de
// trabajo de la cola (ADS_JOB de lib/ads/sync.ts, citados como «ads.x») y la tarea del planificador.
const adsSrc = read('lib/ads/process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, adsSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa de Google Ads cita un archivo que no existe: ${f}`);
const adsTables = uniq(all(/pgTable\(\s*'(ads_\w+)'/g, schemaSrc));
if (adsTables.length < 10) fail('No se encuentran las tablas ads_* en el esquema.');
for (const t of adsTables) if (!adsSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (módulo Google Ads) no aparece en el mapa de Google Ads.`);
for (const t of listOf(/tables: \[([^\]]*)\]/g, adsSrc)) if (!adsTables.includes(t) && !coreClientTables.includes(t)) fail(`El mapa de Google Ads cita la tabla «${t}», que no existe en el esquema.`);
const adsSync = read('lib/ads/sync.ts');
const adsJobKinds = uniq(all(/^\s+\w+: '(ads\.[a-z_]+)'/gm, adsSync.slice(adsSync.indexOf('export const ADS_JOB'), adsSync.indexOf('} as const'))));
if (adsJobKinds.length < 5) fail('No se encuentran los tipos de trabajo de Google Ads (ADS_JOB en lib/ads/sync.ts).');
for (const k of adsJobKinds) if (!adsSrc.includes(`«${k}»`)) fail(`El trabajo «${k}» de la cola no aparece en el mapa de Google Ads.`);
if (!/registerScheduled\(ADS_SCHEDULED_TASK/.test(read('lib/ads/register.ts')) || !/ADS_SCHEDULED_TASK = 'google ads'/.test(read('lib/ads/register.ts'))) fail('La tarea del planificador de Google Ads no está registrada (lib/ads/register.ts).');
if (!adsSrc.includes('planificador «google ads»')) fail('La tarea del planificador «google ads» no aparece en el mapa de Google Ads.');
// Paso 2 (28 nov 2026): la tarea de avisos, las piezas de los hallazgos y cada regla de la lista cerrada en el mapa.
if (!/registerScheduled\(ADS_ALERTS_TASK/.test(read('lib/ads/register.ts')) || !/ADS_ALERTS_TASK = 'ads avisos'/.test(read('lib/ads/alerts.ts'))) fail('La tarea de avisos de Google Ads no está registrada (lib/ads/register.ts y lib/ads/alerts.ts).');
if (!adsSrc.includes('planificador «ads avisos»')) fail('La tarea del planificador «ads avisos» no aparece en el mapa de Google Ads.');
for (const f of ['lib/ads/finding-rules.ts', 'lib/ads/findings.ts', 'lib/ads/alerts.ts', 'lib/ads/landing.ts', 'lib/ads/views.ts', 'lib/ads/decisions.ts']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (paso 2 de Google Ads) no aparece en el mapa de Google Ads.`);
const adsRuleKinds = uniq(all(/kind: '([a-z_]+)', sources:/g, read('lib/ads/finding-rules.ts')));
if (adsRuleKinds.length < 8) fail('No se encuentran las reglas de los hallazgos de Google Ads (ruleDefs en lib/ads/finding-rules.ts).');
for (const k of [...adsRuleKinds, 'fuente_sin_datos']) if (!adsSrc.includes(`«${k}»`)) fail(`La regla «${k}» de Google Ads no aparece en el mapa de Google Ads.`);
// Paso 3 (auditoría de higiene, 28 nov 2026): sus piezas y todos sus controles (AUDIT_CONTROLS) en el mapa.
for (const f of ['lib/ads/audit.ts', 'lib/ads/audit-queries.ts', 'lib/ads/audit-views.ts']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (paso 3 de Google Ads) no aparece en el mapa de Google Ads.`);
const auditLabels = read('lib/ads/audit-labels.ts');
const auditControls = listOf(/AUDIT_CONTROLS = \[([^\]]*)\]/g, auditLabels);
if (auditControls.length < 15) fail('No se encuentran los controles de la auditoría de Google Ads (AUDIT_CONTROLS en lib/ads/audit-labels.ts).');
const controlLabels = uniq(all(/^\s+(\w+): \{ tanda: \d, label: '([^']+)'/gm, auditLabels));
for (const c of auditControls) if (!controlLabels.includes(c)) fail(`El control «${c}» de la auditoría no tiene su texto en CONTROL_INFO.`);
if (!/registerAdsCapabilities\(\)/.test(read('lib/app-wiring.ts'))) fail('El módulo Google Ads no se conecta en wireApp() (lib/app-wiring.ts).');
// Paso 4 (lote de términos, 28 nov 2026): sus piezas, los hallazgos 9 y 10, y todo prompt de IA que usa lib/ads
// (`*_PROMPT = 'ads_…'`) en `prompts: [...]` del mapa de Google Ads, con su examen registrado.
for (const f of ['lib/ads/terms.ts', 'lib/ads/term-queries.ts', 'lib/ads/term-views.ts']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (paso 4 de Google Ads) no aparece en el mapa de Google Ads.`);
for (const k of ['termino_come_gasto', 'lote_terminos']) if (!adsSrc.includes(`«${k}»`)) fail(`El hallazgo «${k}» (paso 4) no aparece en el mapa de Google Ads.`);
const adsCode = fs.readdirSync(path.join(root, 'lib/ads')).filter((f) => f.endsWith('.ts')).map((f) => read(`lib/ads/${f}`)).join('\n');
const adsPrompts = uniq(all(/_PROMPT = '(ads_[a-z_]+)'/g, adsCode));
const adsMappedPrompts = listOf(/prompts: \[([^\]]*)\]/g, adsSrc);
for (const k of adsPrompts) if (!adsMappedPrompts.includes(k)) fail(`Prompt de IA «${k}» (Google Ads) sin entrada en el mapa: añade prompts: ['${k}'] al paso que lo usa.`);
for (const k of adsMappedPrompts) if (!adsPrompts.includes(k)) fail(`El mapa de Google Ads cita el prompt «${k}», que no se usa en lib/ads.`);
if (adsPrompts.length && !adsCode.includes('registerPromptEvalSuite(')) fail('Los prompts de Google Ads no tienen su examen registrado (registerPromptEvalSuite en lib/ads).');
// Paso 5 (lo que no se ve desde las métricas, 29 nov 2026): sus piezas y sus reglas (allRuleDefs en signal-rules.ts).
for (const f of ['lib/ads/signals.ts', 'lib/ads/signal-rules.ts', 'lib/ads/golden-labels.ts']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (paso 5 de Google Ads) no aparece en el mapa de Google Ads.`);
for (const k of uniq(all(/kind: '([a-z_]+)', sources:/g, read('lib/ads/signal-rules.ts')))) if (!adsSrc.includes(`«${k}»`)) fail(`La regla «${k}» (paso 5 de Google Ads) no aparece en el mapa de Google Ads.`);
// Paso 7 (revisión, cierre de mes, previsión e informe al cliente, 29 nov 2026): sus piezas en el mapa, el apartado del
// informe semanal registrado y la rutina diaria colgada de la tarea «google ads».
for (const f of ['lib/ads/revision.ts', 'lib/ads/revision-rules.ts', 'lib/ads/revision-views.ts']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (paso 7 de Google Ads) no aparece en el mapa de Google Ads.`);
if (!/registerReportSection\('ads'/.test(read('lib/ads/register.ts'))) fail('El resumen semanal de Google Ads no está registrado en el informe semanal (registerReportSection en lib/ads/register.ts).');
if (!/runRevisionDaily\(/.test(read('lib/ads/register.ts'))) fail('La rutina diaria del paso 7 de Google Ads (runRevisionDaily) no está colgada de la tarea del planificador.');
// Escritura (paquete C, 29 nov 2026): sus piezas, el script de la MCC y la tarea de la pausa de emergencia en el mapa.
for (const f of ['lib/ads/write-rules.ts', 'lib/ads/writes.ts', 'scripts/google-ads/tope-gasto-mcc.js']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (escritura de Google Ads) no aparece en el mapa de Google Ads.`);
if (!/registerScheduled\(ADS_PAUSE_TASK/.test(read('lib/ads/register.ts')) || !/ADS_PAUSE_TASK = 'ads pausa de emergencia'/.test(read('lib/ads/register.ts'))) fail('La tarea de la pausa de emergencia de Google Ads no está registrada (lib/ads/register.ts).');
if (!adsSrc.includes('planificador «ads pausa de emergencia»')) fail('La tarea del planificador «ads pausa de emergencia» no aparece en el mapa de Google Ads.');
// Paso leads (paquete D, 29 nov 2026): sus piezas, su trabajo «ads.leads» (fuera de ADS_JOB) y su alta en register.ts.
for (const f of ['lib/ads/lead-rules.ts', 'lib/ads/lead-capture-script.ts', 'lib/ads/lead-store.ts', 'lib/ads/lead-views.ts', 'lib/ads/lead-measure.ts', 'lib/ads/lead-upload.ts']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (paso leads de Google Ads) no aparece en el mapa de Google Ads.`);
if (!/LEADS_JOB = 'ads\.leads'/.test(read('lib/ads/lead-jobs.ts'))) fail('No se encuentra el trabajo de leads (LEADS_JOB en lib/ads/lead-jobs.ts).');
if (!adsSrc.includes('«ads.leads»')) fail('El trabajo «ads.leads» de la cola no aparece en el mapa de Google Ads.');
if (!/registerLeadCapabilities\(\)/.test(read('lib/ads/register.ts'))) fail('Lo de leads de Google Ads no se registra (registerLeadCapabilities en lib/ads/register.ts).');
// Paso 10 y paso final (planificación y aprendizaje, 29 nov 2026): sus piezas en el mapa, cada prompt de lib/ads con su
// examen (una suite por prompt) y la herramienta de solo lectura para los agentes registrada.
for (const f of ['lib/ads/plan.ts', 'lib/ads/plan-rules.ts', 'lib/ads/plan-views.ts', 'lib/ads/plan-stats.ts']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (planificación de Google Ads) no aparece en el mapa de Google Ads.`);
for (const k of adsPrompts) if (!new RegExp(`promptKey: (${k.toUpperCase()}|[A-Z_]+_PROMPT)`).test(adsCode) || !adsCode.includes(`'${k}'`)) fail(`El prompt «${k}» de Google Ads no tiene su examen (PromptEvalSuite con su promptKey).`);
if (!/registerAdsPlanEvals\(\)/.test(read('lib/ads/register.ts'))) fail('El examen del redactor de anuncios no se registra (registerAdsPlanEvals en lib/ads/register.ts).');
if (!/registerAdsAgentTools\(\)/.test(read('lib/ads/register.ts')) || !/risk: 'lectura'/.test(read('lib/ads/plan-tool.ts'))) fail('La herramienta «ads_preguntar_cuenta» (INF-06) no está registrada o no es de solo lectura.');
// Paso 6 (diagnóstico con el porqué, 29 nov 2026): sus piezas y el hallazgo 13 en el mapa de Google Ads.
for (const f of ['lib/ads/diagnostics.ts', 'lib/ads/diagnosis-queries.ts', 'lib/ads/diagnosis-views.ts']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (paso 6 de Google Ads) no aparece en el mapa de Google Ads.`);
if (!adsSrc.includes('«caida_leads»')) fail('El hallazgo «caida_leads» (paso 6) no aparece en el mapa de Google Ads.');
// Avisos y tareas (29 nov 2026): la tarea «ads tareas» registrada y en el mapa, y su pieza principal.
if (!/registerScheduled\(ADS_TASKS_TASK/.test(read('lib/ads/register.ts')) || !/ADS_TASKS_TASK = 'ads tareas'/.test(read('lib/ads/avisos-tasks.ts'))) fail('La tarea de las tareas de los avisos de Google Ads no está registrada (lib/ads/register.ts y lib/ads/avisos-tasks.ts).');
if (!adsSrc.includes('planificador «ads tareas»')) fail('La tarea del planificador «ads tareas» no aparece en el mapa de Google Ads.');
for (const f of ['lib/ads/avisos-tasks.ts']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (Avisos y tareas de Google Ads) no aparece en el mapa de Google Ads.`);
// Tanda 3 · lote 3C (calibración y medición, 29 nov 2026): la repetición de 90 días, su trabajo «ads.calibrar», la tarea
// semanal «ads calibracion» registrada y en el mapa, y sus piezas.
if (!/CALIBRATION_JOB = 'ads\.calibrar'/.test(read('lib/ads/replay.ts')) || !/ADS_CALIBRATION_TASK = 'ads calibracion'/.test(read('lib/ads/replay.ts'))) fail('No se encuentran el trabajo y la tarea de la calibración de Google Ads (lib/ads/replay.ts).');
if (!/registerJobKind\(\{ kind: CALIBRATION_JOB/.test(read('lib/ads/register.ts')) || !/registerScheduled\(ADS_CALIBRATION_TASK/.test(read('lib/ads/register.ts'))) fail('La calibración de Google Ads no está registrada (lib/ads/register.ts).');
if (!adsSrc.includes('«ads.calibrar»')) fail('El trabajo «ads.calibrar» de la cola no aparece en el mapa de Google Ads.');
if (!adsSrc.includes('planificador «ads calibracion»')) fail('La tarea del planificador «ads calibracion» no aparece en el mapa de Google Ads.');
for (const f of ['lib/ads/replay.ts', 'lib/ads/tag-check.ts', 'app/(dashboard)/dashboard/ads/ajustes/calibracion-view.tsx']) if (!adsSrc.includes(`'${f}'`)) fail(`La pieza ${f} (calibración de Google Ads) no aparece en el mapa de Google Ads.`);

// 5w. Módulo Web (lib/web/process-map.ts, 11 dic 2026): archivos que cita, todas sus tablas web_*, sus herramientas
// registradas en el núcleo y la conexión en wireApp().
const webSrc = read('lib/web/process-map.ts');
for (const f of uniq(all(/file: '([^']+)'/g, webSrc))) if (!fs.existsSync(path.join(root, f))) fail(`El mapa del módulo Web cita un archivo que no existe: ${f}`);
const webTables = uniq(all(/pgTable\(\s*'(web_\w+)'/g, schemaSrc));
if (webTables.length < 4) fail('No se encuentran las tablas web_* en el esquema.');
for (const t of webTables) if (!webSrc.includes(`'${t}'`)) fail(`La tabla «${t}» (módulo Web) no aparece en el mapa del módulo Web.`);
for (const t of listOf(/tables: \[([^\]]*)\]/g, webSrc)) if (!webTables.includes(t)) fail(`El mapa del módulo Web cita la tabla «${t}», que no existe en el esquema.`);
for (const f of ['lib/web/register.ts', 'lib/web/service.ts', 'lib/web/connector.ts', 'lib/web/page-schema.ts', 'lib/web/provision.ts']) if (!webSrc.includes(`'${f}'`)) fail(`La pieza ${f} del módulo Web no aparece en su mapa.`);
if (!/registerWebCapabilities\(\)/.test(read('lib/app-wiring.ts'))) fail('El módulo Web no se conecta en wireApp() (lib/app-wiring.ts).');
if (!fs.existsSync(path.join(root, 'integrations/wordpress-connector/kijutech-connector/kijutech-connector.php'))) fail('Falta el plugin del conector de WordPress.');

function schemaSrcForAgt() {
  return read('lib/db/schema.ts');
}

// 6. Enlaces entre mapas
const mapIds = all(/^ {2}(\w+): [A-Z_]+,$/gm, mapSrc.slice(mapSrc.indexOf('export const OPS_MAPS')));
const known = new Set([...mapIds, 'clustering', 'competitor_analysis', 'security', 'agentes', 'clientes', 'plataforma', 'rendimiento', 'estrategia', 'errores', 'conocimiento', 'seo_salud', 'ads', 'ai_calidad', 'web']);
for (const id of uniq([...all(/detailMapId: '(\w+)'/g, mapSrc), ...all(/detailMapId: '(\w+)'/g, registrySrc)])) {
  if (!known.has(id)) fail(`detailMapId «${id}» no corresponde a ningún mapa registrado en OPS_MAPS.`);
}
for (const id of mapIds) {
  const opened = new RegExp(`detailMapId: '${id}'`).test(mapSrc + registrySrc);
  if (id !== 'ops' && !opened) fail(`El mapa «${id}» existe pero ningún nodo lo abre (detailMapId).`);
  if (id === 'ops' && !/detailMapId: 'ops'/.test(registrySrc)) fail('El nodo «Operaciones» del nivel 1 no abre el mapa «ops».');
}
for (const p of all(/next: \{ path: \[([^\]]*)\]/g, mapSrc)) {
  for (const id of all(/'([^']+)'/g, p)) if (!known.has(id)) fail(`Un enlace «Sigue en» apunta a un mapa inexistente: ${id}`);
}

// 7. Proveedores de «última ejecución»
for (const k of uniq(all(/live: '(\w+)'/g, mapSrc))) {
  if (!new RegExp(`\\n\\s+${k}:`).test(liveSrc)) fail(`El mapa usa el proveedor live «${k}», que no existe en map-live.ts.`);
}

// 8. Pasos: ids únicos y enlaces `to` válidos dentro de cada mapa
const seen = new Map();
const blocks = mapSrc.split(/\nconst (?:OPS_[A-Z]+|TECH_DEBT): ProcessStep\[\] = \[/).slice(1);
for (const b of blocks) {
  const ids = all(/^ {4}id: '([^']+)'/gm, b);
  for (const id of ids) {
    if (seen.has(id)) fail(`Id de paso repetido en el mapa: ${id}`);
    seen.set(id, true);
  }
  for (const body of all(/ to: \[([^\]]*)\]/g, b)) {
    for (const t of all(/'([^']+)'/g, body)) if (!ids.includes(t)) fail(`Un paso apunta (to) a «${t}», que no existe en su mapa.`);
  }
}

// 9. Nivel 1: Operaciones construido
if (!/id: 'operaciones'[\s\S]*?status: 'built'/.test(registrySrc)) fail('El nodo «Operaciones» del nivel 1 no figura como construido.');

if (problems.length) {
  console.error(`\nMAPA VISUAL: ${problems.length} problema(s)\n`);
  for (const p of problems) console.error(`  ✗ ${p}`);
  console.error('\nActualiza lib/operaciones/process-map.ts (y lib/architecture-map/registry.ts si hace falta) y vuelve a ejecutar.\n');
  process.exit(1);
}
console.log(
  `Mapa Visual OK: ${automationKeys.length} automatizaciones, ${schedulerTasks.length} tareas del planificador, ${promptKeys.size} prompts, ${tables.length} tablas, ${seen.size} pasos en ${mapIds.length} mapas.`
);
