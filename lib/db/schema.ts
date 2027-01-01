import {
  pgTable,
  serial,
  uuid,
  varchar,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  date,
  decimal,
  unique,
  check,
  index,
  uniqueIndex,
  customType,
  bigint,
  bigserial,
  doublePrecision,
  real,
  primaryKey,
  smallint,
  vector,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 100 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  plan: varchar('plan', { length: 20 }).notNull().default('internal'),
  status: varchar('status', { length: 20 }).notNull().default('active'),
  aiKeyModeAllowed: varchar('ai_key_mode_allowed', { length: 20 })
    .notNull()
    .default('platform_only'),
  // Comunicaciones con clientes (cimientos, 23 nov 2026): por defecto, todo lo que sale hacia un cliente pasa por la
  // aprobación del dueño. siempre | nunca. Cada cliente puede heredarlo o fijar el suyo (clients.comms_approval).
  commsApprovalDefault: varchar('comms_approval_default', { length: 10 }).notNull().default('siempre'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const roles = pgTable('roles', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 50 }).notNull().unique(),
  description: text('description'),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id),
  name: varchar('name', { length: 100 }),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: varchar('role', { length: 20 }).notNull().default('member'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  deletedAt: timestamp('deleted_at'),
});

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id),
  name: varchar('name', { length: 200 }).notNull(),
  clientName: varchar('client_name', { length: 200 }),
  domain: varchar('domain', { length: 255 }),
  location: varchar('location', { length: 255 }),
  status: varchar('status', { length: 20 }).notNull().default('active'),
  // Cliente del núcleo al que pertenece el proyecto (14 nov 2026). Obligatorio desde los cimientos (23 nov 2026, CHECK
  // de la migración 0060): solo los proyectos que ya existían sin cliente (legacy) pueden seguir sin él.
  clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
  legacy: boolean('legacy').notNull().default(false),
  // Servicio del proyecto: seo | ads | web | otro. Un cliente puede tener varios proyectos.
  service: varchar('service', { length: 20 }).notNull().default('seo'),
  // Horas al mes del proyecto (las reparte el estratega). Sin valor, se usan las del cliente.
  monthlyHours: decimal('monthly_hours', { precision: 6, scale: 1 }),
  // Resumen del expediente (el detalle vive en el módulo del servicio).
  brief: jsonb('brief'),
  // Proyecto PROPIO de la agencia (agencia, fase 4 / bloque H, 0106, 11 dic 2026): solo sobre estos actúan los objetivos y
  // pasos con efecto en webs. Solo lo marca quien lleva las operaciones (isInboxOwner). Aditiva, por defecto false.
  isOwn: boolean('is_own').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  createdBy: integer('created_by')
    .notNull()
    .references(() => users.id),
});

// --- Cliente (NÚCLEO, 14 nov 2026; docs/DISENO-FICHA-CLIENTE.md) ------------------------------------------------
// La ficha completa del cliente: la ven todos los módulos. Operaciones guarda sus ajustes en ops_clients (mismo id).
export const clients = pgTable(
  'clients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    aliases: jsonb('aliases').$type<string[]>().notNull().default([]),
    // prospecto | onboarding | activo | pausado | baja
    status: varchar('status', { length: 20 }).notNull().default('activo'),
    sector: varchar('sector', { length: 120 }),
    summary: text('summary'),
    logoUrl: varchar('logo_url', { length: 500 }),
    legalName: varchar('legal_name', { length: 255 }),
    taxId: varchar('tax_id', { length: 30 }),
    fiscalAddress: text('fiscal_address'),
    business: text('business'),
    offerings: text('offerings'),
    area: varchar('area', { length: 255 }),
    audience: text('audience'),
    valueProposition: text('value_proposition'),
    brandTone: text('brand_tone'),
    goals: text('goals'),
    strategy: text('strategy'),
    notes: text('notes'),
    // Contrato: solo lo ven y editan los administradores.
    contractServices: text('contract_services'),
    monthlyFee: decimal('monthly_fee', { precision: 10, scale: 2 }),
    contractStart: date('contract_start'),
    contractRenewal: date('contract_renewal'),
    startedAt: date('started_at'),
    endedAt: date('ended_at'),
    endReason: text('end_reason'),
    // Comunicaciones (23 nov 2026): heredar (lo de la cuenta) | siempre (pasan por aprobación) | nunca.
    commsApproval: varchar('comms_approval', { length: 10 }).notNull().default('heredar'),
    // Tipo de negocio de schema.org (p. ej. «HomeAndConstructionBusiness»), 23 nov 2026, migración 0061. Es del cliente,
    // no de un módulo: lo usan el JSON-LD de SEO, la medición de técnicas (por tipo de negocio) y, después, Ads.
    businessType: varchar('business_type', { length: 60 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('clients_tenant_idx').on(table.tenantId, table.status),
    check('clients_status_check', sql`${table.status} IN ('prospecto', 'onboarding', 'activo', 'pausado', 'baja')`),
    check('clients_comms_approval_check', sql`${table.commsApproval} IN ('heredar', 'siempre', 'nunca')`),
  ]
);
export type Client = typeof clients.$inferSelect;

// Personas del cliente. Sus correos sirven para reconocer de qué cliente es un email (un correo, un cliente).
export const clientContacts = pgTable(
  'client_contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    jobTitle: varchar('job_title', { length: 120 }),
    // decisor | facturacion | tecnico | marketing | otro
    role: varchar('role', { length: 20 }).notNull().default('otro'),
    // Siempre en minúsculas.
    email: varchar('email', { length: 255 }),
    phone: varchar('phone', { length: 40 }),
    whatsapp: varchar('whatsapp', { length: 40 }),
    // email | telefono | whatsapp | otro
    preferredChannel: varchar('preferred_channel', { length: 20 }),
    isPrimary: boolean('is_primary').notNull().default(false),
    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('client_contacts_client_idx').on(table.clientId),
    uniqueIndex('client_contacts_email_unique').on(table.tenantId, table.email).where(sql`${table.email} IS NOT NULL`),
    check('client_contacts_role_check', sql`${table.role} IN ('decisor', 'facturacion', 'tecnico', 'marketing', 'otro')`),
    check('client_contacts_channel_check', sql`${table.preferredChannel} IS NULL OR ${table.preferredChannel} IN ('email', 'telefono', 'whatsapp', 'otro')`),
  ]
);
export type ClientContact = typeof clientContacts.$inferSelect;

export const clientLocations = pgTable(
  'client_locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }),
    address: text('address'),
    city: varchar('city', { length: 120 }),
    postalCode: varchar('postal_code', { length: 20 }),
    region: varchar('region', { length: 120 }),
    country: varchar('country', { length: 80 }),
    phone: varchar('phone', { length: 40 }),
    hours: text('hours'),
    isPrimary: boolean('is_primary').notNull().default(false),
    notes: text('notes'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [index('client_locations_client_idx').on(table.clientId)]
);
export type ClientLocation = typeof clientLocations.$inferSelect;

// Webs, dominios y cuentas del cliente. NUNCA contraseñas: solo dónde están los accesos.
export const clientAssets = pgTable(
  'client_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 30 }).notNull(),
    label: varchar('label', { length: 255 }),
    // URL o identificador externo (p. ej. «sc-domain:cliente.com», «properties/123»).
    value: varchar('value', { length: 500 }),
    // sin_revisar | si | pendiente | no | no_aplica
    access: varchar('access', { length: 20 }).notNull().default('sin_revisar'),
    accessNotes: text('access_notes'),
    isPrimary: boolean('is_primary').notNull().default(false),
    // Dominio cuyos correos son de este cliente (null = no reconoce correos). Único por cuenta.
    emailDomain: varchar('email_domain', { length: 255 }),
    notes: text('notes'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('client_assets_client_idx').on(table.clientId),
    uniqueIndex('client_assets_email_domain_unique').on(table.tenantId, table.emailDomain).where(sql`${table.emailDomain} IS NOT NULL`),
    // mapa_contenido (20 nov 2026): enlace al Google Sheet del mapa de contenidos SEO del cliente (lo lleva Mayi).
    check('client_assets_kind_check', sql`${table.kind} IN ('web', 'dominio', 'search_console', 'analytics', 'business_profile', 'google_ads', 'meta', 'instagram', 'tiktok', 'linkedin', 'youtube', 'tienda', 'crm', 'mapa_contenido', 'otro')`),
    check('client_assets_access_check', sql`${table.access} IN ('sin_revisar', 'si', 'pendiente', 'no', 'no_aplica')`),
  ]
);
export type ClientAsset = typeof clientAssets.$inferSelect;

export const clientCompetitors = pgTable(
  'client_competitors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    domain: varchar('domain', { length: 255 }),
    notes: text('notes'),
    // manual | agente | serp (buscador orgánico) | local (paquete local de Google), Hito 2 SEO (0062)
    source: varchar('source', { length: 12 }).notNull().default('manual'),
    // Hito 2 SEO (24 nov 2026, migración 0062): competencia por proyecto, propuesta por la búsqueda y confirmada por una
    // persona. Lo manual o del agente entra confirmado; lo que detecta la búsqueda, propuesto.
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    // propuesto | confirmado | descartado
    status: varchar('status', { length: 12 }).notNull().default('confirmado'),
    // directo | agregador (directorios, marketplaces) | medio
    kind: varchar('kind', { length: 12 }).notNull().default('directo'),
    // { consultas: [...], apariciones, posicionMedia, enPaqueteLocal, … }
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    lastSeen: timestamp('last_seen'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('client_competitors_client_idx').on(table.clientId),
    index('client_competitors_project_idx').on(table.projectId, table.status),
    check('client_competitors_source_check', sql`${table.source} IN ('manual', 'agente', 'serp', 'local')`),
    check('client_competitors_status_check', sql`${table.status} IN ('propuesto', 'confirmado', 'descartado')`),
    check('client_competitors_kind_check', sql`${table.kind} IN ('directo', 'agregador', 'medio')`),
  ]
);
export type ClientCompetitor = typeof clientCompetitors.$inferSelect;

// --- Base de conocimiento (NÚCLEO, 20 nov 2026; diseño docs/DISENO-JEFE-OPERACIONES.md) -----------------------------
// Lo que la agencia sabe hacer y resolver. La usan el jefe de Operaciones (dudas del equipo) y el resto de agentes.
// Solo Enric publica: el equipo envía solicitudes, la IA las redacta y él aprueba, edita o deja «para más tarde».

export const kbCategories = pgTable(
  'kb_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 40 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: timestamp('archived_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [unique('kb_categories_tenant_key_unique').on(table.tenantId, table.key)]
);
export type KbCategory = typeof kbCategories.$inferSelect;

export const kbArticles = pgTable(
  'kb_articles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id').references(() => kbCategories.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 255 }).notNull(),
    // La pregunta o el síntoma («El cliente dice que su web va lenta») y la solución (pasos, con formato Markdown).
    problem: text('problem').notNull().default(''),
    solution: text('solution').notNull().default(''),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    // Enlaces y vídeos: [{ title, url }].
    links: jsonb('links').notNull().default([]),
    // borrador (Enric la escribe) | propuesta (espera su revisión) | mas_tarde (cola para sus horas de conocimiento) |
    // publicada (la usan los agentes) | archivada
    status: varchar('status', { length: 12 }).notNull().default('borrador'),
    // manual | equipo (solicitud de un miembro) | respuesta (de Enric a una duda) | clickup (importada) | dictado | agente
    sourceType: varchar('source_type', { length: 12 }).notNull().default('manual'),
    sourceId: varchar('source_id', { length: 100 }),
    sourceUrl: varchar('source_url', { length: 500 }),
    // Solicitudes del equipo: quién la pidió y el texto tal cual lo escribió.
    requestedByName: varchar('requested_by_name', { length: 255 }),
    requestedByUserId: integer('requested_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    requestText: text('request_text'),
    // Aprender de las correcciones: la primera versión de la IA y cada indicación de Enric al pedir otra versión.
    aiDraft: jsonb('ai_draft'),
    editNotes: jsonb('edit_notes').notNull().default([]),
    // Chat de Telegram en el que Enric pulsó «Cambiar»: su siguiente mensaje es la indicación para la IA.
    awaitingChatId: varchar('awaiting_chat_id', { length: 40 }),
    embedding: vector('embedding', { dimensions: 1536 }),
    embeddingModel: varchar('embedding_model', { length: 80 }),
    embeddedAt: timestamp('embedded_at'),
    timesUsed: integer('times_used').notNull().default(0),
    helpfulCount: integer('helpful_count').notNull().default(0),
    notHelpfulCount: integer('not_helpful_count').notNull().default(0),
    lastUsedAt: timestamp('last_used_at'),
    reviewedAt: timestamp('reviewed_at'),
    reviewedBy: integer('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
    publishedAt: timestamp('published_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('kb_articles_status_idx').on(table.tenantId, table.status, table.updatedAt),
    // Importar dos veces lo mismo (ClickUp) no duplica.
    uniqueIndex('kb_articles_source_unique').on(table.tenantId, table.sourceType, table.sourceId).where(sql`${table.sourceId} IS NOT NULL`),
    // Búsqueda por palabras en español.
    index('kb_articles_fts_idx').using(
      'gin',
      sql`to_tsvector('spanish', coalesce(${table.title}, '') || ' ' || coalesce(${table.problem}, '') || ' ' || coalesce(${table.solution}, ''))`
    ),
    check('kb_articles_status_check', sql`${table.status} IN ('borrador', 'propuesta', 'mas_tarde', 'publicada', 'archivada')`),
    check('kb_articles_source_check', sql`${table.sourceType} IN ('manual', 'equipo', 'respuesta', 'clickup', 'dictado', 'agente')`),
  ]
);
export type KbArticle = typeof kbArticles.$inferSelect;

// Vídeo → borrador de conocimiento (Operaciones, 10 dic 2026; migración 0108). Una fila por entrada (idempotencia): el
// vídeo de ClickUp se transcribe y la IA lo convierte en un borrador «Pendiente de revisar». Nunca publica.
// status: pendiente | procesando | hecho | error (se reintenta hasta 3 veces) | omitido (no se puede: sin vídeo, muy grande…)
export const opsKbVideoJobs = pgTable(
  'ops_kb_video_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    articleId: uuid('article_id')
      .notNull()
      .references(() => kbArticles.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    attempts: integer('attempts').notNull().default(0),
    // Enlace al vídeo SIN el token firmado (el firmado da acceso y caduca: nunca se guarda).
    videoUrl: varchar('video_url', { length: 500 }),
    videoName: varchar('video_name', { length: 255 }),
    videoBytes: integer('video_bytes'),
    mimeType: varchar('mime_type', { length: 80 }),
    durationSec: integer('duration_sec'),
    transcript: text('transcript'),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
    error: text('error'),
    requestedBy: integer('requested_by').references(() => users.id, { onDelete: 'set null' }),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ops_kb_video_jobs_article_unique').on(table.articleId),
    index('ops_kb_video_jobs_status_idx').on(table.tenantId, table.status),
    check('ops_kb_video_jobs_status_check', sql`${table.status} IN ('pendiente', 'procesando', 'hecho', 'error', 'omitido')`),
  ]
);
export type OpsKbVideoJob = typeof opsKbVideoJobs.$inferSelect;

export const aiProviderSettings = pgTable(
  'ai_provider_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 20 }).notNull(),
    apiKeyEncrypted: text('api_key_encrypted'),
    apiKeyIv: text('api_key_iv'),
    model: varchar('model', { length: 100 }).notNull(),
    isActive: boolean('is_active').notNull().default(false),
    isDefault: boolean('is_default').notNull().default(false),
    keyMode: varchar('key_mode', { length: 20 }).notNull().default('platform'),
    // Proveedor/modelo/key de embeddings, independientes del proveedor de
    // chat de esta fila. embeddingProvider null → usa el mismo proveedor
    // (y su apiKeyEncrypted) también para embeddings; ver getEmbeddingConfig()
    // en lib/ai/gateway.ts.
    embeddingApiKeyEncrypted: text('embedding_api_key_encrypted'),
    embeddingApiKeyIv: text('embedding_api_key_iv'),
    embeddingProvider: varchar('embedding_provider', { length: 20 }),
    embeddingModel: varchar('embedding_model', { length: 100 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique().on(table.tenantId, table.provider)]
);

export const aiModelPricing = pgTable(
  'ai_model_pricing',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: varchar('provider', { length: 20 }).notNull(),
    model: varchar('model', { length: 100 }).notNull(),
    inputCostPer1k: decimal('input_cost_per_1k', { precision: 10, scale: 6 })
      .notNull()
      .default('0'),
    outputCostPer1k: decimal('output_cost_per_1k', { precision: 10, scale: 6 })
      .notNull()
      .default('0'),
    effectiveFrom: date('effective_from').notNull().defaultNow(),
    effectiveTo: date('effective_to'),
  },
  (table) => [unique().on(table.provider, table.model, table.effectiveFrom)]
);

export const aiJobs = pgTable('ai_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id').references(() => projects.id, {
    onDelete: 'set null',
  }),
  function: varchar('function', { length: 50 }).notNull(),
  status: varchar('status', { length: 20 }).notNull().default('processing'),
  input: jsonb('input').notNull().default({}),
  output: jsonb('output'),
  error: text('error'),
  provider: varchar('provider', { length: 20 }),
  model: varchar('model', { length: 100 }),
  keyModeUsed: varchar('key_mode_used', { length: 20 }),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  estimatedCost: decimal('estimated_cost', { precision: 10, scale: 6 }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  completedAt: timestamp('completed_at'),
}, (table) => [
  // D4 (19 nov 2026): el vigía de IA y Salud la recorren por cuenta y fecha cada pocos minutos.
  index('ai_jobs_tenant_created_idx').on(table.tenantId, table.createdAt),
]);

export const aiPrompts = pgTable('ai_prompts', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: varchar('key', { length: 100 }).notNull().unique(),
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  systemPrompt: text('system_prompt').notNull(),
  userPromptTemplate: text('user_prompt_template').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  version: integer('version').notNull().default(1),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
});

// Exámenes de prompts (22 nov 2026, aprobado por Enric): cada pasada de la batería de referencia de un prompt desde el
// panel (IA → Prompts → el prompt). Guarda la nota, con qué versión se pasó y qué casos fallaron, para ver si un prompt
// empeora con el tiempo. `draft` = se examinó el borrador del formulario sin guardarlo (prompt_version null).
export const aiPromptEvals = pgTable('ai_prompt_evals', {
  id: uuid('id').primaryKey().defaultRandom(),
  promptKey: varchar('prompt_key', { length: 100 }).notNull(),
  promptVersion: integer('prompt_version'),
  draft: boolean('draft').notNull().default(false),
  // Cuenta cuyos datos (clientes, miembros, caché de ClickUp) se usaron para construir los casos; paga la IA.
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  status: varchar('status', { length: 20 }).notNull().default('en_curso'), // en_curso | ok | error
  passedChecks: integer('passed_checks').notNull().default(0),
  totalChecks: integer('total_checks').notNull().default(0),
  minScorePct: integer('min_score_pct').notNull().default(100),
  passed: boolean('passed'),
  // { cases: [{ key, checks: [{ name, pass, detail }] }], skipped: string[] }
  result: jsonb('result').notNull().default({}),
  error: text('error'),
  costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
  startedBy: integer('started_by').references(() => users.id, { onDelete: 'set null' }),
  startedAt: timestamp('started_at').notNull().defaultNow(),
  finishedAt: timestamp('finished_at'),
}, (table) => [
  index('ai_prompt_evals_key_started_idx').on(table.promptKey, table.startedAt),
  check('ai_prompt_evals_status_check', sql`${table.status} IN ('en_curso', 'ok', 'error')`),
]);

// --- Agencia autónoma, fase 2 (migración 0104, 11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §3.2 y «Auditoría»).
// Núcleo IA (lib/ai/quality): juez de calidad por rúbrica, ficha y mecánico de prompts. Los tipos de entregable los
// registra cada módulo; aquí solo se guardan rúbricas, revisiones, problemas agrupados, arreglos propuestos y los
// casos que el mecánico añade a los exámenes (M11).

// Rúbrica por tipo de entregable, con versiones (editar = versión nueva; una sola activa por tipo). Nace «apagado»; el
// juez cuenta como «en sombra» hasta coincidir con las personas (≥ 85 % en ≥ 30 casos, M8).
export const aiRubrics = pgTable('ai_rubrics', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  deliverableType: varchar('deliverable_type', { length: 60 }).notNull(),
  version: integer('version').notNull(),
  title: varchar('title', { length: 200 }),
  // [{ key, label, weight, kind: 'codigo' | 'ia', must?: boolean }]
  criteria: jsonb('criteria').notNull(),
  passScore: decimal('pass_score', { precision: 4, scale: 3 }).notNull().default('0.700'),
  // M8: por defecto el juez es otro modelo de Anthropic; otro proveedor solo por rúbrica y con la decisión del dueño.
  judgeProvider: varchar('judge_provider', { length: 20 }),
  judgeModel: varchar('judge_model', { length: 100 }),
  samplePct: integer('sample_pct').notNull().default(10),
  mode: varchar('mode', { length: 10 }).notNull().default('apagado'),
  status: varchar('status', { length: 10 }).notNull().default('activa'),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => [
  unique('ai_rubrics_version_unique').on(table.tenantId, table.deliverableType, table.version),
  uniqueIndex('ai_rubrics_active_unique').on(table.tenantId, table.deliverableType).where(sql`${table.status} = 'activa'`),
  check('ai_rubrics_sample_check', sql`${table.samplePct} BETWEEN 0 AND 100`),
  check('ai_rubrics_mode_check', sql`${table.mode} IN ('apagado', 'sombra', 'previo', 'muestreo', 'ambos')`),
  check('ai_rubrics_status_check', sql`${table.status} IN ('activa', 'borrador', 'retirada')`),
]);
export type AiRubric = typeof aiRubrics.$inferSelect;

// Una revisión del juez sobre un entregable (previa, por muestreo o a mano). `independent` = el juez no es el modelo que lo
// produjo (si lo es, no cuenta para la ficha). `human_outcome` se rellena cuando la persona decide.
export const aiQualityReviews = pgTable('ai_quality_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  deliverableType: varchar('deliverable_type', { length: 60 }).notNull(),
  refId: varchar('ref_id', { length: 64 }).notNull(),
  mode: varchar('mode', { length: 10 }).notNull(),
  agentKey: varchar('agent_key', { length: 40 }),
  producerModel: varchar('producer_model', { length: 100 }),
  promptKey: varchar('prompt_key', { length: 100 }),
  promptVersion: integer('prompt_version'),
  rubricId: uuid('rubric_id').references(() => aiRubrics.id, { onDelete: 'set null' }),
  judgeModel: varchar('judge_model', { length: 100 }),
  independent: boolean('independent').notNull().default(true),
  codeChecks: jsonb('code_checks'),
  criteria: jsonb('criteria'),
  score: decimal('score', { precision: 4, scale: 3 }),
  passed: boolean('passed'),
  feedback: text('feedback'),
  costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
  aiJobId: uuid('ai_job_id'),
  humanOutcome: varchar('human_outcome', { length: 12 }),
  judgeDisputed: boolean('judge_disputed').notNull().default(false),
  status: varchar('status', { length: 10 }).notNull().default('hecha'),
  error: text('error'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => [
  unique('ai_quality_reviews_ref_unique').on(table.tenantId, table.deliverableType, table.refId, table.mode),
  index('ai_quality_reviews_agent_idx').on(table.tenantId, table.agentKey, table.createdAt),
  index('ai_quality_reviews_type_idx').on(table.tenantId, table.deliverableType, table.createdAt),
  check('ai_quality_reviews_mode_check', sql`${table.mode} IN ('previo', 'muestreo', 'manual')`),
  check('ai_quality_reviews_status_check', sql`${table.status} IN ('hecha', 'error', 'omitida')`),
  check('ai_quality_reviews_outcome_check', sql`${table.humanOutcome} IS NULL OR ${table.humanOutcome} IN ('aprobado', 'corregido', 'rechazado')`),
]);
export type AiQualityReview = typeof aiQualityReviews.$inferSelect;

// Problemas agrupados por el mecánico: suspensos del mismo criterio con comentarios parecidos (embeddings).
export const aiQualityIssues = pgTable('ai_quality_issues', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  deliverableType: varchar('deliverable_type', { length: 60 }).notNull(),
  criterionKey: varchar('criterion_key', { length: 60 }).notNull(),
  signature: varchar('signature', { length: 200 }).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  examples: jsonb('examples').notNull().default([]),
  occurrences: integer('occurrences').notNull().default(1),
  promptKey: varchar('prompt_key', { length: 100 }),
  status: varchar('status', { length: 10 }).notNull().default('abierta'),
  firstSeen: timestamp('first_seen').notNull().defaultNow(),
  lastSeen: timestamp('last_seen').notNull().defaultNow(),
}, (table) => [
  unique('ai_quality_issues_signature_unique').on(table.tenantId, table.deliverableType, table.signature),
  check('ai_quality_issues_status_check', sql`${table.status} IN ('abierta', 'probando', 'propuesta', 'resuelta', 'descartada')`),
]);
export type AiQualityIssue = typeof aiQualityIssues.$inferSelect;

// Casos que se añaden al examen de un prompt (M11): el mecánico solo propone un arreglo si añade el caso que falló, para
// que «probada» mida que lo arregla y no solo que no empeora. Nunca se borran: se retiran.
export const aiEvalCases = pgTable('ai_eval_cases', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  promptKey: varchar('prompt_key', { length: 100 }).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  input: jsonb('input').notNull(),
  expect: jsonb('expect').notNull(),
  source: varchar('source', { length: 10 }).notNull().default('mecanico'),
  issueId: uuid('issue_id').references(() => aiQualityIssues.id, { onDelete: 'set null' }),
  reviewId: uuid('review_id').references(() => aiQualityReviews.id, { onDelete: 'set null' }),
  status: varchar('status', { length: 10 }).notNull().default('activo'),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => [
  index('ai_eval_cases_prompt_idx').on(table.tenantId, table.promptKey, table.status),
  check('ai_eval_cases_source_check', sql`${table.source} IN ('mecanico', 'manual')`),
  check('ai_eval_cases_status_check', sql`${table.status} IN ('activo', 'retirado')`),
]);
export type AiEvalCase = typeof aiEvalCases.$inferSelect;

// Arreglo de prompt propuesto por el mecánico, con su examen antes y después. Solo lo aplica un super_admin con un clic.
export const aiFixProposals = pgTable('ai_fix_proposals', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  issueId: uuid('issue_id').notNull().references(() => aiQualityIssues.id, { onDelete: 'cascade' }),
  promptKey: varchar('prompt_key', { length: 100 }),
  baseVersion: integer('base_version'),
  proposedSystem: text('proposed_system'),
  proposedUser: text('proposed_user'),
  rationale: text('rationale'),
  evalCaseId: uuid('eval_case_id').references(() => aiEvalCases.id, { onDelete: 'set null' }),
  evalBeforeId: uuid('eval_before_id'),
  evalAfterId: uuid('eval_after_id'),
  scoreBefore: decimal('score_before', { precision: 4, scale: 3 }),
  scoreAfter: decimal('score_after', { precision: 4, scale: 3 }),
  status: varchar('status', { length: 10 }).notNull().default('preparando'),
  error: text('error'),
  decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
  decidedAt: timestamp('decided_at'),
  costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => [
  index('ai_fix_proposals_status_idx').on(table.tenantId, table.status, table.createdAt),
  check('ai_fix_proposals_status_check', sql`${table.status} IN ('preparando', 'probada', 'propuesta', 'aplicada', 'rechazada', 'fallida')`),
]);
export type AiFixProposal = typeof aiFixProposals.$inferSelect;

export const aiClusteringExamples = pgTable('ai_clustering_examples', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  keywords: jsonb('keywords').notNull(),
  serpSignals: jsonb('serp_signals').notNull().default([]),
  clusterTitle: varchar('cluster_title').notNull(),
  targetUrl: varchar('target_url'),
  searchIntent: varchar('search_intent'),
  contentType: varchar('content_type'),
  destination: varchar('destination'),
  urlType: varchar('url_type'),
  embedding: vector('embedding', { dimensions: 1536 }),
  feedbackType: varchar('feedback_type').notNull().default('confirmed'),
  sourceJobId: uuid('source_job_id').references(() => aiJobs.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const aiIntentModifiers = pgTable(
  'ai_intent_modifiers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    modifier: varchar('modifier', { length: 100 }).notNull(),
    effect: varchar('effect', { length: 20 }).notNull(),
    confidence: integer('confidence').notNull().default(70),
    source: varchar('source', { length: 20 }).notNull().default('ai_classified'),
    timesSeen: integer('times_seen').notNull().default(1),
    language: varchar('language', { length: 5 }).notNull().default('es'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique().on(table.modifier, table.language)]
);

export const aiClusteringFeedback = pgTable('ai_clustering_feedback', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  jobId: uuid('job_id').references(() => aiJobs.id, { onDelete: 'set null' }),
  feedbackType: varchar('feedback_type', { length: 30 }).notNull(),
  originalValue: jsonb('original_value'),
  correctedValue: jsonb('corrected_value'),
  clusterId: uuid('cluster_id').references(() => seoKwClusters.id, { onDelete: 'set null' }),
  keyword: varchar('keyword'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const modules = pgTable('modules', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: varchar('key', { length: 50 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  version: varchar('version', { length: 20 }),
  active: boolean('active').notNull().default(true),
});

export const projectModules = pgTable(
  'project_modules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    moduleKey: varchar('module_key', { length: 50 })
      .notNull()
      .references(() => modules.key),
    activatedAt: timestamp('activated_at').notNull().defaultNow(),
  },
  (table) => [unique().on(table.projectId, table.moduleKey)]
);

export const seoStageProgress = pgTable(
  'seo_stage_progress',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    stageKey: varchar('stage_key', { length: 50 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [unique().on(table.projectId, table.stageKey)]
);

export const seoKnowledgeCards = pgTable('seo_knowledge_cards', {
  id: uuid('id').primaryKey().defaultRandom(),
  stageKey: varchar('stage_key', { length: 50 }).notNull(),
  order: integer('order').notNull(),
  title: varchar('title', { length: 200 }).notNull(),
  content: text('content').notNull(),
  cardType: varchar('card_type', { length: 30 }).notNull(),
  contextKey: varchar('context_key', { length: 100 }),
});

export const seoSettings = pgTable('seo_settings', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: varchar('key', { length: 100 }).notNull().unique(),
  value: text('value'),
  label: varchar('label', { length: 200 }).notNull(),
  description: text('description'),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const seoKickoffAnswers = pgTable(
  'seo_kickoff_answers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    questionKey: varchar('question_key', { length: 100 }).notNull(),
    answer: text('answer'),
    answeredAt: timestamp('answered_at'),
  },
  (table) => [unique().on(table.projectId, table.questionKey)]
);

export const seoAuditFindings = pgTable(
  'seo_audit_findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    area: varchar('area', { length: 100 }).notNull(),
    checkPoint: varchar('check_point', { length: 100 }).notNull(),
    status: varchar('status', { length: 20 }),
    finding: text('finding'),
    priority: varchar('priority', { length: 20 }),
    recommendedAction: text('recommended_action'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [unique().on(table.projectId, table.area, table.checkPoint)]
);

export const seoOnboardingChecklist = pgTable(
  'seo_onboarding_checklist',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    itemKey: varchar('item_key', { length: 50 }).notNull(),
    checked: boolean('checked').notNull().default(false),
    checkedAt: timestamp('checked_at'),
    isCustom: boolean('is_custom').notNull().default(false),
  },
  (table) => [unique().on(table.projectId, table.itemKey)]
);

export const seoKwCompetitors = pgTable('seo_kw_competitors', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }).notNull(),
  url: varchar('url', { length: 500 }).notNull(),
  targetKeyword: varchar('target_keyword', { length: 255 }).notNull(),
  position: integer('position'),
  order: integer('order').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const seoKwRaw = pgTable(
  'seo_kw_raw',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    keyword: varchar('keyword', { length: 255 }).notNull(),
    monthlyVolume: integer('monthly_volume'),
    assigned: boolean('assigned').notNull().default(false),
    serankingPosition: integer('seranking_position'),
    serankingPrevPosition: integer('seranking_prev_position'),
    serankingDifficulty: integer('seranking_difficulty'),
    serankingUrl: varchar('seranking_url', { length: 500 }),
    serankingSerpFeatures: text('seranking_serp_features'),
    source: varchar('source', { length: 20 }).notNull().default('manual'),
    embedding: vector('embedding', { dimensions: 1536 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [unique().on(table.projectId, table.keyword)]
);

export const seoKwClusters = pgTable('seo_kw_clusters', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 200 }).notNull(),
  targetUrl: varchar('target_url', { length: 500 }),
  status: varchar('status', { length: 20 }).notNull().default('pending'),
  priority: integer('priority').notNull().default(0),
  difficulty: varchar('difficulty', { length: 20 }),
  clientNote: text('client_note'),
  notes: text('notes'),
  urlType: varchar('url_type', { length: 50 }),
  isAiSuggested: boolean('is_ai_suggested').notNull().default(false),
  reasoning: text('reasoning'),
  lowVolume: boolean('low_volume').notNull().default(false),
  destination: varchar('destination', { length: 20 }),
  contentType: varchar('content_type', { length: 30 }),
  searchIntent: varchar('search_intent', { length: 20 }),
  strategyNote: text('strategy_note'),
  embedding: vector('embedding', { dimensions: 1536 }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const seoKwClusterKeywords = pgTable('seo_kw_cluster_keywords', {
  id: uuid('id').primaryKey().defaultRandom(),
  clusterId: uuid('cluster_id')
    .notNull()
    .references(() => seoKwClusters.id, { onDelete: 'cascade' }),
  keyword: varchar('keyword', { length: 255 }).notNull(),
  monthlyVolume: integer('monthly_volume'),
  difficulty: integer('difficulty'),
  isPrimary: boolean('is_primary').notNull().default(false),
  pendingVerification: boolean('pending_verification').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// Fase D — Bloque 1: URLs top 5 de Google introducidas a mano por keyword
// research para un cluster, con el resultado del scraping (Capa de
// competitor-scraper.ts). El análisis IA sobre estos datos (Parte 2) vive
// en seoCompetitorAnalysis, no aquí.
export const seoClusterCompetitors = pgTable(
  'seo_cluster_competitors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clusterId: uuid('cluster_id')
      .notNull()
      .references(() => seoKwClusters.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    position: integer('position').notNull(),
    scrapedAt: timestamp('scraped_at'),
    scrapeStatus: varchar('scrape_status', { length: 20 }).notNull().default('pending'),
    rawScrapedData: jsonb('raw_scraped_data'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [check('position_range', sql`${table.position} BETWEEN 1 AND 5`)]
);

// Resultado del análisis IA (Parte 2, todavía no implementada) sobre las
// seoClusterCompetitors ya scrapeadas de un cluster.
export const seoCompetitorAnalysis = pgTable('seo_competitor_analysis', {
  id: uuid('id').primaryKey().defaultRandom(),
  clusterId: uuid('cluster_id')
    .notNull()
    .references(() => seoKwClusters.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  analysisJson: jsonb('analysis_json').notNull(),
  modelUsed: varchar('model_used', { length: 100 }),
  tokensUsed: integer('tokens_used'),
  costEstimate: decimal('cost_estimate', { precision: 10, scale: 6 }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// Fase D — Bloque 2: plan de contenido satélite para un cluster PILAR
// (transaccional/local). Un plan por cluster, se regenera en vez de
// acumular histórico — mismo patrón que seoCompetitorAnalysis de arriba.
// Sigue el SQL literal aprobado explícitamente por Enric: created_at /
// updated_at con zona horaria (timestamptz, distinto del resto de tablas
// de este archivo) y sin NOT NULL en ninguna columna salvo las FK.
export const seoClusterContentPlan = pgTable(
  'seo_cluster_content_plan',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clusterId: uuid('cluster_id')
      .notNull()
      .references(() => seoKwClusters.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    manualQuestions: jsonb('manual_questions').default([]),
    analysisJson: jsonb('analysis_json'),
    modelUsed: text('model_used'),
    tokensUsed: integer('tokens_used'),
    costEstimate: decimal('cost_estimate', { precision: 10, scale: 6 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  },
  (table) => [unique('unique_cluster_content_plan').on(table.clusterId)]
);

export const seoShareTokens = pgTable('seo_share_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .unique()
    .references(() => projects.id, { onDelete: 'cascade' }),
  token: varchar('token', { length: 255 }).notNull().unique(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const seoKwProgress = pgTable(
  'seo_kw_progress',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    step: varchar('step', { length: 20 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    targetKeyword: varchar('target_keyword', { length: 255 }),
    notes: text('notes'),
    instructionsText: text('instructions_text'),
    tutorText: text('tutor_text'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [unique().on(table.projectId, table.step)]
);

export const userRoles = pgTable('user_roles', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id),
  roleId: uuid('role_id')
    .notNull()
    .references(() => roles.id),
  projectId: uuid('project_id').references(() => projects.id),
});

export const teams = pgTable('teams', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  stripeCustomerId: text('stripe_customer_id').unique(),
  stripeSubscriptionId: text('stripe_subscription_id').unique(),
  stripeProductId: text('stripe_product_id'),
  planName: varchar('plan_name', { length: 50 }),
  subscriptionStatus: varchar('subscription_status', { length: 20 }),
});

export const teamMembers = pgTable('team_members', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id),
  teamId: integer('team_id')
    .notNull()
    .references(() => teams.id),
  role: varchar('role', { length: 50 }).notNull(),
  joinedAt: timestamp('joined_at').notNull().defaultNow(),
});

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id')
    .notNull()
    .references(() => teams.id),
  userId: integer('user_id').references(() => users.id),
  action: text('action').notNull(),
  timestamp: timestamp('timestamp').notNull().defaultNow(),
  ipAddress: varchar('ip_address', { length: 45 }),
});

export const invitations = pgTable('invitations', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id')
    .notNull()
    .references(() => teams.id),
  email: varchar('email', { length: 255 }).notNull(),
  role: varchar('role', { length: 50 }).notNull(),
  invitedBy: integer('invited_by')
    .notNull()
    .references(() => users.id),
  invitedAt: timestamp('invited_at').notNull().defaultNow(),
  status: varchar('status', { length: 20 }).notNull().default('pending'),
});

export const teamsRelations = relations(teams, ({ many }) => ({
  teamMembers: many(teamMembers),
  activityLogs: many(activityLogs),
  invitations: many(invitations),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [users.tenantId],
    references: [tenants.id],
  }),
  teamMembers: many(teamMembers),
  invitationsSent: many(invitations),
  userRoles: many(userRoles),
}));

export const tenantsRelations = relations(tenants, ({ many }) => ({
  users: many(users),
  projects: many(projects),
  aiProviderSettings: many(aiProviderSettings),
  aiJobs: many(aiJobs),
}));

export const aiProviderSettingsRelations = relations(aiProviderSettings, ({ one }) => ({
  tenant: one(tenants, {
    fields: [aiProviderSettings.tenantId],
    references: [tenants.id],
  }),
}));

export const aiJobsRelations = relations(aiJobs, ({ one }) => ({
  tenant: one(tenants, {
    fields: [aiJobs.tenantId],
    references: [tenants.id],
  }),
  project: one(projects, {
    fields: [aiJobs.projectId],
    references: [projects.id],
  }),
}));

export const aiPromptsRelations = relations(aiPrompts, ({ one }) => ({
  updatedByUser: one(users, {
    fields: [aiPrompts.updatedBy],
    references: [users.id],
  }),
}));

export const rolesRelations = relations(roles, ({ many }) => ({
  userRoles: many(userRoles),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [projects.tenantId],
    references: [tenants.id],
  }),
  createdBy: one(users, {
    fields: [projects.createdBy],
    references: [users.id],
  }),
  userRoles: many(userRoles),
  projectModules: many(projectModules),
  seoStageProgress: many(seoStageProgress),
  seoKickoffAnswers: many(seoKickoffAnswers),
  seoAuditFindings: many(seoAuditFindings),
  seoOnboardingChecklist: many(seoOnboardingChecklist),
  seoKwCompetitors: many(seoKwCompetitors),
  seoKwRaw: many(seoKwRaw),
  seoKwClusters: many(seoKwClusters),
  seoKwProgress: many(seoKwProgress),
  aiJobs: many(aiJobs),
}));

export const modulesRelations = relations(modules, ({ many }) => ({
  projectModules: many(projectModules),
}));

export const projectModulesRelations = relations(projectModules, ({ one }) => ({
  project: one(projects, {
    fields: [projectModules.projectId],
    references: [projects.id],
  }),
  module: one(modules, {
    fields: [projectModules.moduleKey],
    references: [modules.key],
  }),
}));

export const seoStageProgressRelations = relations(seoStageProgress, ({ one }) => ({
  project: one(projects, {
    fields: [seoStageProgress.projectId],
    references: [projects.id],
  }),
}));

export const seoKickoffAnswersRelations = relations(seoKickoffAnswers, ({ one }) => ({
  project: one(projects, {
    fields: [seoKickoffAnswers.projectId],
    references: [projects.id],
  }),
}));

export const seoAuditFindingsRelations = relations(seoAuditFindings, ({ one }) => ({
  project: one(projects, {
    fields: [seoAuditFindings.projectId],
    references: [projects.id],
  }),
}));

export const seoKwCompetitorsRelations = relations(seoKwCompetitors, ({ one }) => ({
  project: one(projects, {
    fields: [seoKwCompetitors.projectId],
    references: [projects.id],
  }),
}));

export const seoKwRawRelations = relations(seoKwRaw, ({ one }) => ({
  project: one(projects, {
    fields: [seoKwRaw.projectId],
    references: [projects.id],
  }),
}));

export const seoKwClustersRelations = relations(seoKwClusters, ({ one, many }) => ({
  project: one(projects, {
    fields: [seoKwClusters.projectId],
    references: [projects.id],
  }),
  keywords: many(seoKwClusterKeywords),
  competitors: many(seoClusterCompetitors),
  competitorAnalyses: many(seoCompetitorAnalysis),
}));

export const seoClusterCompetitorsRelations = relations(seoClusterCompetitors, ({ one }) => ({
  cluster: one(seoKwClusters, {
    fields: [seoClusterCompetitors.clusterId],
    references: [seoKwClusters.id],
  }),
  tenant: one(tenants, {
    fields: [seoClusterCompetitors.tenantId],
    references: [tenants.id],
  }),
}));

export const seoCompetitorAnalysisRelations = relations(seoCompetitorAnalysis, ({ one }) => ({
  cluster: one(seoKwClusters, {
    fields: [seoCompetitorAnalysis.clusterId],
    references: [seoKwClusters.id],
  }),
  tenant: one(tenants, {
    fields: [seoCompetitorAnalysis.tenantId],
    references: [tenants.id],
  }),
}));

export const seoClusterContentPlanRelations = relations(seoClusterContentPlan, ({ one }) => ({
  cluster: one(seoKwClusters, {
    fields: [seoClusterContentPlan.clusterId],
    references: [seoKwClusters.id],
  }),
  tenant: one(tenants, {
    fields: [seoClusterContentPlan.tenantId],
    references: [tenants.id],
  }),
}));

export const seoKwClusterKeywordsRelations = relations(
  seoKwClusterKeywords,
  ({ one }) => ({
    cluster: one(seoKwClusters, {
      fields: [seoKwClusterKeywords.clusterId],
      references: [seoKwClusters.id],
    }),
  })
);

export const seoShareTokensRelations = relations(seoShareTokens, ({ one }) => ({
  project: one(projects, {
    fields: [seoShareTokens.projectId],
    references: [projects.id],
  }),
}));

export const seoKwProgressRelations = relations(seoKwProgress, ({ one }) => ({
  project: one(projects, {
    fields: [seoKwProgress.projectId],
    references: [projects.id],
  }),
}));

export const seoOnboardingChecklistRelations = relations(
  seoOnboardingChecklist,
  ({ one }) => ({
    project: one(projects, {
      fields: [seoOnboardingChecklist.projectId],
      references: [projects.id],
    }),
  })
);

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(users, {
    fields: [userRoles.userId],
    references: [users.id],
  }),
  role: one(roles, {
    fields: [userRoles.roleId],
    references: [roles.id],
  }),
  project: one(projects, {
    fields: [userRoles.projectId],
    references: [projects.id],
  }),
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  team: one(teams, {
    fields: [invitations.teamId],
    references: [teams.id],
  }),
  invitedBy: one(users, {
    fields: [invitations.invitedBy],
    references: [users.id],
  }),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id],
  }),
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id],
  }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  team: one(teams, {
    fields: [activityLogs.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [activityLogs.userId],
    references: [users.id],
  }),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Team = typeof teams.$inferSelect;
export type NewTeam = typeof teams.$inferInsert;
export type TeamMember = typeof teamMembers.$inferSelect;
export type NewTeamMember = typeof teamMembers.$inferInsert;
export type ActivityLog = typeof activityLogs.$inferSelect;
export type NewActivityLog = typeof activityLogs.$inferInsert;
export type Invitation = typeof invitations.$inferSelect;
export type NewInvitation = typeof invitations.$inferInsert;
export type Tenant = typeof tenants.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;
export type Role = typeof roles.$inferSelect;
export type NewRole = typeof roles.$inferInsert;
export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type UserRole = typeof userRoles.$inferSelect;
export type NewUserRole = typeof userRoles.$inferInsert;
export type Module = typeof modules.$inferSelect;
export type NewModule = typeof modules.$inferInsert;
export type ProjectModule = typeof projectModules.$inferSelect;
export type NewProjectModule = typeof projectModules.$inferInsert;
export type SeoStageProgress = typeof seoStageProgress.$inferSelect;
export type NewSeoStageProgress = typeof seoStageProgress.$inferInsert;
export type SeoKnowledgeCard = typeof seoKnowledgeCards.$inferSelect;
export type NewSeoKnowledgeCard = typeof seoKnowledgeCards.$inferInsert;
export type SeoKickoffAnswer = typeof seoKickoffAnswers.$inferSelect;
export type NewSeoKickoffAnswer = typeof seoKickoffAnswers.$inferInsert;
export type SeoAuditFinding = typeof seoAuditFindings.$inferSelect;
export type NewSeoAuditFinding = typeof seoAuditFindings.$inferInsert;
export type SeoOnboardingChecklistItem = typeof seoOnboardingChecklist.$inferSelect;
export type NewSeoOnboardingChecklistItem = typeof seoOnboardingChecklist.$inferInsert;
export type SeoSetting = typeof seoSettings.$inferSelect;
export type NewSeoSetting = typeof seoSettings.$inferInsert;
export type SeoKwCompetitor = typeof seoKwCompetitors.$inferSelect;
export type NewSeoKwCompetitor = typeof seoKwCompetitors.$inferInsert;
export type SeoKwRaw = typeof seoKwRaw.$inferSelect;
export type NewSeoKwRaw = typeof seoKwRaw.$inferInsert;
export type SeoKwCluster = typeof seoKwClusters.$inferSelect;
export type NewSeoKwCluster = typeof seoKwClusters.$inferInsert;
export type SeoKwClusterKeyword = typeof seoKwClusterKeywords.$inferSelect;
export type NewSeoKwClusterKeyword = typeof seoKwClusterKeywords.$inferInsert;
export type SeoClusterCompetitor = typeof seoClusterCompetitors.$inferSelect;
export type NewSeoClusterCompetitor = typeof seoClusterCompetitors.$inferInsert;
export type SeoCompetitorAnalysis = typeof seoCompetitorAnalysis.$inferSelect;
export type NewSeoCompetitorAnalysis = typeof seoCompetitorAnalysis.$inferInsert;
export type SeoClusterContentPlan = typeof seoClusterContentPlan.$inferSelect;
export type NewSeoClusterContentPlan = typeof seoClusterContentPlan.$inferInsert;
export type SeoShareToken = typeof seoShareTokens.$inferSelect;
export type NewSeoShareToken = typeof seoShareTokens.$inferInsert;
export type SeoKwProgress = typeof seoKwProgress.$inferSelect;
export type NewSeoKwProgress = typeof seoKwProgress.$inferInsert;
export type AiProviderSetting = typeof aiProviderSettings.$inferSelect;
export type NewAiProviderSetting = typeof aiProviderSettings.$inferInsert;
export type AiModelPricing = typeof aiModelPricing.$inferSelect;
export type NewAiModelPricing = typeof aiModelPricing.$inferInsert;
export type AiJob = typeof aiJobs.$inferSelect;
export type NewAiJob = typeof aiJobs.$inferInsert;
export type AiPrompt = typeof aiPrompts.$inferSelect;
export type AiPromptEval = typeof aiPromptEvals.$inferSelect;
export type NewAiPrompt = typeof aiPrompts.$inferInsert;
export type AiClusteringExample = typeof aiClusteringExamples.$inferSelect;
export type NewAiClusteringExample = typeof aiClusteringExamples.$inferInsert;
export type AiIntentModifier = typeof aiIntentModifiers.$inferSelect;
export type NewAiIntentModifier = typeof aiIntentModifiers.$inferInsert;
export type AiClusteringFeedback = typeof aiClusteringFeedback.$inferSelect;
export type NewAiClusteringFeedback = typeof aiClusteringFeedback.$inferInsert;
// ---------------------------------------------------------------------------
// Módulo Operaciones (prefijo ops_)
// ---------------------------------------------------------------------------

// Token personal de ClickUp, cifrado con lib/ai/encryption.ts — mismo formato
// que ai_provider_settings (api_key_encrypted lleva la etiqueta GCM incluida).
export const opsClickupConnections = pgTable('ops_clickup_connections', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  apiKeyEncrypted: text('api_key_encrypted').notNull(),
  apiKeyIv: text('api_key_iv').notNull(),
  workspaceId: varchar('workspace_id', { length: 50 }),
  // Datos de la última sincronización de la estructura de ClickUp (caché).
  workspaceName: varchar('workspace_name', { length: 255 }),
  meClickupId: varchar('me_clickup_id', { length: 50 }),
  meUsername: varchar('me_username', { length: 255 }),
  structureSyncedAt: timestamp('structure_synced_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export type OpsClickupConnection = typeof opsClickupConnections.$inferSelect;

// Caché de la estructura de ClickUp (espacios, listas, miembros): las pantallas
// leen de aquí en vez de llamar a ClickUp (límite de 100 peticiones/minuto).
// Solo se guardan las listas de los espacios seleccionados (selected = true).
export const opsClickupSpaces = pgTable(
  'ops_clickup_spaces',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupSpaceId: varchar('clickup_space_id', { length: 50 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    selected: boolean('selected').notNull().default(false),
    syncedAt: timestamp('synced_at').notNull().defaultNow(),
  },
  (table) => [unique('ops_clickup_spaces_tenant_space_unique').on(table.tenantId, table.clickupSpaceId)]
);

export const opsClickupLists = pgTable(
  'ops_clickup_lists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupListId: varchar('clickup_list_id', { length: 50 }).notNull(),
    clickupSpaceId: varchar('clickup_space_id', { length: 50 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    folderName: varchar('folder_name', { length: 255 }),
    syncedAt: timestamp('synced_at').notNull().defaultNow(),
    // Campo personalizado "Cliente" de la lista (ops_clickup_fields.clickup_field_id); null = no tiene.
    clientFieldId: varchar('client_field_id', { length: 50 }),
    // Cuándo se comprobaron los campos de esta lista (null = nunca).
    fieldsSyncedAt: timestamp('fields_synced_at'),
    // Estados de la lista: [{ status, type }] (type: open | custom | done | closed).
    statuses: jsonb('statuses').$type<{ status: string; type: string }[]>(),
  },
  (table) => [
    unique('ops_clickup_lists_tenant_list_unique').on(table.tenantId, table.clickupListId),
    index('ops_clickup_lists_tenant_space_idx').on(table.tenantId, table.clickupSpaceId),
  ]
);

// Campos personalizados desplegables (p. ej. "Cliente") con sus opciones. Se guardan una sola
// vez por campo: el mismo campo vale para muchas listas.
export const opsClickupFields = pgTable(
  'ops_clickup_fields',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupFieldId: varchar('clickup_field_id', { length: 50 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    type: varchar('type', { length: 30 }).notNull(),
    options: jsonb('options').$type<{ id: string; label: string }[]>().notNull().default([]),
    syncedAt: timestamp('synced_at').notNull().defaultNow(),
  },
  (table) => [unique('ops_clickup_fields_tenant_field_unique').on(table.tenantId, table.clickupFieldId)]
);

export const opsClickupMembers = pgTable(
  'ops_clickup_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupUserId: varchar('clickup_user_id', { length: 50 }).notNull(),
    username: varchar('username', { length: 255 }).notNull(),
    email: varchar('email', { length: 255 }),
    syncedAt: timestamp('synced_at').notNull().defaultNow(),
  },
  (table) => [unique('ops_clickup_members_tenant_user_unique').on(table.tenantId, table.clickupUserId)]
);

// Registro de peticiones a ClickUp (para el contador y la tabla de Ajustes).
// Los registros de más de 24 h se borran solos (ver lib/operaciones/clickup.ts).
export const opsClickupRequests = pgTable(
  'ops_clickup_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    requestedAt: timestamp('requested_at').notNull().defaultNow(),
    method: varchar('method', { length: 10 }).notNull(),
    endpoint: varchar('endpoint', { length: 200 }).notNull(),
    status: integer('status').notNull(),
    durationMs: integer('duration_ms').notNull(),
  },
  (table) => [index('ops_clickup_requests_tenant_time_idx').on(table.tenantId, table.requestedAt)]
);

// Bloc de notas: texto libre (escrito o dictado) que la IA convierte en uno o
// varios encargos. Se autoguarda; estado 'borrador' → 'convertida'.
export const opsNotes = pgTable(
  'ops_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id),
    content: text('content').notNull().default(''),
    clickupSpaceId: varchar('clickup_space_id', { length: 50 }),
    clickupSpaceName: varchar('clickup_space_name', { length: 255 }),
    assigneeClickupId: varchar('assignee_clickup_id', { length: 50 }),
    assigneeName: varchar('assignee_name', { length: 255 }),
    status: varchar('status', { length: 20 }).notNull().default('borrador'),
    // Última propuesta de la IA (encargos + no_convertido) para que la
    // pantalla de revisión sobreviva a una recarga sin volver a llamar a la IA.
    proposal: jsonb('proposal'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    convertedAt: timestamp('converted_at'),
  },
  (table) => [
    check('ops_notes_status_check', sql`${table.status} IN ('borrador', 'convertida')`),
    index('ops_notes_tenant_updated_idx').on(table.tenantId, table.updatedAt),
  ]
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

// El audio vive en la base de datos: el contenedor se recrea en cada
// despliegue (un archivo en disco se perdería), el volumen de Postgres no.
export const opsNoteAudios = pgTable(
  'ops_note_audios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    noteId: uuid('note_id')
      .notNull()
      .references(() => opsNotes.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    data: bytea('data').notNull(),
    transcript: text('transcript'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('ops_note_audios_note_idx').on(table.noteId)]
);

// Ajustes del módulo Operaciones por cuenta (clave/valor). De momento:
// 'transcription_model' (modelo de Gemini para transcribir audio).
export const opsSettings = pgTable(
  'ops_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 100 }).notNull(),
    value: text('value').notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique('ops_settings_tenant_key_unique').on(table.tenantId, table.key)]
);

// Tarjeta de Acción (F1, 13 dic 2026; docs/PLAN-TARJETA-ACCION.md §4.2): eventos de SOLO AÑADIR de las tarjetas (aplicada,
// hecha a mano, descartada con motivo, explicación confusa…). No guarda estado: lo abierto lo dice siempre la fuente. Sirve
// para el historial, el tiempo hasta decidir, la utilidad de cada tipo de tarea y la escalera de confianza (F3).
export const opsCardEvents = pgTable(
  'ops_card_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceKey: varchar('source_key', { length: 40 }).notNull(),
    itemId: varchar('item_id', { length: 64 }).notNull(),
    taskType: varchar('task_type', { length: 40 }).notNull(),
    event: varchar('event', { length: 20 }).notNull(),
    title: varchar('title', { length: 300 }),
    clientName: varchar('client_name', { length: 255 }),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorName: varchar('actor_name', { length: 120 }),
    reason: varchar('reason', { length: 20 }),
    note: text('note'),
    msToDecide: integer('ms_to_decide'),
    level: varchar('level', { length: 2 }),
    message: text('message'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ops_card_events_type_idx').on(table.tenantId, table.taskType, table.createdAt),
    index('ops_card_events_item_idx').on(table.tenantId, table.sourceKey, table.itemId),
    index('ops_card_events_recent_idx').on(table.tenantId, table.createdAt),
    check('ops_card_events_event_check', sql`${table.event} IN ('aplicada', 'hecha_humano', 'descartada', 'deshecha', 'explicacion_confusa', 'fallo')`),
    check('ops_card_events_reason_check', sql`${table.reason} IS NULL OR ${table.reason} IN ('ya_hecho', 'no_problema', 'no_encaja', 'dato_mal', 'ahora_no', 'otro')`),
    check('ops_card_events_level_check', sql`${table.level} IS NULL OR ${table.level} IN ('N0', 'N1', 'N2', 'N3')`),
  ]
);
export type OpsCardEvent = typeof opsCardEvents.$inferSelect;

// --- Cabina del piloto (M1 del modelo operativo, 13 dic 2026; docs/M1-CABINA-PILOTO.md). Migración 0113, solo aditiva. ---

// Segunda verificación (§6.4): un reto de un solo uso por persona y tarjeta. Cuenta el primer intento; si la tarjeta
// cambia (huella distinta), el reto no vale. La respuesta correcta nunca sale al navegador.
export const opsCardChallenges = pgTable(
  'ops_card_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    sourceKey: varchar('source_key', { length: 40 }).notNull(),
    itemId: varchar('item_id', { length: 64 }).notNull(),
    cardHash: varchar('card_hash', { length: 64 }).notNull(),
    about: varchar('about', { length: 10 }).notNull(),
    options: jsonb('options').$type<string[]>().notNull(),
    answer: integer('answer').notNull(),
    trap: boolean('trap').notNull().default(false),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    ok: boolean('ok'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ops_card_challenges_item_idx').on(table.tenantId, table.userId, table.sourceKey, table.itemId),
    check('ops_card_challenges_about_check', sql`${table.about} IN ('resultado', 'porque')`),
  ]
);
export type OpsCardChallenge = typeof opsCardChallenges.$inferSelect;

// Tarjetas trampa (§6.5): una tarjeta real con un error sembrado, solo para una persona. Nunca ejecuta nada: decideCard la
// resuelve antes de llegar a la fuente. Viaja con la fuente y el id del original (no se delata).
export const opsCardTraps = pgTable(
  'ops_card_traps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    sourceKey: varchar('source_key', { length: 40 }).notNull(),
    itemId: varchar('item_id', { length: 64 }).notNull(),
    taskType: varchar('task_type', { length: 40 }).notNull(),
    family: varchar('family', { length: 20 }).notNull(),
    field: varchar('field', { length: 20 }).notNull(),
    original: text('original').notNull(),
    seeded: text('seeded').notNull(),
    status: varchar('status', { length: 12 }).notNull().default('activa'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at'),
  },
  (table) => [
    index('ops_card_traps_user_idx').on(table.tenantId, table.userId, table.status),
    uniqueIndex('ops_card_traps_active_unique').on(table.tenantId, table.userId).where(sql`${table.status} = 'activa'`),
    check('ops_card_traps_status_check', sql`${table.status} IN ('activa', 'detectada', 'aprobada', 'caducada')`),
    check('ops_card_traps_field_check', sql`${table.field} IN ('expected', 'context')`),
  ]
);
export type OpsCardTrap = typeof opsCardTraps.$inferSelect;

// Pendiente de verificar (§6.8): lo que ejecutó la IA, a la espera de que el piloto lo califique. La crea el ejecutor
// (capacidad recordExecution del núcleo), nunca la bandeja. Varias por elemento; sin borrado automático.
export const opsCardVerifications = pgTable(
  'ops_card_verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    sourceKey: varchar('source_key', { length: 40 }).notNull(),
    itemId: varchar('item_id', { length: 64 }).notNull(),
    taskType: varchar('task_type', { length: 40 }).notNull(),
    family: varchar('family', { length: 20 }).notNull(),
    title: varchar('title', { length: 300 }).notNull(),
    clientName: varchar('client_name', { length: 255 }),
    href: varchar('href', { length: 500 }),
    checklist: jsonb('checklist').$type<{ text: string; href?: string | null }[]>().notNull().default([]),
    executedBy: integer('executed_by').references(() => users.id, { onDelete: 'set null' }),
    executedAt: timestamp('executed_at').notNull().defaultNow(),
    dueAt: timestamp('due_at').notNull(),
    remindedAt: timestamp('reminded_at'),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    fixMode: varchar('fix_mode', { length: 4 }),
    category: varchar('category', { length: 30 }),
    note: text('note'),
    minutes: integer('minutes'),
    openedLinks: integer('opened_links').notNull().default(0),
    verifiedBy: integer('verified_by').references(() => users.id, { onDelete: 'set null' }),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ops_card_verifications_status_idx').on(table.tenantId, table.status, table.dueAt),
    index('ops_card_verifications_type_idx').on(table.tenantId, table.taskType, table.createdAt),
    check('ops_card_verifications_status_check', sql`${table.status} IN ('pendiente', 'todo_bien', 'algo_mal', 'deshecha', 'no_puedo', 'caducada')`),
    check('ops_card_verifications_fix_check', sql`${table.fixMode} IS NULL OR ${table.fixMode} IN ('ia', 'yo')`),
  ]
);
export type OpsCardVerification = typeof opsCardVerifications.$inferSelect;

// Calibración del piloto (§6.6, §6.9 escalera B): segunda verificación, trampas y muestra de Enric. Solo añadir.
export const opsPilotCalibration = pgTable(
  'ops_pilot_calibration',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    family: varchar('family', { length: 20 }).notNull(),
    taskType: varchar('task_type', { length: 40 }).notNull(),
    kind: varchar('kind', { length: 10 }).notNull(),
    ok: boolean('ok').notNull(),
    sourceKey: varchar('source_key', { length: 40 }),
    itemId: varchar('item_id', { length: 64 }),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ops_pilot_calibration_user_idx').on(table.tenantId, table.userId, table.family, table.createdAt),
    check('ops_pilot_calibration_kind_check', sql`${table.kind} IN ('pregunta', 'trampa', 'muestra')`),
  ]
);
export type OpsPilotCalibration = typeof opsPilotCalibration.$inferSelect;

export type OpsNote = typeof opsNotes.$inferSelect;
export type OpsNoteAudio = typeof opsNoteAudios.$inferSelect;

// Encargos creados desde la herramienta hacia ClickUp. Se guardan SIEMPRE
// primero como 'pendiente_clickup'; solo pasan a 'creado' cuando ClickUp
// confirma la tarea (id + url). 'error_sync' guarda el motivo en error_message.
export const opsRequests = pgTable(
  'ops_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id),
    clickupListId: varchar('clickup_list_id', { length: 50 }).notNull(),
    clickupListName: varchar('clickup_list_name', { length: 255 }),
    title: varchar('title', { length: 500 }).notNull(),
    originalRequest: text('original_request').notNull(),
    preparedDescription: text('prepared_description').notNull(),
    assigneeClickupId: varchar('assignee_clickup_id', { length: 50 }),
    assigneeName: varchar('assignee_name', { length: 255 }),
    dueDate: date('due_date'),
    // 1 urgente, 2 alta, 3 normal, 4 baja (misma escala que ClickUp)
    priority: integer('priority'),
    status: varchar('status', { length: 20 }).notNull().default('pendiente_clickup'),
    clickupTaskId: varchar('clickup_task_id', { length: 50 }),
    clickupTaskUrl: text('clickup_task_url'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    syncedAt: timestamp('synced_at'),
    // Nota de la que salió el encargo (null en los encargos sueltos) y
    // cuándo se adjuntó su audio a la tarea de ClickUp.
    noteId: uuid('note_id').references(() => opsNotes.id, { onDelete: 'set null' }),
    audioAttachedAt: timestamp('audio_attached_at'),
    // "✅ Visto" pulsado en Telegram por el chat del responsable (o el mío en modo pruebas).
    seenAt: timestamp('seen_at'),
    seenBy: varchar('seen_by', { length: 255 }),
    // Opción elegida del campo personalizado "Cliente" de ClickUp (null = sin cliente).
    clientOptionId: varchar('client_option_id', { length: 50 }),
    clientName: varchar('client_name', { length: 255 }),
    // Proyecto del que nace el encargo (cimientos, 23 nov 2026): estratega o plan de mejora de un proyecto.
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    // Flujo de trabajo (paso 5): asignado → en_curso → (bloqueado) → en_revision → completado.
    workStatus: varchar('work_status', { length: 20 }).notNull().default('asignado'),
    workStatusAt: timestamp('work_status_at').notNull().defaultNow(),
    workTypeKey: varchar('work_type_key', { length: 40 }),
    // null = sin revisión; 'owner' = la persona que lleva las operaciones; futuro: revisores automáticos.
    reviewerKey: varchar('reviewer_key', { length: 30 }),
    doneNote: text('done_note'),
    // Paso 6C: 'clickup' = encargo espejo de una tarea creada o asignada directamente en ClickUp.
    origin: varchar('origin', { length: 20 }).notNull().default('herramienta'),
    // Responsables avisados a la vez (tareas con varios asignados); quien pulsa Empezar queda como responsable.
    candidateIds: jsonb('candidate_ids').$type<string[]>().notNull().default([]),
    remindedAt: timestamp('reminded_at'),
    unansweredListedAt: timestamp('unanswered_listed_at'),
    // Clave de idempotencia del encargo pedido desde otro módulo (0093, 29 nov 2026; NewTaskInput.dedupeKey): con la misma
    // clave no se crea otro encargo. null = sin clave (lo normal).
    sourceKey: varchar('source_key', { length: 200 }),
  },
  (table) => [
    index('ops_requests_note_idx').on(table.noteId),
    uniqueIndex('ops_requests_source_key_unique').on(table.tenantId, table.sourceKey).where(sql`${table.sourceKey} IS NOT NULL`),
    check('ops_requests_origin_check', sql`${table.origin} IN ('herramienta', 'clickup')`),
    check(
      'ops_requests_work_status_check',
      sql`${table.workStatus} IN ('asignado', 'en_curso', 'bloqueado', 'en_revision', 'devuelto', 'completado')`
    ),
    check(
      'ops_requests_status_check',
      sql`${table.status} IN ('pendiente_clickup', 'creado', 'error_sync')`
    ),
    check(
      'ops_requests_priority_check',
      sql`${table.priority} IS NULL OR ${table.priority} BETWEEN 1 AND 4`
    ),
    index('ops_requests_tenant_created_idx').on(table.tenantId, table.createdAt),
    // Protección extra contra duplicados: una tarea de ClickUp no puede
    // estar enlazada a dos encargos.
    uniqueIndex('ops_requests_clickup_task_id_unique')
      .on(table.clickupTaskId)
      .where(sql`${table.clickupTaskId} IS NOT NULL`),
  ]
);

// Vigilancia de ClickUp (paso 6C): estado de la consulta periódica y última situación conocida de cada tarea.
export const opsClickupWatch = pgTable('ops_clickup_watch', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(false),
  activatedAt: timestamp('activated_at'),
  cursorMs: bigint('cursor_ms', { mode: 'number' }),
  lastRunAt: timestamp('last_run_at'),
  lastError: text('last_error'),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const opsClickupTaskSnapshots = pgTable(
  'ops_clickup_task_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupTaskId: varchar('clickup_task_id', { length: 50 }).notNull(),
    assigneeIds: jsonb('assignee_ids').$type<string[]>().notNull().default([]),
    status: varchar('status', { length: 100 }),
    statusType: varchar('status_type', { length: 30 }),
    dateUpdatedMs: bigint('date_updated_ms', { mode: 'number' }),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique('ops_clickup_task_snapshots_unique').on(table.tenantId, table.clickupTaskId)]
);

export type OpsRequest = typeof opsRequests.$inferSelect;

// ---------------------------------------------------------------------------
// Avisos por Telegram
// ---------------------------------------------------------------------------

// Bot de Telegram de la cuenta (token cifrado, mismo formato que el de ClickUp).
export const opsTelegramConfig = pgTable('ops_telegram_config', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  botTokenEncrypted: text('bot_token_encrypted').notNull(),
  botTokenIv: text('bot_token_iv').notNull(),
  botUsername: varchar('bot_username', { length: 100 }),
  botName: varchar('bot_name', { length: 255 }),
  // Mientras esté activo, los avisos solo se envían al dueño (indicando a quién iban).
  testMode: boolean('test_mode').notNull().default(true),
  // 'polling' (consulta periódica, en local) o 'webhook' (en un servidor con URL pública).
  receiveMode: varchar('receive_mode', { length: 10 }).notNull().default('polling'),
  webhookUrl: text('webhook_url'),
  // M1 (auditoría 11 dic): huella SHA-256 del secreto aleatorio del webhook, nuevo en cada activación. Nula = webhook
  // activado antes del arreglo: se sigue aceptando el secreto derivado de AUTH_SECRET hasta que se reactive.
  webhookSecretHash: varchar('webhook_secret_hash', { length: 64 }),
  lastUpdateId: bigint('last_update_id', { mode: 'number' }).notNull().default(0),
  lastPollAt: timestamp('last_poll_at'),
  // Último error de la escucha (p. ej. "CONFLICTO: otro proceso escucha este bot").
  lastError: text('last_error'),
  lastErrorAt: timestamp('last_error_at'),
  // Horas (HH:MM separadas por coma) de los resúmenes para el dueño, en su zona horaria.
  digestTimes: varchar('digest_times', { length: 40 }).notNull().default('13:00,18:00'),
  digestTimezone: varchar('digest_timezone', { length: 60 }).notNull().default('Europe/Madrid'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// Bots de departamento (20 nov 2026, organigrama): además del bot de Operaciones (ops_telegram_config), cada jefe de
// departamento puede tener su propio bot (p. ej. «Kijutech Sistema»). Solo hablan con el dueño (en un chat privado
// el id del chat es el del usuario, el mismo que con el bot principal) y solo por webhook. Los avisos llevan
// payload.bot = key; si el bot no está listo, salen por el bot principal (nunca se pierden).
export const opsTelegramBots = pgTable(
  'ops_telegram_bots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 40 }).notNull(),
    botTokenEncrypted: text('bot_token_encrypted').notNull(),
    botTokenIv: text('bot_token_iv').notNull(),
    botUsername: varchar('bot_username', { length: 100 }),
    botName: varchar('bot_name', { length: 255 }),
    // El dueño pulsó «Iniciar» (o el bot ya le pudo escribir): desde entonces los avisos salen por aquí.
    readyAt: timestamp('ready_at'),
    webhookSetAt: timestamp('webhook_set_at'),
    // Tanda 2 (0111, 10 dic 2026): huella SHA-256 del secreto aleatorio de la última activación del webhook (como M1 en el
    // bot principal). Nula = bot activado antes: se sigue aceptando el secreto antiguo derivado de AUTH_SECRET.
    webhookSecretHash: varchar('webhook_secret_hash', { length: 64 }),
    lastError: text('last_error'),
    lastErrorAt: timestamp('last_error_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique('ops_telegram_bots_tenant_key_unique').on(table.tenantId, table.key)]
);
export type OpsTelegramBot = typeof opsTelegramBots.$inferSelect;

// Una fila por miembro de ClickUp: su vinculación con Telegram y su horario.
export const opsTelegramMembers = pgTable(
  'ops_telegram_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupUserId: varchar('clickup_user_id', { length: 50 }).notNull(),
    username: varchar('username', { length: 255 }).notNull(),
    // Código del enlace t.me/<bot>?start=<código>. De un solo uso: al vincularse
    // se borra (null). Se genera uno nuevo con el botón de Ajustes.
    linkCode: varchar('link_code', { length: 40 }).unique(),
    telegramChatId: bigint('telegram_chat_id', { mode: 'number' }),
    telegramUsername: varchar('telegram_username', { length: 100 }),
    linkedAt: timestamp('linked_at'),
    timezone: varchar('timezone', { length: 60 }).notNull().default('America/Santo_Domingo'),
    workStart: varchar('work_start', { length: 5 }).notNull().default('09:00'),
    dailyEnabled: boolean('daily_enabled').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique('ops_telegram_members_tenant_user_unique').on(table.tenantId, table.clickupUserId)]
);

// Cada aviso con su estado. dedupe_key único = nunca se envía dos veces el mismo
// (encargo: "new_request:<id>"; resumen: "daily:<persona>:<fecha local>").
export const opsNotifications = pgTable(
  'ops_notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 20 }).notNull(),
    dedupeKey: varchar('dedupe_key', { length: 200 }).notNull(),
    forClickupUserId: varchar('for_clickup_user_id', { length: 50 }),
    forName: varchar('for_name', { length: 255 }),
    // Destino real; se resuelve al enviar (en modo pruebas, el chat del dueño).
    chatId: bigint('chat_id', { mode: 'number' }),
    requestId: uuid('request_id').references(() => opsRequests.id, { onDelete: 'set null' }),
    payload: jsonb('payload').notNull(),
    status: varchar('status', { length: 10 }).notNull().default('pendiente'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    nextAttemptAt: timestamp('next_attempt_at').notNull().defaultNow(),
    sentAt: timestamp('sent_at'),
    telegramMessageId: bigint('telegram_message_id', { mode: 'number' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('ops_notifications_tenant_dedupe_unique').on(table.tenantId, table.dedupeKey),
    index('ops_notifications_status_next_idx').on(table.status, table.nextAttemptAt),
    check('ops_notifications_status_check', sql`${table.status} IN ('pendiente', 'enviado', 'fallido')`),
    check(
      'ops_notifications_kind_check',
      sql`${table.kind} IN ('new_request', 'daily_summary', 'test', 'review_request', 'block_alert', 'reply', 'returned', 'digest', 'reminder', 'cleanup', 'cleanup_summary', 'startup', 'email_proposal', 'health', 'jornada')`
    ),
  ]
);

// ---------------------------------------------------------------------------
// Operaciones · paso 5: flujo de trabajo desde Telegram
// ---------------------------------------------------------------------------

// Tipos de trabajo (editables).
export const opsWorkTypes = pgTable(
  'ops_work_types',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 40 }).notNull(),
    label: varchar('label', { length: 100 }).notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
    // Margen de minutos de una tarea de este tipo (paso 5B); null = sin margen.
    minMinutes: integer('min_minutes'),
    maxMinutes: integer('max_minutes'),
  },
  (table) => [
    unique('ops_work_types_tenant_key_unique').on(table.tenantId, table.key),
    check(
      'ops_work_types_band_check',
      sql`(${table.minMinutes} IS NULL OR ${table.minMinutes} >= 0) AND (${table.maxMinutes} IS NULL OR ${table.maxMinutes} > 0) AND (${table.minMinutes} IS NULL OR ${table.maxMinutes} IS NULL OR ${table.minMinutes} <= ${table.maxMinutes})`
    ),
  ]
);

// Correspondencia de estados de ClickUp por lista (editable en Ajustes).
export const opsStatusMap = pgTable(
  'ops_status_map',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupListId: varchar('clickup_list_id', { length: 50 }).notNull(),
    inProgressStatus: varchar('in_progress_status', { length: 100 }),
    inReviewStatus: varchar('in_review_status', { length: 100 }),
    doneStatus: varchar('done_status', { length: 100 }),
    // true = la cambió una persona (no se vuelve a proponer automáticamente).
    edited: boolean('edited').notNull().default(false),
  },
  (table) => [unique('ops_status_map_tenant_list_unique').on(table.tenantId, table.clickupListId)]
);

// Bloqueos que comunica una persona desde Telegram.
export const opsBlockers = pgTable(
  'ops_blockers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id').references(() => opsRequests.id, { onDelete: 'set null' }),
    askedByClickupId: varchar('asked_by_clickup_id', { length: 50 }),
    askedByName: varchar('asked_by_name', { length: 255 }),
    question: text('question').notNull(),
    attachmentFileId: text('attachment_file_id'),
    status: varchar('status', { length: 20 }).notNull().default('abierto'),
    aiAnswer: text('ai_answer'),
    aiSource: text('ai_source'),
    aiSummary: text('ai_summary'),
    aiOptions: jsonb('ai_options'),
    aiRecommendation: text('ai_recommendation'),
    ownerAnswer: text('owner_answer'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    answeredAt: timestamp('answered_at'),
  },
  (table) => [
    index('ops_blockers_status_idx').on(table.tenantId, table.status, table.createdAt),
    check(
      'ops_blockers_status_check',
      sql`${table.status} IN ('abierto', 'respondido_agente', 'escalado', 'respondido_owner')`
    ),
  ]
);

// Eventos: cada pulsación de botón y acción del bot. Solo se guardan (medición futura).
export const opsRequestEvents = pgTable(
  'ops_request_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id').references(() => opsRequests.id, { onDelete: 'set null' }),
    personClickupUserId: varchar('person_clickup_user_id', { length: 50 }),
    personName: varchar('person_name', { length: 255 }),
    eventType: varchar('event_type', { length: 40 }).notNull(),
    payload: jsonb('payload'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ops_request_events_req_idx').on(table.requestId, table.createdAt),
    index('ops_request_events_tenant_idx').on(table.tenantId, table.createdAt),
  ]
);

// Bandeja de salida hacia ClickUp (cambios de estado y comentarios, con reintentos).
export const opsClickupOutbox = pgTable(
  'ops_clickup_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id').references(() => opsRequests.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 20 }).notNull(),
    payload: jsonb('payload').notNull(),
    dedupeKey: varchar('dedupe_key', { length: 200 }).notNull(),
    status: varchar('status', { length: 10 }).notNull().default('pendiente'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    nextAttemptAt: timestamp('next_attempt_at').notNull().defaultNow(),
    doneAt: timestamp('done_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('ops_clickup_outbox_tenant_dedupe_unique').on(table.tenantId, table.dedupeKey),
    index('ops_outbox_status_idx').on(table.status, table.nextAttemptAt),
    check('ops_outbox_status_check', sql`${table.status} IN ('pendiente', 'hecho', 'fallido')`),
    check('ops_outbox_action_check', sql`${table.action} IN ('set_status', 'comment', 'set_due', 'set_assignee')`),
  ]
);

// Conversación pendiente del bot (esperando enlace, motivo, pregunta o respuesta).
export const opsTelegramPending = pgTable('ops_telegram_pending', {
  chatId: bigint('chat_id', { mode: 'number' }).primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  kind: varchar('kind', { length: 20 }).notNull(),
  requestId: uuid('request_id').references(() => opsRequests.id, { onDelete: 'cascade' }),
  blockerId: uuid('blocker_id').references(() => opsBlockers.id, { onDelete: 'cascade' }),
  cleanupItemId: uuid('cleanup_item_id').references(() => opsCleanupItems.id, { onDelete: 'cascade' }),
  // Motor de acciones: Enric está escribiendo la corrección de una propuesta (p. ej. una respuesta de correo).
  agentActionId: uuid('agent_action_id').references((): AnyPgColumn => opsAgentActions.id, { onDelete: 'cascade' }),
  // Agencia (0103): el aprobador delegado está escribiendo el motivo de un rechazo (botón «📝 Con motivo»).
  approvalAssignmentId: uuid('approval_assignment_id').references((): AnyPgColumn => opsApprovalAssignments.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// Ficha de cada persona del equipo (sección «Equipo»). Fuente única de zona horaria y horario.
// user_id queda preparado para que más adelante cada miembro vea su propio perfil.
export const opsTeamProfiles = pgTable(
  'ops_team_profiles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupUserId: varchar('clickup_user_id', { length: 50 }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 255 }).notNull(),
    jobTitle: varchar('job_title', { length: 150 }),
    description: text('description'),
    notes: text('notes'),
    // Días laborables: 1 = lunes … 7 = domingo.
    workDays: varchar('work_days', { length: 20 }).notNull().default('1,2,3,4,5'),
    workStart: varchar('work_start', { length: 5 }).notNull().default('09:00'),
    hoursPerDay: decimal('hours_per_day', { precision: 4, scale: 2 }).notNull().default('8'),
    timezone: varchar('timezone', { length: 60 }).notNull().default('America/Santo_Domingo'),
    // Comida y silencio (HH:MM, en su zona): en ese hueco no se le envía nada. null = sin hueco.
    lunchStart: varchar('lunch_start', { length: 5 }),
    lunchEnd: varchar('lunch_end', { length: 5 }),
    quietStart: varchar('quiet_start', { length: 5 }),
    quietEnd: varchar('quiet_end', { length: 5 }),
    urgentBypassQuiet: boolean('urgent_bypass_quiet').notNull().default(false),
    // Organigrama (0058, 21 nov 2026): departamento en el que trabaja (agt_departments.key). null = sin departamento.
    departmentKey: varchar('department_key', { length: 40 }),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique('ops_team_profiles_tenant_clickup_unique').on(table.tenantId, table.clickupUserId)]
);

// Foto o avatar de cada persona (0058, 21 nov 2026). Tabla aparte para no cargar la imagen en cada consulta de las fichas.
// La imagen llega reducida desde el navegador (256 px); si no hay, se muestran iniciales con un color.
export const opsTeamAvatars = pgTable(
  'ops_team_avatars',
  {
    profileId: uuid('profile_id')
      .primaryKey()
      .references(() => opsTeamProfiles.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    mime: varchar('mime', { length: 30 }).notNull(),
    data: bytea('data').notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [check('ops_team_avatars_mime_check', sql`${table.mime} IN ('image/webp', 'image/png', 'image/jpeg')`)]
);

export const opsTeamProfileWorkTypes = pgTable(
  'ops_team_profile_work_types',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => opsTeamProfiles.id, { onDelete: 'cascade' }),
    workTypeKey: varchar('work_type_key', { length: 40 }).notNull(),
    role: varchar('role', { length: 10 }).notNull(),
  },
  (table) => [
    unique('ops_team_profile_work_types_unique').on(table.profileId, table.workTypeKey),
    check('ops_team_profile_work_types_role_check', sql`${table.role} IN ('primary', 'support')`),
  ]
);

// Sección «Clientes»: ficha por cliente. Los niveles y los servicios son tablas editables, así que
// level / service_key se validan en el código contra ellas (sin CHECK de valores fijos).
export const opsClientLevels = pgTable(
  'ops_client_levels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 30 }).notNull(),
    label: varchar('label', { length: 60 }).notNull(),
    defaultDays: integer('default_days').notNull(),
    // Alertas de cliente (6D): días sin actividad y horizonte de trabajo planificado (0 = desactivado).
    inactivityDays: integer('inactivity_days').notNull().default(14),
    planningDays: integer('planning_days').notNull().default(14),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    unique('ops_client_levels_tenant_key_unique').on(table.tenantId, table.key),
    check('ops_client_levels_days_check', sql`${table.defaultDays} BETWEEN 0 AND 60`),
    check('ops_client_levels_inactivity_check', sql`${table.inactivityDays} BETWEEN 1 AND 90`),
    check('ops_client_levels_planning_check', sql`${table.planningDays} BETWEEN 0 AND 60`),
  ]
);

export const opsServices = pgTable(
  'ops_services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 40 }).notNull(),
    label: varchar('label', { length: 100 }).notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
  },
  (table) => [unique('ops_services_tenant_key_unique').on(table.tenantId, table.key)]
);


// Ajustes de Operaciones de cada cliente (desde el 14 nov 2026 la ficha está en el núcleo, tabla clients; mismo id).
// Un cliente del núcleo puede no tener fila aquí todavía: Operaciones usa los valores por defecto.
export const opsClients = pgTable(
  'ops_clients',
  {
    id: uuid('id')
      .primaryKey()
      .references(() => clients.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupOptionId: varchar('clickup_option_id', { length: 50 }),
    clickupOptionLabel: varchar('clickup_option_label', { length: 255 }),
    usualSpaceId: varchar('usual_space_id', { length: 50 }),
    usualListIds: jsonb('usual_list_ids').$type<string[]>().notNull().default([]),
    level: varchar('level', { length: 30 }).notNull().default('standard'),
    // null = el plazo por defecto del nivel.
    deliveryDays: integer('delivery_days'),
    // Alertas (6D): null = el del nivel; planning_days 0 = desactivado para este cliente.
    inactivityDays: integer('inactivity_days'),
    planningDays: integer('planning_days'),
    alertsEnabled: boolean('alerts_enabled').notNull().default(true),
    monthlyHours: decimal('monthly_hours', { precision: 6, scale: 1 }),
    // Días de la semana en que se le trabaja (1 = lunes … 7 = domingo); null = lunes a viernes.
    workDays: varchar('work_days', { length: 20 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('ops_clients_tenant_option_unique').on(table.tenantId, table.clickupOptionId),
    check('ops_clients_inactivity_check', sql`${table.inactivityDays} IS NULL OR ${table.inactivityDays} BETWEEN 1 AND 90`),
    check('ops_clients_planning_check', sql`${table.planningDays} IS NULL OR ${table.planningDays} BETWEEN 0 AND 60`),
    check('ops_clients_days_check', sql`${table.deliveryDays} IS NULL OR ${table.deliveryDays} BETWEEN 0 AND 60`),
  ]
);

export const opsClientServices = pgTable(
  'ops_client_services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    serviceKey: varchar('service_key', { length: 40 }).notNull(),
    responsibleClickupId: varchar('responsible_clickup_id', { length: 50 }),
  },
  (table) => [unique('ops_client_services_unique').on(table.clientId, table.serviceKey)]
);

// Resultado de la pasada nocturna de actividad por cliente (una fila por cliente, se sobrescribe cada día).
export const opsClientActivity = pgTable(
  'ops_client_activity',
  {
    clientId: uuid('client_id')
      .primaryKey()
      .references(() => clients.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    lastActivityMs: bigint('last_activity_ms', { mode: 'number' }),
    windowDays: integer('window_days').notNull(),
    completedMonth: integer('completed_month').notNull().default(0),
    upcomingTasks: integer('upcoming_tasks').notNull().default(0),
    horizonDays: integer('horizon_days').notNull().default(0),
    hoursMonth: decimal('hours_month', { precision: 7, scale: 1 }).notNull().default('0'),
    inactiveNotifiedAt: timestamp('inactive_notified_at'),
    unplannedNotifiedAt: timestamp('unplanned_notified_at'),
    computedAt: timestamp('computed_at').notNull().defaultNow(),
  },
  (table) => [index('ops_client_activity_tenant_idx').on(table.tenantId)]
);

// Memoria de cada cliente (NÚCLEO desde el 14 nov 2026; antes ops_client_memory): hechos con fecha y origen. La IA propone («propuesto») y una persona acepta;
// solo lo aceptado se usa como contexto. Nunca contraseñas.
export const clientMemory = pgTable(
  'client_memory',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    // preferencia | promesa | decision | contexto | restriccion
    kind: varchar('kind', { length: 20 }).notNull(),
    text: text('text').notNull(),
    // propuesto | aceptado | descartado
    status: varchar('status', { length: 12 }).notNull().default('aceptado'),
    // De dónde sale: manual | email | nota | encargo | agente (y el id de ese origen, si lo hay).
    sourceType: varchar('source_type', { length: 12 }).notNull().default('manual'),
    sourceId: varchar('source_id', { length: 100 }),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('client_memory_client_idx').on(table.clientId, table.status),
    check('client_memory_kind_check', sql`${table.kind} IN ('preferencia', 'promesa', 'decision', 'contexto', 'restriccion')`),
    check('client_memory_status_check', sql`${table.status} IN ('propuesto', 'aceptado', 'descartado')`),
    check('client_memory_source_check', sql`${table.sourceType} IN ('manual', 'email', 'nota', 'encargo', 'agente')`),
  ]
);

// Correos de clientes recibidos (paso B). Entran por el aviso firmado de Cloudflare o pegados a mano. Un correo
// es un dato NO fiable: la IA solo propondrá y una persona aprueba. Único por (cuenta, Message-ID).
export const opsInboundEmails = pgTable(
  'ops_inbound_emails',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    messageId: varchar('message_id', { length: 500 }).notNull(),
    // cloudflare | pegado
    source: varchar('source', { length: 12 }).notNull().default('cloudflare'),
    fromAddress: varchar('from_address', { length: 320 }).notNull(),
    fromName: varchar('from_name', { length: 255 }),
    toAddress: varchar('to_address', { length: 320 }),
    subject: varchar('subject', { length: 500 }).notNull().default(''),
    // Texto plano ya limpio (sin HTML ni caracteres invisibles), máx. 20 000 caracteres.
    bodyText: text('body_text').notNull().default(''),
    // Solo los nombres de los adjuntos: no se descargan.
    attachments: jsonb('attachments').notNull().default([]),
    inReplyTo: varchar('in_reply_to', { length: 500 }),
    sentAt: timestamp('sent_at'),
    // Resultado de la autenticación del remitente según Cloudflare: pass | fail | none (pegado o desconocido).
    authStatus: varchar('auth_status', { length: 8 }).notNull().default('none'),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    // Cómo se reconoció al cliente: email | domain | manual | ninguno | ambiguo.
    matchedBy: varchar('matched_by', { length: 10 }).notNull().default('ninguno'),
    // nuevo | ignorado | sin_cliente | informativo | interpretando | propuesto | aprobado | descartado | error
    status: varchar('status', { length: 14 }).notNull().default('nuevo'),
    statusNote: varchar('status_note', { length: 255 }),
    // Propuesta de encargos (paso B2).
    proposal: jsonb('proposal'),
    providerEmailId: varchar('provider_email_id', { length: 100 }),
    referencesHeader: text('references_header'),
    decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('ops_inbound_emails_message_unique').on(table.tenantId, table.messageId),
    index('ops_inbound_emails_status_idx').on(table.tenantId, table.status, table.createdAt),
    index('ops_inbound_emails_client_idx').on(table.clientId),
    check('ops_inbound_emails_source_check', sql`${table.source} IN ('cloudflare', 'pegado', 'resend')`),
    check('ops_inbound_emails_auth_check', sql`${table.authStatus} IN ('pass', 'fail', 'none')`),
    check('ops_inbound_emails_match_check', sql`${table.matchedBy} IN ('email', 'domain', 'manual', 'ninguno', 'ambiguo')`),
    check(
      'ops_inbound_emails_status_check',
      sql`${table.status} IN ('nuevo', 'ignorado', 'sin_cliente', 'informativo', 'interpretando', 'propuesto', 'aprobado', 'descartado', 'error')`
    ),
  ]
);

export type OpsInboundEmail = typeof opsInboundEmails.$inferSelect;

// Motor de acciones del agente (paso 2, 11 nov 2026): toda propuesta del agente queda aquí con
// la decisión humana (aprobada a la primera, corregida, rechazada) o «auto» si actuó solo. Es la
// base del panel «Agente» y de subir la autonomía por tipo con datos. Diseño en
// docs/DISENO-MOTOR-ACCIONES.md.
export const opsAgentActions = pgTable(
  'ops_agent_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 30 }).notNull(),
    status: varchar('status', { length: 12 }).notNull().default('propuesto'),
    autonomy: varchar('autonomy', { length: 10 }).notNull(),
    summary: varchar('summary', { length: 500 }).notNull().default(''),
    proposal: jsonb('proposal').notNull(),
    final: jsonb('final'),
    requestId: uuid('request_id').references(() => opsRequests.id, { onDelete: 'set null' }),
    blockerId: uuid('blocker_id').references(() => opsBlockers.id, { onDelete: 'set null' }),
    noteId: uuid('note_id').references(() => opsNotes.id, { onDelete: 'set null' }),
    inboundEmailId: uuid('inbound_email_id').references(() => opsInboundEmails.id, { onDelete: 'set null' }),
    decidedByName: varchar('decided_by_name', { length: 255 }),
    decidedVia: varchar('decided_via', { length: 10 }),
    decidedAt: timestamp('decided_at'),
    executedAt: timestamp('executed_at'),
    error: varchar('error', { length: 500 }),
    dedupeKey: varchar('dedupe_key', { length: 200 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    // Agencia autónoma, fase 1 (0103, 11 dic 2026): herramienta, agente y clase de cada acción; quién decidió (M2: solo lo
    // del dueño cuenta para la escalera de confianza); motivo; verificación tras actuar y reversión.
    tool: varchar('tool', { length: 64 }),
    agentKey: varchar('agent_key', { length: 40 }),
    actionClass: varchar('action_class', { length: 10 }),
    decisionNote: text('decision_note'),
    decidedHow: varchar('decided_how', { length: 10 }),
    verifyStatus: varchar('verify_status', { length: 14 }),
    verifyDetail: varchar('verify_detail', { length: 500 }),
    verifiedAt: timestamp('verified_at'),
    revertedAt: timestamp('reverted_at'),
    revertedByName: varchar('reverted_by_name', { length: 255 }),
  },
  (table) => [
    unique('ops_agent_actions_dedupe_unique').on(table.tenantId, table.dedupeKey),
    index('ops_agent_actions_kind_idx').on(table.tenantId, table.kind, table.createdAt),
    index('ops_agent_actions_tool_idx').on(table.tenantId, table.tool, table.agentKey, table.createdAt),
    check('ops_agent_actions_how_check', sql`${table.decidedHow} IS NULL OR ${table.decidedHow} IN ('dueno', 'delegado', 'plazo', 'ia')`),
    check('ops_agent_actions_verify_check', sql`${table.verifyStatus} IS NULL OR ${table.verifyStatus} IN ('pendiente', 'ok', 'fallo', 'sin_comprobar')`),
    check('ops_agent_actions_class_check', sql`${table.actionClass} IS NULL OR ${table.actionClass} IN ('leer', 'preparar', 'interno', 'enviar', 'gastar', 'publicar', 'borrar', 'nunca')`),
    check('ops_agent_actions_kind_check', sql`${table.kind} IN ('blocker_answer', 'note_conversion', 'email_reply', 'agent_tool')`),
    check(
      'ops_agent_actions_status_check',
      sql`${table.status} IN ('propuesto', 'aprobado', 'corregido', 'rechazado', 'auto', 'sombra')`
    ),
    check('ops_agent_actions_autonomy_check', sql`${table.autonomy} IN ('sombra', 'aprobacion', 'autonomo')`),
    check('ops_agent_actions_via_check', sql`${table.decidedVia} IS NULL OR ${table.decidedVia} IN ('telegram', 'panel', 'agente')`),
  ]
);

export type OpsAgentAction = typeof opsAgentActions.$inferSelect;
export type ClientMemory = typeof clientMemory.$inferSelect;
export type OpsClientActivity = typeof opsClientActivity.$inferSelect;
export type OpsClient = typeof opsClients.$inferSelect;
export type OpsCleanupRun = typeof opsCleanupRuns.$inferSelect;
export type OpsCleanupItem = typeof opsCleanupItems.$inferSelect;
export type OpsSuggestion = typeof opsSuggestions.$inferSelect;
export type OpsTeamProfile = typeof opsTeamProfiles.$inferSelect;
export type OpsBlocker = typeof opsBlockers.$inferSelect;
export type OpsWorkType = typeof opsWorkTypes.$inferSelect;
export type OpsStatusMap = typeof opsStatusMap.$inferSelect;

export type OpsTelegramConfig = typeof opsTelegramConfig.$inferSelect;
export type OpsTelegramMember = typeof opsTelegramMembers.$inferSelect;
export type OpsNotification = typeof opsNotifications.$inferSelect;

export type TeamDataWithMembers = Team & {
  teamMembers: (TeamMember & {
    user: Pick<User, 'id' | 'name' | 'email'>;
  })[];
};

export enum ActivityType {
  SIGN_UP = 'SIGN_UP',
  SIGN_IN = 'SIGN_IN',
  SIGN_OUT = 'SIGN_OUT',
  UPDATE_PASSWORD = 'UPDATE_PASSWORD',
  DELETE_ACCOUNT = 'DELETE_ACCOUNT',
  UPDATE_ACCOUNT = 'UPDATE_ACCOUNT',
  CREATE_TEAM = 'CREATE_TEAM',
  REMOVE_TEAM_MEMBER = 'REMOVE_TEAM_MEMBER',
  INVITE_TEAM_MEMBER = 'INVITE_TEAM_MEMBER',
  ACCEPT_INVITATION = 'ACCEPT_INVITATION',
}

// ---------------------------------------------------------------------------
// Operaciones · paso 6E: panel de Automatizaciones
// ---------------------------------------------------------------------------

// Solo guarda lo que el usuario ha cambiado; el resto son los valores por defecto del código.
export const opsAutomations = pgTable(
  'ops_automations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 60 }).notNull(),
    enabled: boolean('enabled'),
    config: jsonb('config').notNull().default({}),
    template: text('template'),
    updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique('ops_automations_tenant_key_unique').on(table.tenantId, table.key)]
);

export const opsAutomationChanges = pgTable(
  'ops_automation_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    automationKey: varchar('automation_key', { length: 60 }).notNull(),
    field: varchar('field', { length: 60 }).notNull(),
    oldValue: text('old_value'),
    newValue: text('new_value'),
    changedBy: integer('changed_by').references(() => users.id, { onDelete: 'set null' }),
    changedAt: timestamp('changed_at').notNull().defaultNow(),
  },
  (table) => [index('ops_automation_changes_tenant_at_idx').on(table.tenantId, table.changedAt)]
);

// ---------------------------------------------------------------------------
// Operaciones · paso 7: preparación del piloto
// ---------------------------------------------------------------------------

// Limpieza asistida de tareas vencidas: una tanda por persona, con una fila por tarea.
export const opsCleanupRuns = pgTable(
  'ops_cleanup_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupUserId: varchar('clickup_user_id', { length: 50 }).notNull(),
    personName: varchar('person_name', { length: 255 }).notNull(),
    startedBy: varchar('started_by', { length: 255 }),
    status: varchar('status', { length: 12 }).notNull().default('en_curso'),
    total: integer('total').notNull().default(0),
    closed: integer('closed').notNull().default(0),
    rescheduled: integer('rescheduled').notNull().default(0),
    discarded: integer('discarded').notNull().default(0),
    skipped: integer('skipped').notNull().default(0),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    finishedAt: timestamp('finished_at'),
  },
  (table) => [
    uniqueIndex('ops_cleanup_runs_active_unique')
      .on(table.tenantId, table.clickupUserId)
      .where(sql`${table.status} = 'en_curso'`),
    check('ops_cleanup_runs_status_check', sql`${table.status} IN ('en_curso', 'completada', 'parada')`),
  ]
);

export const opsCleanupItems = pgTable(
  'ops_cleanup_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => opsCleanupRuns.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    clickupTaskId: varchar('clickup_task_id', { length: 50 }).notNull(),
    taskName: varchar('task_name', { length: 500 }).notNull(),
    taskUrl: text('task_url'),
    listId: varchar('list_id', { length: 50 }),
    listName: varchar('list_name', { length: 255 }),
    dueMs: bigint('due_ms', { mode: 'number' }),
    status: varchar('status', { length: 14 }).notNull().default('pendiente'),
    newDue: date('new_due'),
    answeredAt: timestamp('answered_at'),
  },
  (table) => [
    index('ops_cleanup_items_run_idx').on(table.runId, table.position),
    check(
      'ops_cleanup_items_status_check',
      sql`${table.status} IN ('pendiente', 'enviada', 'cerrada', 'reprogramada', 'descartada', 'omitida')`
    ),
  ]
);

// Sugerencias del equipo (/sugerencia en el bot).
export const opsSuggestions = pgTable(
  'ops_suggestions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    personClickupUserId: varchar('person_clickup_user_id', { length: 50 }),
    personName: varchar('person_name', { length: 255 }).notNull(),
    text: text('text').notNull(),
    photoFileId: text('photo_file_id'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    digestShownAt: timestamp('digest_shown_at'),
  },
  (table) => [index('ops_suggestions_tenant_idx').on(table.tenantId, table.createdAt)]
);

// Intentos de inicio de sesión: sirve para bloquear temporalmente tras demasiados fallos
// (lib/auth/rate-limit.ts). Guarda el correo y la IP, nunca la contraseña.
export const authLoginAttempts = pgTable(
  'auth_login_attempts',
  {
    id: serial('id').primaryKey(),
    email: varchar('email', { length: 255 }).notNull(),
    ip: varchar('ip', { length: 64 }),
    succeeded: boolean('succeeded').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('auth_login_attempts_email_created_idx').on(table.email, table.createdAt)]
);

// Salud del sistema (paso 4, 12 nov 2026): incidencias de las comprobaciones periódicas (colas atascadas,
// errores de ClickUp/Telegram/IA…) y paradas detectadas al arrancar. Como mucho una abierta por
// comprobación (índice único parcial). Se avisa a Enric al abrirse y al resolverse.
export const opsHealthIncidents = pgTable(
  'ops_health_incidents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    checkKey: varchar('check_key', { length: 40 }).notNull(),
    severity: varchar('severity', { length: 10 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    detail: text('detail').notNull().default(''),
    openedAt: timestamp('opened_at').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at'),
    notifiedAt: timestamp('notified_at'),
    resolvedNotifiedAt: timestamp('resolved_notified_at'),
  },
  (table) => [
    index('ops_health_incidents_tenant_idx').on(table.tenantId, table.openedAt),
    uniqueIndex('ops_health_incidents_open_unique')
      .on(table.tenantId, table.checkKey)
      .where(sql`${table.resolvedAt} IS NULL`),
    check('ops_health_incidents_severity_check', sql`${table.severity} IN ('aviso', 'critico')`),
  ]
);

export type OpsHealthIncident = typeof opsHealthIncidents.$inferSelect;

// Agencia autónoma, fase 1 (0103, 11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §3.1): quién aprueba cada fuente (reglas)
// y a quién le toca ahora cada elemento pendiente (asignaciones). Las colas de cada módulo siguen siendo la verdad: aquí
// solo se guarda «quién, etapa, plazo y qué pasa al vencer». Sin reglas, todo sigue yendo al dueño como antes.
export const opsApprovalPolicies = pgTable(
  'ops_approval_policies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceKey: varchar('source_key', { length: 40 }).notNull(),
    // '*', 'cliente:<uuid>' o 'herramienta:<nombre>' (gana la más concreta).
    scopeKey: varchar('scope_key', { length: 120 }).notNull().default('*'),
    // [{ type: 'persona', key: <miembro de ClickUp>, name, hours }]; el dueño es siempre la última etapa implícita.
    stages: jsonb('stages').notNull().default([]),
    defaultAction: varchar('default_action', { length: 10 }).notNull().default('escalar'),
    enabled: boolean('enabled').notNull().default(true),
    updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('ops_approval_policies_scope_unique').on(table.tenantId, table.sourceKey, table.scopeKey),
    check('ops_approval_policies_default_check', sql`${table.defaultAction} IN ('escalar', 'descartar', 'hacer', 'esperar')`),
  ]
);

export const opsApprovalAssignments = pgTable(
  'ops_approval_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceKey: varchar('source_key', { length: 40 }).notNull(),
    itemId: varchar('item_id', { length: 64 }).notNull(),
    policyId: uuid('policy_id').references(() => opsApprovalPolicies.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 300 }).notNull().default(''),
    actionClass: varchar('action_class', { length: 10 }).notNull(),
    stage: integer('stage').notNull().default(0),
    assigneeType: varchar('assignee_type', { length: 8 }).notNull(),
    assigneeKey: varchar('assignee_key', { length: 60 }),
    assigneeName: varchar('assignee_name', { length: 255 }),
    dueAt: timestamp('due_at'),
    // M5: mientras alguien escribe el motivo de un rechazo, el plazo no corre.
    pausedUntil: timestamp('paused_until'),
    defaultAction: varchar('default_action', { length: 10 }).notNull(),
    status: varchar('status', { length: 10 }).notNull().default('abierta'),
    decision: varchar('decision', { length: 10 }),
    decidedByName: varchar('decided_by_name', { length: 255 }),
    decidedVia: varchar('decided_via', { length: 10 }),
    note: text('note'),
    history: jsonb('history').notNull().default([]),
    notifiedAt: timestamp('notified_at'),
    closedAt: timestamp('closed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    // M5: único PARCIAL (solo las abiertas): algo que se reabre puede volver a asignarse.
    uniqueIndex('ops_approval_assignments_open_unique')
      .on(table.tenantId, table.sourceKey, table.itemId)
      .where(sql`${table.status} = 'abierta'`),
    index('ops_approval_assignments_due_idx').on(table.tenantId, table.status, table.dueAt),
    index('ops_approval_assignments_assignee_idx').on(table.tenantId, table.assigneeKey, table.status),
    index('ops_approval_assignments_item_idx').on(table.tenantId, table.sourceKey, table.itemId, table.createdAt),
    check('ops_approval_assignments_class_check', sql`${table.actionClass} IN ('leer', 'preparar', 'interno', 'enviar', 'gastar', 'publicar', 'borrar', 'nunca')`),
    check('ops_approval_assignments_type_check', sql`${table.assigneeType} IN ('persona', 'ia', 'dueno')`),
    check('ops_approval_assignments_default_check', sql`${table.defaultAction} IN ('escalar', 'descartar', 'hacer', 'esperar')`),
    check('ops_approval_assignments_status_check', sql`${table.status} IN ('abierta', 'decidida', 'vencida', 'cerrada', 'error')`),
    check('ops_approval_assignments_decision_check', sql`${table.decision} IS NULL OR ${table.decision} IN ('aprobar', 'rechazar', 'escalar')`),
    check('ops_approval_assignments_via_check', sql`${table.decidedVia} IS NULL OR ${table.decidedVia} IN ('telegram', 'panel', 'plazo', 'ia', 'fuera')`),
  ]
);

export type OpsApprovalPolicy = typeof opsApprovalPolicies.$inferSelect;
export type OpsApprovalAssignment = typeof opsApprovalAssignments.$inferSelect;

// Jornada real (paso 5A): cada registro de la jornada de una persona (entrada, descanso, comida, salida
// urgente, vuelta, salida, ausencia). El estado del día se calcula a partir de estos registros
// (lib/operaciones/jornada.ts). Nunca se borran: una corrección anula el registro (voided_*) y añade otro.
export const opsWorkEvents = pgTable(
  'ops_work_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    profileId: uuid('profile_id').references(() => opsTeamProfiles.id, { onDelete: 'set null' }),
    clickupUserId: varchar('clickup_user_id', { length: 50 }).notNull(),
    personName: varchar('person_name', { length: 255 }).notNull(),
    // Día laboral en la zona horaria de la persona (YYYY-MM-DD).
    workDate: date('work_date', { mode: 'string' }).notNull(),
    kind: varchar('kind', { length: 20 }).notNull(),
    at: timestamp('at').notNull(),
    plannedMinutes: integer('planned_minutes'),
    reason: text('reason'),
    // Tarea con la que empezó (entrada): { clickupTaskId, name, requestId }.
    task: jsonb('task'),
    source: varchar('source', { length: 15 }).notNull().default('telegram'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdByName: varchar('created_by_name', { length: 255 }),
    voidedAt: timestamp('voided_at'),
    voidedByName: varchar('voided_by_name', { length: 255 }),
    voidReason: text('void_reason'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ops_work_events_person_day_idx').on(table.tenantId, table.clickupUserId, table.workDate),
    index('ops_work_events_day_idx').on(table.tenantId, table.workDate),
    check(
      'ops_work_events_kind_check',
      sql`${table.kind} IN ('entrada', 'descanso', 'comida', 'salida_urgente', 'vuelta', 'salida', 'ausencia', 'tarea')`
    ),
    check('ops_work_events_source_check', sql`${table.source} IN ('telegram', 'web', 'auto', 'correccion')`),
  ]
);

export type OpsWorkEvent = typeof opsWorkEvents.$inferSelect;

// Tiempos de tarea (paso 5B): una fila por tarea y persona. Se abre al empezar la tarea y se cierra al
// terminarla (bot, web o ClickUp). Los minutos salen de la jornada (solo tiempo trabajado con esa tarea
// activa). Guarda el margen vigente al cerrar para que cambiarlo después no altere el histórico.
export const opsTaskTimes = pgTable(
  'ops_task_times',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clickupTaskId: varchar('clickup_task_id', { length: 50 }).notNull(),
    requestId: uuid('request_id').references(() => opsRequests.id, { onDelete: 'set null' }),
    clickupUserId: varchar('clickup_user_id', { length: 50 }).notNull(),
    personName: varchar('person_name', { length: 255 }).notNull(),
    taskName: varchar('task_name', { length: 500 }).notNull(),
    workTypeKey: varchar('work_type_key', { length: 40 }),
    status: varchar('status', { length: 20 }).notNull().default('abierta'),
    startedAt: timestamp('started_at').notNull(),
    doneAt: timestamp('done_at'),
    workedMinutes: integer('worked_minutes'),
    estimateMinutes: integer('estimate_minutes'),
    bandMin: integer('band_min'),
    bandMax: integer('band_max'),
    verdict: varchar('verdict', { length: 20 }),
    precisionHit: boolean('precision_hit'),
    justifyStatus: varchar('justify_status', { length: 20 }).notNull().default('no_necesaria'),
    evidenceUrl: text('evidence_url'),
    overReason: varchar('over_reason', { length: 30 }),
    overNote: text('over_note'),
    source: varchar('source', { length: 20 }).notNull().default('bot'),
    voidedAt: timestamp('voided_at'),
    voidedByName: varchar('voided_by_name', { length: 255 }),
    voidReason: text('void_reason'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ops_task_times_open_unique')
      .on(table.tenantId, table.clickupTaskId, table.clickupUserId)
      .where(sql`${table.status} = 'abierta' AND ${table.voidedAt} IS NULL`),
    index('ops_task_times_done_idx').on(table.tenantId, table.doneAt),
    index('ops_task_times_person_idx').on(table.tenantId, table.clickupUserId, table.doneAt),
    check('ops_task_times_status_check', sql`${table.status} IN ('abierta', 'cerrada')`),
    check('ops_task_times_verdict_check', sql`${table.verdict} IS NULL OR ${table.verdict} IN ('dentro', 'rapido', 'pasado', 'sin_margen')`),
    check('ops_task_times_justify_check', sql`${table.justifyStatus} IN ('no_necesaria', 'pendiente', 'enviada')`),
    check('ops_task_times_source_check', sql`${table.source} IN ('bot', 'web', 'clickup', 'correccion')`),
  ]
);

export type OpsTaskTime = typeof opsTaskTimes.$inferSelect;

// --- Módulo Agentes (0047): agentes con rol, conversaciones, trabajos de subagentes e integraciones ----------------

export const agtAgents = pgTable(
  'agt_agents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 40 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    kind: varchar('kind', { length: 20 }).notNull().default('subagente'),
    role: text('role').notNull().default(''),
    instructions: text('instructions').notNull().default(''),
    tools: jsonb('tools').$type<string[]>().notNull().default([]),
    model: varchar('model', { length: 80 }),
    voice: varchar('voice', { length: 30 }),
    monthlyBudgetUsd: decimal('monthly_budget_usd', { precision: 10, scale: 2 }),
    // Organigrama (0055): departamento al que pertenece (agt_departments.key). El jefe de un departamento es kind «jefe».
    departmentKey: varchar('department_key', { length: 40 }),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('agt_agents_tenant_key_unique').on(table.tenantId, table.key),
    check('agt_agents_kind_check', sql`${table.kind} IN ('principal', 'jefe', 'subagente')`),
  ]
);
export type AgtAgent = typeof agtAgents.$inferSelect;

// Foto o avatar de cada agente (0058, 21 nov 2026). Igual que ops_team_avatars; si no hay, se muestra un icono.
export const agtAgentAvatars = pgTable(
  'agt_agent_avatars',
  {
    agentId: uuid('agent_id')
      .primaryKey()
      .references(() => agtAgents.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    mime: varchar('mime', { length: 30 }).notNull(),
    data: bytea('data').notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [check('agt_agent_avatars_mime_check', sql`${table.mime} IN ('image/webp', 'image/png', 'image/jpeg')`)]
);

// Organigrama (0055, 20 nov 2026): departamentos de la agencia, su jefe (agente) y a quién reporta. Un departamento con
// bot (bot_key = ops_telegram_bots.key) habla con el dueño por su propio chat de Telegram.
export const agtDepartments = pgTable(
  'agt_departments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 40 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description').notNull().default(''),
    headAgentKey: varchar('head_agent_key', { length: 40 }),
    reportsTo: varchar('reports_to', { length: 20 }).notNull().default('direccion'),
    botKey: varchar('bot_key', { length: 40 }),
    sort: integer('sort').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('agt_departments_tenant_key_unique').on(table.tenantId, table.key),
    check('agt_departments_reports_check', sql`${table.reportsTo} IN ('direccion', 'gabinete')`),
  ]
);
export type AgtDepartment = typeof agtDepartments.$inferSelect;

export const agtConversations = pgTable(
  'agt_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agtAgents.id, { onDelete: 'cascade' }),
    channel: varchar('channel', { length: 20 }).notNull(),
    peer: varchar('peer', { length: 200 }).notNull(),
    peerName: varchar('peer_name', { length: 255 }),
    summary: text('summary'),
    lastMessageAt: timestamp('last_message_at').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('agt_conversations_peer_unique').on(table.tenantId, table.agentId, table.channel, table.peer),
    check('agt_conversations_channel_check', sql`${table.channel} IN ('telegram', 'email', 'web')`),
  ]
);
export type AgtConversation = typeof agtConversations.$inferSelect;

export const agtMessages = pgTable(
  'agt_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agtConversations.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 12 }).notNull(),
    content: text('content').notNull().default(''),
    audio: jsonb('audio'),
    toolCalls: jsonb('tool_calls'),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('agt_messages_conversation_idx').on(table.conversationId, table.createdAt),
    check('agt_messages_role_check', sql`${table.role} IN ('user', 'assistant')`),
  ]
);
export type AgtMessage = typeof agtMessages.$inferSelect;

export const agtJobs = pgTable(
  'agt_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agtAgents.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => agtConversations.id, { onDelete: 'set null' }),
    requestedBy: varchar('requested_by', { length: 255 }).notNull(),
    title: varchar('title', { length: 300 }).notNull(),
    instruction: text('instruction').notNull(),
    input: jsonb('input').notNull().default({}),
    status: varchar('status', { length: 20 }).notNull().default('en_cola'),
    result: text('result'),
    error: text('error'),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
    attempts: integer('attempts').notNull().default(0),
    claimedAt: timestamp('claimed_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('agt_jobs_status_idx').on(table.tenantId, table.status, table.createdAt),
    check('agt_jobs_status_check', sql`${table.status} IN ('en_cola', 'trabajando', 'hecho', 'fallido', 'cancelado')`),
  ]
);
export type AgtJob = typeof agtJobs.$inferSelect;

export const agtIntegrations = pgTable(
  'agt_integrations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 40 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('conectada'),
    credentials: text('credentials'),
    config: jsonb('config').notNull().default({}),
    lastOkAt: timestamp('last_ok_at'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('agt_integrations_provider_unique').on(table.tenantId, table.provider),
    check('agt_integrations_status_check', sql`${table.status} IN ('conectada', 'error', 'pendiente')`),
  ]
);
export type AgtIntegration = typeof agtIntegrations.$inferSelect;

// Preguntas del equipo al jefe de Operaciones (20 nov 2026, fase 2 de docs/DISENO-JEFE-OPERACIONES.md). Cada duda que un
// miembro del equipo escribe por su chat: de dónde salió la respuesta, si sirvió, si se escaló a Enric y lo que corrigió
// (para aprender). request_id no lleva clave foránea: el encargo es del módulo Operaciones.
export const agtTeamQuestions = pgTable(
  'agt_team_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    askedByClickupId: varchar('asked_by_clickup_id', { length: 50 }),
    askedByName: varchar('asked_by_name', { length: 255 }).notNull(),
    chatId: varchar('chat_id', { length: 40 }).notNull(),
    requestId: uuid('request_id'),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    question: text('question').notNull(),
    followups: jsonb('followups').notNull().default([]),
    // respondida | pendiente_aprobacion | escalada | resuelta | cerrada | descartada
    status: varchar('status', { length: 22 }).notNull().default('respondida'),
    // ficha | base | casos | general | enric
    tier: varchar('tier', { length: 10 }),
    // Área del tema (la pone el agente al responder): cuenta los intentos sin resolver de una persona.
    topicKey: varchar('topic_key', { length: 60 }),
    sources: jsonb('sources').notNull().default([]),
    toolCalls: jsonb('tool_calls').notNull().default([]),
    aiFirstAnswer: text('ai_first_answer'),
    aiAnswer: text('ai_answer'),
    revisions: jsonb('revisions').notNull().default([]),
    finalAnswer: text('final_answer'),
    // ia | enric
    answeredBy: varchar('answered_by', { length: 8 }),
    // sirve | no_sirve
    feedback: varchar('feedback', { length: 10 }),
    feedbackNote: text('feedback_note'),
    // no_sirve | pide_enric | tema_sensible | sin_respuesta | intentos
    escalationReason: varchar('escalation_reason', { length: 16 }),
    escalatedAt: timestamp('escalated_at'),
    awaitingChatId: varchar('awaiting_chat_id', { length: 40 }),
    // nota (la persona dice qué probó) | cambio (indicación de Enric) | respuesta (Enric responde)
    awaitingKind: varchar('awaiting_kind', { length: 12 }),
    kbArticleId: uuid('kb_article_id').references(() => kbArticles.id, { onDelete: 'set null' }),
    embedding: vector('embedding', { dimensions: 1536 }),
    embeddingModel: varchar('embedding_model', { length: 80 }),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    answeredAt: timestamp('answered_at'),
    closedAt: timestamp('closed_at'),
  },
  (table) => [
    index('agt_team_questions_status_idx').on(table.tenantId, table.status, table.createdAt),
    index('agt_team_questions_person_idx').on(table.tenantId, table.chatId, table.createdAt),
    check('agt_team_questions_status_check', sql`${table.status} IN ('respondida', 'pendiente_aprobacion', 'escalada', 'resuelta', 'cerrada', 'descartada')`),
    check('agt_team_questions_tier_check', sql`${table.tier} IS NULL OR ${table.tier} IN ('ficha', 'base', 'casos', 'general', 'enric')`),
  ]
);
export type AgtTeamQuestion = typeof agtTeamQuestions.$inferSelect;

// --- Agencia autónoma, fase 3 (0105, 11 dic 2026): el sistema aprende ---------------------------------------------------
// Reglas y procedimientos versionados, correcciones de Enric y memoria de agencia (los hechos de cliente siguen en
// client_memory). Lo derivado de correos o webs (derived_external / trust externo) nunca se activa sin una persona: lo
// impone el código y un CHECK basado en human_approved (M7: no en approved_by/decided_by, que se anulan al borrar usuarios).
export const agtSkills = pgTable(
  'agt_skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 80 }).notNull(),
    // regla | procedimiento
    kind: varchar('kind', { length: 14 }).notNull(),
    title: varchar('title', { length: 200 }).notNull().default(''),
    body: text('body').notNull().default(''),
    // global | agente | herramienta | entregable
    scopeType: varchar('scope_type', { length: 14 }).notNull().default('global'),
    scopeValue: varchar('scope_value', { length: 80 }),
    // propuesta | activa | obsoleta | archivada | rechazada
    status: varchar('status', { length: 10 }).notNull().default('propuesta'),
    locked: boolean('locked').notNull().default(false),
    version: integer('version').notNull().default(1),
    // correccion | agente | manual | curador
    sourceType: varchar('source_type', { length: 12 }).notNull(),
    evidence: jsonb('evidence').notNull().default([]),
    related: jsonb('related').notNull().default([]),
    derivedExternal: boolean('derived_external').notNull().default(false),
    humanApproved: boolean('human_approved').notNull().default(false),
    timesUsed: integer('times_used').notNull().default(0),
    lastUsedAt: timestamp('last_used_at'),
    embedding: vector('embedding', { dimensions: 1536 }),
    embeddingModel: varchar('embedding_model', { length: 80 }),
    proposedBy: varchar('proposed_by', { length: 255 }),
    approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at'),
    statusChangedAt: timestamp('status_changed_at').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('agt_skills_key_unique').on(table.tenantId, table.key),
    index('agt_skills_status_idx').on(table.tenantId, table.status, table.kind),
    check('agt_skills_kind_check', sql`${table.kind} IN ('regla', 'procedimiento')`),
    check('agt_skills_scope_check', sql`${table.scopeType} IN ('global', 'agente', 'herramienta', 'entregable')`),
    check('agt_skills_status_check', sql`${table.status} IN ('propuesta', 'activa', 'obsoleta', 'archivada', 'rechazada')`),
    check('agt_skills_source_check', sql`${table.sourceType} IN ('correccion', 'agente', 'manual', 'curador')`),
    check('agt_skills_external_check', sql`NOT (${table.derivedExternal} AND ${table.status} = 'activa' AND NOT ${table.humanApproved})`),
  ]
);
export type AgtSkill = typeof agtSkills.$inferSelect;

export const agtSkillVersions = pgTable(
  'agt_skill_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => agtSkills.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    title: varchar('title', { length: 200 }).notNull().default(''),
    body: text('body').notNull().default(''),
    scopeType: varchar('scope_type', { length: 14 }).notNull(),
    scopeValue: varchar('scope_value', { length: 80 }),
    status: varchar('status', { length: 10 }).notNull(),
    changedBy: varchar('changed_by', { length: 255 }).notNull().default(''),
    reason: text('reason'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [unique('agt_skill_versions_unique').on(table.skillId, table.version)]
);
export type AgtSkillVersion = typeof agtSkillVersions.$inferSelect;

export const agtCorrections = pgTable(
  'agt_corrections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    source: varchar('source', { length: 30 }).notNull(),
    refId: varchar('ref_id', { length: 64 }).notNull(),
    agentKey: varchar('agent_key', { length: 40 }),
    tool: varchar('tool', { length: 64 }),
    // corregido | rechazado | revertido | verificacion_fallida
    outcome: varchar('outcome', { length: 22 }).notNull(),
    before: jsonb('before'),
    after: jsonb('after'),
    note: text('note'),
    byName: varchar('by_name', { length: 255 }).notNull().default(''),
    // M9: la propuesta corregida venía de contenido de fuera (correo de cliente, web leída).
    external: boolean('external').notNull().default(false),
    embedding: vector('embedding', { dimensions: 1536 }),
    embeddingModel: varchar('embedding_model', { length: 80 }),
    skillId: uuid('skill_id').references(() => agtSkills.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('agt_corrections_ref_unique').on(table.tenantId, table.source, table.refId, table.outcome),
    index('agt_corrections_agent_idx').on(table.tenantId, table.agentKey, table.createdAt),
    check('agt_corrections_outcome_check', sql`${table.outcome} IN ('corregido', 'rechazado', 'revertido', 'verificacion_fallida')`),
  ]
);
export type AgtCorrection = typeof agtCorrections.$inferSelect;

export const agtMemories = pgTable(
  'agt_memories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // agencia | agente | persona
    scopeType: varchar('scope_type', { length: 10 }).notNull().default('agencia'),
    scopeValue: varchar('scope_value', { length: 80 }),
    text: text('text').notNull(),
    // propuesto | activo | retirado
    status: varchar('status', { length: 10 }).notNull().default('propuesto'),
    // conversacion | decision | manual | consolidacion
    provenance: varchar('provenance', { length: 14 }).notNull(),
    // interno | externo
    trust: varchar('trust', { length: 8 }).notNull().default('interno'),
    sourceRef: varchar('source_ref', { length: 120 }),
    version: integer('version').notNull().default(1),
    humanApproved: boolean('human_approved').notNull().default(false),
    embedding: vector('embedding', { dimensions: 1536 }),
    embeddingModel: varchar('embedding_model', { length: 80 }),
    createdBy: varchar('created_by', { length: 255 }).notNull().default(''),
    decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('agt_memories_scope_idx').on(table.tenantId, table.scopeType, table.status),
    check('agt_memories_scope_check', sql`${table.scopeType} IN ('agencia', 'agente', 'persona')`),
    check('agt_memories_status_check', sql`${table.status} IN ('propuesto', 'activo', 'retirado')`),
    check('agt_memories_provenance_check', sql`${table.provenance} IN ('conversacion', 'decision', 'manual', 'consolidacion')`),
    check('agt_memories_trust_check', sql`${table.trust} IN ('interno', 'externo')`),
    check('agt_memories_external_check', sql`NOT (${table.trust} = 'externo' AND ${table.status} = 'activo' AND NOT ${table.humanApproved})`),
  ]
);
export type AgtMemory = typeof agtMemories.$inferSelect;

export const agtMemoryVersions = pgTable(
  'agt_memory_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    memoryId: uuid('memory_id')
      .notNull()
      .references(() => agtMemories.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    text: text('text').notNull(),
    status: varchar('status', { length: 10 }).notNull(),
    changedBy: varchar('changed_by', { length: 255 }).notNull().default(''),
    reason: text('reason'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [unique('agt_memory_versions_unique').on(table.memoryId, table.version)]
);
export type AgtMemoryVersion = typeof agtMemoryVersions.$inferSelect;

// --- Agencia autónoma, fase 4 (0106, 11 dic 2026): dirigir por objetivos + base del bloque H -----------------------------
// Órdenes permanentes (programas que crean el «objetivo del periodo»), objetivos con juez y topes por periodo y de por
// vida, turnos, serie de la métrica (medir-mejorar), tablero de agentes con tarjetas programadas y sus eventos.
// Las tareas de personas siguen en ClickUp (la tarjeta guarda su referencia). Todo nace en borrador/propuesto.
export const agtPrograms = pgTable(
  'agt_programs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 60 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    ownerAgentKey: varchar('owner_agent_key', { length: 40 }).notNull().default('principal'),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    // semana | mes: cada periodo crea (o reanuda) su objetivo del periodo
    period: varchar('period', { length: 8 }).notNull().default('mes'),
    // { objective, template, success, periodMaxUsd, periodMaxTurns }
    goalTemplate: jsonb('goal_template').notNull().default({}),
    instructions: text('instructions').notNull().default(''),
    escalation: jsonb('escalation').notNull().default({}),
    // borrador | activo | pausado | retirado
    status: varchar('status', { length: 10 }).notNull().default('borrador'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at'),
    lastRunAt: timestamp('last_run_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('agt_programs_key_unique').on(table.tenantId, table.key),
    check('agt_programs_period_check', sql`${table.period} IN ('semana', 'mes')`),
    check('agt_programs_status_check', sql`${table.status} IN ('borrador', 'activo', 'pausado', 'retirado')`),
  ]
);
export type AgtProgram = typeof agtPrograms.$inferSelect;

export const agtGoals = pgTable(
  'agt_goals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    programId: uuid('program_id').references(() => agtPrograms.id, { onDelete: 'set null' }),
    // Objetivo del periodo de una orden: «2026-12» (mes) o «2026-W50» (semana ISO). Null = objetivo suelto.
    periodKey: varchar('period_key', { length: 10 }),
    title: varchar('title', { length: 200 }).notNull(),
    objective: text('objective').notNull().default(''),
    // { metric?: { key, spec, op: '>=' | '<=', target }, deadline?: 'AAAA-MM-DD' }
    success: jsonb('success').notNull().default({}),
    // Plantilla del plan (p. ej. «web_propia»): qué tarjetas crea el primer turno.
    template: varchar('template', { length: 40 }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    ownerAgentKey: varchar('owner_agent_key', { length: 40 }).notNull().default('principal'),
    judgeModel: varchar('judge_model', { length: 100 }),
    maxTurns: integer('max_turns').notNull().default(200),
    turnsUsed: integer('turns_used').notNull().default(0),
    maxUsd: decimal('max_usd', { precision: 10, scale: 2 }).notNull().default('50'),
    spentUsd: decimal('spent_usd', { precision: 10, scale: 6 }).notNull().default('0'),
    // Topes por periodo (dia | semana | mes): un objetivo de meses no se agota con los de por vida.
    period: varchar('period', { length: 8 }).notNull().default('mes'),
    periodMaxTurns: integer('period_max_turns').notNull().default(20),
    periodMaxUsd: decimal('period_max_usd', { precision: 10, scale: 2 }).notNull().default('5'),
    // propuesto | activo | esperando | pausado | bloqueado | logrado | fallido | cancelado | sin_presupuesto
    status: varchar('status', { length: 16 }).notNull().default('propuesto'),
    nextRunAt: timestamp('next_run_at'),
    // Esperar por fecha (bloque H): ningún turno antes de wake_at.
    wakeAt: timestamp('wake_at'),
    wakeReason: varchar('wake_reason', { length: 200 }),
    // Reclamo del turno en curso (uno a la vez por objetivo aunque la cola se equivoque).
    turnStartedAt: timestamp('turn_started_at'),
    lastVerdict: varchar('last_verdict', { length: 10 }),
    lastReason: text('last_reason'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('agt_goals_due_idx').on(table.tenantId, table.status, table.nextRunAt),
    index('agt_goals_project_idx').on(table.tenantId, table.projectId),
    uniqueIndex('agt_goals_period_unique').on(table.programId, table.periodKey).where(sql`${table.programId} IS NOT NULL AND ${table.periodKey} IS NOT NULL`),
    check('agt_goals_period_check', sql`${table.period} IN ('dia', 'semana', 'mes')`),
    check('agt_goals_status_check', sql`${table.status} IN ('propuesto', 'activo', 'esperando', 'pausado', 'bloqueado', 'logrado', 'fallido', 'cancelado', 'sin_presupuesto')`),
  ]
);
export type AgtGoal = typeof agtGoals.$inferSelect;

export const agtGoalTurns = pgTable(
  'agt_goal_turns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    goalId: uuid('goal_id')
      .notNull()
      .references(() => agtGoals.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    n: integer('n').notNull(),
    agentKey: varchar('agent_key', { length: 40 }),
    summary: text('summary').notNull().default(''),
    // Pasos ejecutados en el turno: [{ card, step, status, costUsd }]
    steps: jsonb('steps').notNull().default([]),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }).notNull().default('0'),
    // hecho | seguir | bloqueado | esperar
    verdict: varchar('verdict', { length: 10 }).notNull(),
    judgeReason: text('judge_reason'),
    judgeModel: varchar('judge_model', { length: 100 }),
    judgeCostUsd: decimal('judge_cost_usd', { precision: 10, scale: 6 }).notNull().default('0'),
    metricValue: doublePrecision('metric_value'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('agt_goal_turns_n_unique').on(table.goalId, table.n),
    index('agt_goal_turns_tenant_idx').on(table.tenantId, table.createdAt),
    check('agt_goal_turns_verdict_check', sql`${table.verdict} IN ('hecho', 'seguir', 'bloqueado', 'esperar')`),
  ]
);
export type AgtGoalTurn = typeof agtGoalTurns.$inferSelect;

// Serie de la métrica del objetivo (un valor por turno o lectura): el bucle medir-mejorar la compara con el objetivo.
export const agtGoalMetrics = pgTable(
  'agt_goal_metrics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    goalId: uuid('goal_id')
      .notNull()
      .references(() => agtGoals.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    turnN: integer('turn_n'),
    metricKey: varchar('metric_key', { length: 60 }).notNull(),
    value: doublePrecision('value'),
    asOf: varchar('as_of', { length: 20 }),
    detail: varchar('detail', { length: 300 }).notNull().default(''),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('agt_goal_metrics_goal_idx').on(table.goalId, table.createdAt)]
);
export type AgtGoalMetric = typeof agtGoalMetrics.$inferSelect;

export const agtBoardCards = pgTable(
  'agt_board_cards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    goalId: uuid('goal_id').references(() => agtGoals.id, { onDelete: 'set null' }),
    programId: uuid('program_id').references(() => agtPrograms.id, { onDelete: 'set null' }),
    parentId: uuid('parent_id'),
    title: varchar('title', { length: 300 }).notNull(),
    detail: text('detail').notNull().default(''),
    // Clave de un GoalStepKind registrado (null = tarjeta solo de persona)
    stepKind: varchar('step_kind', { length: 60 }),
    input: jsonb('input').notNull().default({}),
    // agente | persona
    assigneeType: varchar('assignee_type', { length: 8 }).notNull().default('agente'),
    assigneeKey: varchar('assignee_key', { length: 60 }),
    // pendiente | en_curso | bloqueada | revision | hecha | cancelada | triaje
    status: varchar('status', { length: 10 }).notNull().default('pendiente'),
    blockKind: varchar('block_kind', { length: 16 }),
    blockDetail: text('block_detail'),
    blockSignature: varchar('block_signature', { length: 120 }),
    sameBlockCount: integer('same_block_count').notNull().default(0),
    startFailures: integer('start_failures').notNull().default(0),
    dependsOn: uuid('depends_on').array().notNull().default(sql`'{}'::uuid[]`),
    // Fecha programada (artículos semanales): no se ejecuta antes.
    scheduledFor: timestamp('scheduled_for'),
    position: integer('position').notNull().default(0),
    output: text('output'),
    refKind: varchar('ref_kind', { length: 30 }),
    refId: varchar('ref_id', { length: 64 }),
    refUrl: varchar('ref_url', { length: 500 }),
    verifyStatus: varchar('verify_status', { length: 12 }),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }).notNull().default('0'),
    claimedAt: timestamp('claimed_at'),
    finishedAt: timestamp('finished_at'),
    createdBy: varchar('created_by', { length: 255 }).notNull().default(''),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('agt_board_cards_status_idx').on(table.tenantId, table.status, table.updatedAt),
    index('agt_board_cards_goal_idx').on(table.goalId),
    index('agt_board_cards_sched_idx').on(table.tenantId, table.status, table.scheduledFor),
    check('agt_board_cards_assignee_check', sql`${table.assigneeType} IN ('agente', 'persona')`),
    check('agt_board_cards_status_check', sql`${table.status} IN ('pendiente', 'en_curso', 'bloqueada', 'revision', 'hecha', 'cancelada', 'triaje')`),
    check('agt_board_cards_block_check', sql`${table.blockKind} IS NULL OR ${table.blockKind} IN ('dependencia', 'falta_info', 'falta_capacidad', 'transitorio')`),
  ]
);
export type AgtBoardCard = typeof agtBoardCards.$inferSelect;

export const agtBoardEvents = pgTable(
  'agt_board_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cardId: uuid('card_id')
      .notNull()
      .references(() => agtBoardCards.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // creada | tomada | bloqueada | desbloqueada | hecha | verificada | triaje | cancelada | comentario | propuesta
    type: varchar('type', { length: 20 }).notNull(),
    fromStatus: varchar('from_status', { length: 10 }),
    toStatus: varchar('to_status', { length: 10 }),
    byName: varchar('by_name', { length: 255 }).notNull().default(''),
    detail: text('detail'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('agt_board_events_card_idx').on(table.cardId, table.createdAt)]
);
export type AgtBoardEvent = typeof agtBoardEvents.$inferSelect;

// --- Módulo Rendimiento (0049): histórico diario de Search Console, Analytics 4 y Business Profile por cliente ---------
// Lo llena lib/rendimiento/sync.ts con las fuentes de métricas que registran otros módulos en el núcleo (Agentes: Google).

export const perfDaily = pgTable(
  'perf_daily',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    source: varchar('source', { length: 10 }).notNull(), // gsc | ga4 | gbp
    property: varchar('property', { length: 200 }).notNull(),
    date: date('date').notNull(),
    metric: varchar('metric', { length: 40 }).notNull(),
    dimType: varchar('dim_type', { length: 20 }).notNull().default(''),
    dimValue: varchar('dim_value', { length: 120 }).notNull().default(''),
    value: doublePrecision('value').notNull()
  },
  (table) => [
    primaryKey({ name: 'perf_daily_pk', columns: [table.clientId, table.source, table.property, table.date, table.metric, table.dimType, table.dimValue] }),
    index('perf_daily_tenant_idx').on(table.tenantId, table.source, table.metric, table.date),
    check('perf_daily_source_check', sql`${table.source} IN ('gsc', 'ga4', 'gbp')`)
  ]
);
export type PerfDaily = typeof perfDaily.$inferSelect;

export const perfGscMonthly = pgTable(
  'perf_gsc_monthly',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    property: varchar('property', { length: 200 }).notNull(),
    month: date('month').notNull(),
    kind: varchar('kind', { length: 10 }).notNull(), // query | page
    key: text('key').notNull(),
    clicks: integer('clicks').notNull().default(0),
    impressions: integer('impressions').notNull().default(0),
    ctr: doublePrecision('ctr').notNull().default(0),
    position: doublePrecision('position').notNull().default(0)
  },
  (table) => [
    primaryKey({ name: 'perf_gsc_monthly_pk', columns: [table.clientId, table.property, table.month, table.kind, table.key] }),
    check('perf_gsc_monthly_kind_check', sql`${table.kind} IN ('query', 'page')`)
  ]
);
export type PerfGscMonthly = typeof perfGscMonthly.$inferSelect;

export type PerfSyncState = { cursor?: string; empty?: number; months?: string[]; lastFetchedRows?: number };

export const perfSync = pgTable(
  'perf_sync',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    source: varchar('source', { length: 10 }).notNull(),
    property: varchar('property', { length: 200 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pendiente'),
    historyFrom: date('history_from'),
    syncedUntil: date('synced_until'),
    backfillDone: boolean('backfill_done').notNull().default(false),
    state: jsonb('state').$type<PerfSyncState>().notNull().default({}),
    lastDailyOn: date('last_daily_on'),
    lastRunAt: timestamp('last_run_at'),
    nextAttemptAt: timestamp('next_attempt_at'),
    lastError: text('last_error'),
    errorCount: integer('error_count').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('perf_sync_property_unique').on(table.clientId, table.source, table.property),
    index('perf_sync_tenant_idx').on(table.tenantId, table.status),
    check('perf_sync_source_check', sql`${table.source} IN ('gsc', 'ga4', 'gbp')`),
    check('perf_sync_status_check', sql`${table.status} IN ('pendiente', 'descargando', 'al_dia', 'error', 'inactiva')`)
  ]
);
export type PerfSync = typeof perfSync.$inferSelect;

export const perfAnnotations = pgTable(
  'perf_annotations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    kind: varchar('kind', { length: 20 }).notNull().default('otro'),
    title: varchar('title', { length: 200 }).notNull(),
    notes: text('notes'),
    source: varchar('source', { length: 10 }).notNull().default('manual'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    index('perf_annotations_client_idx').on(table.clientId, table.date),
    check('perf_annotations_kind_check', sql`${table.kind} IN ('servicio', 'web', 'contenido', 'campana', 'google', 'otro')`),
    check('perf_annotations_source_check', sql`${table.source} IN ('manual', 'agente', 'sistema')`)
  ]
);
export type PerfAnnotation = typeof perfAnnotations.$inferSelect;

export type PerfSettingsState = { sentAlerts?: Record<string, string>; lastMonthly?: string; lastAlertsOn?: string };

export const perfSettings = pgTable('perf_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  alertsEnabled: boolean('alerts_enabled').notNull().default(true),
  alertPct: integer('alert_pct').notNull().default(30),
  alertRises: boolean('alert_rises').notNull().default(true),
  alertMinVolume: integer('alert_min_volume').notNull().default(20),
  monthlyReport: boolean('monthly_report').notNull().default(true),
  weeklySection: boolean('weekly_section').notNull().default(true),
  state: jsonb('state').$type<PerfSettingsState>().notNull().default({}),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
});
export type PerfSettings = typeof perfSettings.$inferSelect;

// --- Módulo Estrategia (15 nov 2026, fase 1; migración 0050; diseño en docs/DISENO-ESTRATEGIA-VIVA.md) -------------------
// Seguimiento por cliente según su plan: procesos con frecuencia editable (por plan y por cliente), objetivos medibles,
// palabras clave, salud de la web, señales, trabajo hecho y URLs trabajadas día a día.

export type EstProcessConfig = Record<string, { on: boolean; every: number }>;
/** Ajustes del estratega (fase 2): se guardan en est_settings.state para no tocar la tabla. */
export type EstStrategistSettings = { maxSuggestions?: number; alertsPerMonth?: number; expireDays?: number; snoozeDays?: number };
export type EstSettingsState = {
  lastExtractAt?: string;
  notified?: Record<string, string>;
  strategist?: EstStrategistSettings;
  /** Respuesta escrita que espera el estratega por Telegram, por chat: propuesta y qué se espera (ajuste o motivo). */
  awaiting?: Record<string, { id: string; mode: 'ajustar' | 'motivo'; at: string }>;
};

export const estSettings = pgTable(
  'est_settings',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    onTrackPct: integer('on_track_pct').notNull().default(90),
    atRiskPct: integer('at_risk_pct').notNull().default(60),
    graceDays: integer('grace_days').notNull().default(90),
    strikingFrom: integer('striking_from').notNull().default(4),
    strikingTo: integer('striking_to').notNull().default(15),
    minImpressions: integer('min_impressions').notNull().default(100),
    alertsEnabled: boolean('alerts_enabled').notNull().default(true),
    askUrl: boolean('ask_url').notNull().default(true),
    trackDays: integer('track_days').notNull().default(180),
    aiMonthlyCapUsd: decimal('ai_monthly_cap_usd', { precision: 8, scale: 2 }).notNull().default('30'),
    state: jsonb('state').$type<EstSettingsState>().notNull().default({}),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    check('est_settings_pct_check', sql`${table.onTrackPct} BETWEEN 50 AND 100 AND ${table.atRiskPct} BETWEEN 10 AND 95 AND ${table.atRiskPct} < ${table.onTrackPct}`),
    check('est_settings_striking_check', sql`${table.strikingFrom} BETWEEN 1 AND 50 AND ${table.strikingTo} BETWEEN 2 AND 100 AND ${table.strikingFrom} < ${table.strikingTo}`)
  ]
);
export type EstSettings = typeof estSettings.$inferSelect;

export const estPlans = pgTable(
  'est_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 40 }).notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    description: text('description').notNull().default(''),
    processes: jsonb('processes').$type<EstProcessConfig>().notNull().default({}),
    sort: integer('sort').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [unique('est_plans_tenant_key_unique').on(table.tenantId, table.key)]
);
export type EstPlan = typeof estPlans.$inferSelect;

export const estClientSettings = pgTable(
  'est_client_settings',
  {
    clientId: uuid('client_id')
      .primaryKey()
      .references(() => clients.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => estPlans.id, { onDelete: 'restrict' }),
    overrides: jsonb('overrides').$type<EstProcessConfig>().notNull().default({}),
    pausedUntil: date('paused_until'),
    notes: text('notes'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [index('est_client_settings_tenant_idx').on(table.tenantId)]
);
export type EstClientSettings = typeof estClientSettings.$inferSelect;

export const estProcessRuns = pgTable(
  'est_process_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    process: varchar('process', { length: 30 }).notNull(),
    lastRunAt: timestamp('last_run_at'),
    nextRunAt: timestamp('next_run_at').notNull().defaultNow(),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    summary: text('summary'),
    lastError: text('last_error'),
    errorCount: integer('error_count').notNull().default(0),
    durationMs: integer('duration_ms')
  },
  (table) => [
    unique('est_process_runs_unique').on(table.clientId, table.process),
    index('est_process_runs_due_idx').on(table.tenantId, table.nextRunAt),
    check('est_process_runs_status_check', sql`${table.status} IN ('pendiente', 'ok', 'aviso', 'error', 'omitido')`)
  ]
);
export type EstProcessRun = typeof estProcessRuns.$inferSelect;

export const estObjectives = pgTable(
  'est_objectives',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    kind: varchar('kind', { length: 10 }).notNull().default('kpi'),
    kpiKey: varchar('kpi_key', { length: 40 }),
    baselineValue: doublePrecision('baseline_value'),
    baselineYoy: doublePrecision('baseline_yoy'),
    targetValue: doublePrecision('target_value'),
    targetLow: doublePrecision('target_low'),
    targetHigh: doublePrecision('target_high'),
    curve: varchar('curve', { length: 10 }).notNull().default('s'),
    startDate: date('start_date').notNull(),
    dueDate: date('due_date').notNull(),
    status: varchar('status', { length: 12 }).notNull().default('activo'),
    lastHealth: varchar('last_health', { length: 12 }),
    lastHealthAt: timestamp('last_health_at'),
    lastValue: doublePrecision('last_value'),
    finalValue: doublePrecision('final_value'),
    closedAt: timestamp('closed_at'),
    priority: smallint('priority').notNull().default(2),
    notes: text('notes'),
    source: varchar('source', { length: 10 }).notNull().default('manual'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    index('est_objectives_client_idx').on(table.clientId, table.status),
    check('est_objectives_kind_check', sql`${table.kind} IN ('kpi', 'hito')`),
    check('est_objectives_curve_check', sql`${table.curve} IN ('s', 'lineal')`),
    check('est_objectives_status_check', sql`${table.status} IN ('activo', 'logrado', 'no_logrado', 'descartado')`),
    check('est_objectives_source_check', sql`${table.source} IN ('manual', 'agente', 'sistema')`),
    check('est_objectives_dates_check', sql`${table.dueDate} > ${table.startDate}`),
    check('est_objectives_kpi_check', sql`${table.kind} = 'hito' OR (${table.kpiKey} IS NOT NULL AND ${table.targetValue} IS NOT NULL)`)
  ]
);
export type EstObjective = typeof estObjectives.$inferSelect;

export const estKeywords = pgTable(
  'est_keywords',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    keyword: varchar('keyword', { length: 200 }).notNull(),
    targetUrl: text('target_url'),
    critical: boolean('critical').notNull().default(false),
    active: boolean('active').notNull().default(true),
    lastPosition: doublePrecision('last_position'),
    prevPosition: doublePrecision('prev_position'),
    lastClicks: integer('last_clicks'),
    lastImpressions: integer('last_impressions'),
    lastCheckedOn: date('last_checked_on'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [unique('est_keywords_unique').on(table.clientId, table.keyword)]
);
export type EstKeyword = typeof estKeywords.$inferSelect;

export const estKeywordHistory = pgTable(
  'est_keyword_history',
  {
    keywordId: uuid('keyword_id')
      .notNull()
      .references(() => estKeywords.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    position: doublePrecision('position').notNull(),
    clicks: integer('clicks').notNull().default(0),
    impressions: integer('impressions').notNull().default(0)
  },
  (table) => [primaryKey({ name: 'est_keyword_history_pk', columns: [table.keywordId, table.date] })]
);

export type EstIssue = { code: string; severity: 'info' | 'aviso' | 'critico'; url?: string; detail: string };

export const estHealthChecks = pgTable(
  'est_health_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 12 }).notNull(),
    checkedAt: timestamp('checked_at').notNull().defaultNow(),
    status: varchar('status', { length: 10 }).notNull(),
    metrics: jsonb('metrics').$type<Record<string, unknown>>().notNull().default({}),
    issues: jsonb('issues').$type<EstIssue[]>().notNull().default([])
  },
  (table) => [
    index('est_health_checks_client_idx').on(table.clientId, table.kind, table.checkedAt),
    check('est_health_checks_kind_check', sql`${table.kind} IN ('critico', 'salud', 'velocidad')`),
    check('est_health_checks_status_check', sql`${table.status} IN ('ok', 'aviso', 'critico')`)
  ]
);
export type EstHealthCheck = typeof estHealthChecks.$inferSelect;

export const estSignals = pgTable(
  'est_signals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 30 }).notNull(),
    dedupeKey: varchar('dedupe_key', { length: 300 }).notNull(),
    severity: varchar('severity', { length: 10 }).notNull().default('info'),
    title: varchar('title', { length: 300 }).notNull(),
    detail: text('detail'),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    status: varchar('status', { length: 12 }).notNull().default('abierta'),
    firstSeenAt: timestamp('first_seen_at').notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at'),
    notifiedAt: timestamp('notified_at')
  },
  (table) => [
    unique('est_signals_unique').on(table.clientId, table.dedupeKey),
    index('est_signals_tenant_idx').on(table.tenantId, table.status, table.severity),
    check('est_signals_severity_check', sql`${table.severity} IN ('info', 'aviso', 'critico')`),
    check('est_signals_status_check', sql`${table.status} IN ('abierta', 'atendida', 'descartada', 'resuelta')`)
  ]
);
export type EstSignal = typeof estSignals.$inferSelect;

export const estWorkFacts = pgTable(
  'est_work_facts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    taskId: varchar('task_id', { length: 60 }).notNull(),
    title: varchar('title', { length: 500 }).notNull(),
    category: varchar('category', { length: 20 }).notNull().default('otro'),
    urls: jsonb('urls').$type<string[]>().notNull().default([]),
    keywords: jsonb('keywords').$type<string[]>().notNull().default([]),
    kpis: jsonb('kpis').$type<string[]>().notNull().default([]),
    hours: decimal('hours', { precision: 6, scale: 2 }),
    doneOn: date('done_on').notNull(),
    needsUrl: boolean('needs_url').notNull().default(false),
    urlStatus: varchar('url_status', { length: 12 }).notNull().default('no_aplica'),
    urlAskedAt: timestamp('url_asked_at'),
    extraction: varchar('extraction', { length: 10 }).notNull().default('ia'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('est_work_facts_unique').on(table.tenantId, table.taskId),
    index('est_work_facts_client_idx').on(table.clientId, table.doneOn),
    check('est_work_facts_category_check', sql`${table.category} IN ('contenido', 'onpage', 'tecnico', 'enlaces', 'gbp', 'web', 'campana', 'informe', 'otro')`),
    check('est_work_facts_url_check', sql`${table.urlStatus} IN ('no_aplica', 'falta', 'preguntada', 'respondida')`),
    check('est_work_facts_extraction_check', sql`${table.extraction} IN ('ia', 'reglas', 'manual')`)
  ]
);
export type EstWorkFact = typeof estWorkFacts.$inferSelect;

export const estTrackedUrls = pgTable(
  'est_tracked_urls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    property: varchar('property', { length: 300 }).notNull(),
    reason: varchar('reason', { length: 300 }),
    workFactId: uuid('work_fact_id').references(() => estWorkFacts.id, { onDelete: 'set null' }),
    changedOn: date('changed_on').notNull(),
    crawledOn: date('crawled_on'),
    lastInspectedAt: timestamp('last_inspected_at'),
    indexState: varchar('index_state', { length: 60 }),
    backfilled: boolean('backfilled').notNull().default(false),
    lastSyncedOn: date('last_synced_on'),
    activeUntil: date('active_until').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [unique('est_tracked_urls_unique').on(table.clientId, table.url)]
);
export type EstTrackedUrl = typeof estTrackedUrls.$inferSelect;

export const estUrlDaily = pgTable(
  'est_url_daily',
  {
    trackedUrlId: uuid('tracked_url_id')
      .notNull()
      .references(() => estTrackedUrls.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    clicks: integer('clicks').notNull().default(0),
    impressions: integer('impressions').notNull().default(0),
    ctr: doublePrecision('ctr').notNull().default(0),
    position: doublePrecision('position').notNull().default(0)
  },
  (table) => [primaryKey({ name: 'est_url_daily_pk', columns: [table.trackedUrlId, table.date] })]
);

export const estEvents = pgTable(
  'est_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    endDate: date('end_date'),
    kind: varchar('kind', { length: 10 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    notes: text('notes'),
    source: varchar('source', { length: 10 }).notNull().default('manual'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('est_events_tenant_idx').on(table.tenantId, table.date),
    check('est_events_kind_check', sql`${table.kind} IN ('google', 'festivo', 'datos', 'otro')`),
    check('est_events_source_check', sql`${table.source} IN ('manual', 'sistema')`),
    check('est_events_dates_check', sql`${table.endDate} IS NULL OR ${table.endDate} >= ${table.date}`)
  ]
);
export type EstEvent = typeof estEvents.$inferSelect;
export type EstEvidence = { tipo: string; ref: string; periodo: string; dato: string };
export type EstExpected = { metrica?: string; donde?: string; cambio_pct?: number; dias?: number };

export const estAnalyses = pgTable(
  'est_analyses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    // Hito 2 SEO (0062): análisis de un proyecto concreto (null = del cliente entero, como hasta ahora).
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    trigger: varchar('trigger', { length: 12 }).notNull().default('programado'),
    reason: text('reason'),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    summary: text('summary'),
    diagnosis: jsonb('diagnosis').$type<{ diagnostico: string[]; aprendizajes: string[] } | string[]>().notNull().default([]),
    discarded: jsonb('discarded').$type<{ title: string; reason: string }[]>().notNull().default([]),
    proposed: integer('proposed').notNull().default(0),
    dossierChars: integer('dossier_chars'),
    model: varchar('model', { length: 80 }),
    aiJobId: uuid('ai_job_id'),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
    error: text('error'),
    requestedBy: varchar('requested_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at')
  },
  (table) => [
    index('est_analyses_client_idx').on(table.clientId, table.createdAt),
    index('est_analyses_tenant_idx').on(table.tenantId, table.status, table.createdAt),
    check('est_analyses_trigger_check', sql`${table.trigger} IN ('programado', 'alerta', 'manual')`),
    check('est_analyses_status_check', sql`${table.status} IN ('pendiente', 'en_curso', 'hecho', 'error', 'omitido')`)
  ]
);
export type EstAnalysis = typeof estAnalyses.$inferSelect;

// Director de cuenta (M3 del modelo operativo, 0114; docs/DISENO-DIRECTOR-CUENTA.md): la estrategia trimestral
// versionada de un cliente. La aprueba el dueño (Enric) desde su tarjeta; la vigente es la aprobada de mayor trimestre que
// no sea posterior al actual. Una sola «preparando» por cliente a la vez.
export const estDirections = pgTable(
  'est_directions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    quarter: varchar('quarter', { length: 7 }).notNull(),
    version: integer('version').notNull(),
    status: varchar('status', { length: 12 }).notNull().default('preparando'),
    content: jsonb('content').$type<Record<string, unknown>>(),
    checks: jsonb('checks').$type<{ key: string; ok: boolean; detail: string }[]>().notNull().default([]),
    reviewId: uuid('review_id'),
    reviewNote: varchar('review_note', { length: 300 }),
    model: varchar('model', { length: 80 }),
    aiJobId: uuid('ai_job_id'),
    promptVersion: integer('prompt_version'),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
    error: text('error'),
    reason: text('reason'),
    requestedBy: varchar('requested_by', { length: 120 }),
    decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    finishedAt: timestamp('finished_at')
  },
  (table) => [
    uniqueIndex('est_directions_version_uq').on(table.clientId, table.quarter, table.version),
    uniqueIndex('est_directions_preparing_uq').on(table.clientId).where(sql`${table.status} = 'preparando'`),
    index('est_directions_client_idx').on(table.tenantId, table.clientId, table.status, table.quarter),
    check('est_directions_status_check', sql`${table.status} IN ('preparando', 'propuesta', 'aprobada', 'sustituida', 'rechazada', 'cambios', 'fallida')`)
  ]
);
export type EstDirection = typeof estDirections.$inferSelect;

export const estSuggestions = pgTable(
  'est_suggestions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    analysisId: uuid('analysis_id')
      .notNull()
      .references(() => estAnalyses.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    objectiveId: uuid('objective_id').references(() => estObjectives.id, { onDelete: 'set null' }),
    rank: smallint('rank').notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description').notNull(),
    workType: varchar('work_type', { length: 40 }),
    category: varchar('category', { length: 20 }).notNull().default('otro'),
    evidence: jsonb('evidence').$type<EstEvidence[]>().notNull().default([]),
    expected: jsonb('expected').$type<EstExpected>().notNull().default({}),
    impact: smallint('impact').notNull(),
    confidence: smallint('confidence').notNull(),
    hours: decimal('hours', { precision: 6, scale: 2 }).notNull(),
    hoursAi: decimal('hours_ai', { precision: 6, scale: 2 }),
    hoursSource: varchar('hours_source', { length: 10 }).notNull().default('ia'),
    ice: decimal('ice', { precision: 8, scale: 3 }).notNull(),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    rejectReason: varchar('reject_reason', { length: 20 }),
    rejectNote: text('reject_note'),
    adjustNote: text('adjust_note'),
    decidedBy: varchar('decided_by', { length: 120 }),
    decidedAt: timestamp('decided_at'),
    snoozeUntil: date('snooze_until'),
    taskRef: varchar('task_ref', { length: 60 }),
    taskUrl: text('task_url'),
    taskError: text('task_error'),
    executedAt: timestamp('executed_at'),
    actual: jsonb('actual').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    index('est_suggestions_client_idx').on(table.clientId, table.status, table.createdAt),
    index('est_suggestions_tenant_idx').on(table.tenantId, table.status, table.createdAt),
    index('est_suggestions_analysis_idx').on(table.analysisId, table.rank),
    index('est_suggestions_task_idx').on(table.tenantId, table.taskRef),
    check('est_suggestions_status_check', sql`${table.status} IN ('pendiente', 'aprobada', 'ajustada', 'aplazada', 'rechazada', 'caducada')`),
    check('est_suggestions_reason_check', sql`${table.rejectReason} IS NULL OR ${table.rejectReason} IN ('ya_hecho', 'no_encaja', 'poco_impacto', 'sin_horas', 'otro')`),
    check('est_suggestions_scores_check', sql`${table.impact} BETWEEN 1 AND 10 AND ${table.confidence} BETWEEN 1 AND 10 AND ${table.hours} > 0`),
    check('est_suggestions_hours_source_check', sql`${table.hoursSource} IN ('equipo', 'ia')`),
    check('est_suggestions_category_check', sql`${table.category} IN ('contenido', 'onpage', 'tecnico', 'enlaces', 'gbp', 'web', 'campana', 'informe', 'otro')`)
  ]
);
export type EstSuggestion = typeof estSuggestions.$inferSelect;

// --- Registro central de errores (núcleo, 17 nov 2026, migración 0052) -----------------------------------------------
// Todo fallo de la herramienta (consola del servidor, peticiones de Next, IA, herramientas de los agentes, navegador)
// queda aquí agrupado por «huella» para investigarlo y arreglarlo; el Técnico de mantenimiento (subagente) lo diagnostica.
// tenant_id nulo = error del sistema sin cuenta conocida (solo lo ve el super_admin).
export const sysErrorGroups = pgTable(
  'sys_error_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
    source: varchar('source', { length: 40 }).notNull(),
    area: varchar('area', { length: 120 }).notNull().default(''),
    title: varchar('title', { length: 300 }).notNull(),
    severity: varchar('severity', { length: 10 }).notNull().default('error'),
    status: varchar('status', { length: 14 }).notNull().default('nuevo'),
    occurrences: integer('occurrences').notNull().default(0),
    reopenedCount: integer('reopened_count').notNull().default(0),
    firstSeen: timestamp('first_seen').notNull().defaultNow(),
    lastSeen: timestamp('last_seen').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at'),
    resolvedBy: varchar('resolved_by', { length: 160 }),
    note: text('note'),
    diagnosis: jsonb('diagnosis'),
    diagnosisAt: timestamp('diagnosis_at'),
    diagnosisJobId: uuid('diagnosis_job_id'),
    diagnosisRequestedAt: timestamp('diagnosis_requested_at'),
    notifiedAt: timestamp('notified_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sys_error_groups_fingerprint_unique').on(table.fingerprint),
    index('sys_error_groups_tenant_idx').on(table.tenantId, table.status, table.lastSeen),
    index('sys_error_groups_last_seen_idx').on(table.lastSeen),
    check('sys_error_groups_severity_check', sql`${table.severity} IN ('aviso', 'error', 'critico')`),
    check('sys_error_groups_status_check', sql`${table.status} IN ('nuevo', 'investigando', 'resuelto', 'ignorado')`),
  ]
);
export type SysErrorGroup = typeof sysErrorGroups.$inferSelect;

export const sysErrorEvents = pgTable(
  'sys_error_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => sysErrorGroups.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    message: text('message').notNull().default(''),
    stack: text('stack'),
    userMessage: text('user_message'),
    context: jsonb('context').notNull().default({}),
    actor: varchar('actor', { length: 160 }),
    channel: varchar('channel', { length: 20 }),
    path: varchar('path', { length: 300 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('sys_error_events_group_idx').on(table.groupId, table.createdAt),
    index('sys_error_events_created_idx').on(table.createdAt),
  ]
);
export type SysErrorEvent = typeof sysErrorEvents.$inferSelect;

export const sysErrorSettings = pgTable('sys_error_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  alerts: boolean('alerts').notNull().default(true),
  alertMinSeverity: varchar('alert_min_severity', { length: 10 }).notNull().default('error'),
  autoDiagnose: boolean('auto_diagnose').notNull().default(true),
  maxDiagnosesPerDay: integer('max_diagnoses_per_day').notNull().default(2),
  retentionDays: integer('retention_days').notNull().default(60),
  state: jsonb('state').notNull().default({}),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});
export type SysErrorSettings = typeof sysErrorSettings.$inferSelect;

// ---------------------------------------------------------------------------
// Pruebas simuladas (Operaciones, 19 nov 2026). Un ENTORNO DE PRUEBAS es otra cuenta (tenant) aislada, con un bot y un
// ClickUp «centinela» que nunca salen a internet (lib/operaciones/sim/). Aquí: qué cuenta de pruebas tiene cada cuenta,
// cada ejecución de un escenario y la conversación simulada de Telegram.
// ---------------------------------------------------------------------------
export const opsSimEnvironments = pgTable('ops_sim_environments', {
  id: uuid('id').primaryKey().defaultRandom(),
  // La cuenta real (Kijutech) que es dueña del entorno.
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  // La cuenta de pruebas: todo lo simulado vive en ella, separado por las mismas reglas que separan dos cuentas.
  simTenantId: uuid('sim_tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});
export type OpsSimEnvironment = typeof opsSimEnvironments.$inferSelect;

export const opsSimRuns = pgTable(
  'ops_sim_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // La cuenta real que lo ve en Sistema → Pruebas.
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    scenarioKey: varchar('scenario_key', { length: 60 }).notNull(),
    status: varchar('status', { length: 10 }).notNull().default('en_curso'),
    // claude | manual | despliegue
    trigger: varchar('trigger', { length: 12 }).notNull().default('manual'),
    triggeredBy: varchar('triggered_by', { length: 255 }),
    // [{ label, ok, detail }]: lo que comprobó, paso a paso.
    steps: jsonb('steps').notNull().default([]),
    error: text('error'),
    commit: varchar('commit', { length: 20 }),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    finishedAt: timestamp('finished_at'),
  },
  (table) => [
    index('ops_sim_runs_tenant_scenario_idx').on(table.tenantId, table.scenarioKey, table.startedAt),
    check('ops_sim_runs_status_check', sql`${table.status} IN ('en_curso', 'ok', 'fallo')`),
    check('ops_sim_runs_trigger_check', sql`${table.trigger} IN ('claude', 'manual', 'despliegue')`),
  ]
);
export type OpsSimRun = typeof opsSimRuns.$inferSelect;

export const opsSimMessages = pgTable(
  'ops_sim_messages',
  {
    // También es el message_id que ve el bot (así editar o borrar un mensaje simulado es por su id).
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    // La cuenta de pruebas.
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    chatId: bigint('chat_id', { mode: 'number' }).notNull(),
    // bot (lo que manda el bot) | persona (lo que escribe o pulsa la persona simulada) | aviso (ventanita de un botón)
    direction: varchar('direction', { length: 8 }).notNull(),
    text: text('text').notNull().default(''),
    // Botones tal como los manda el bot: [[{ text, callback_data }]].
    buttons: jsonb('buttons'),
    runId: uuid('run_id').references(() => opsSimRuns.id, { onDelete: 'set null' }),
    editedAt: timestamp('edited_at'),
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ops_sim_messages_chat_idx').on(table.tenantId, table.chatId, table.id),
    index('ops_sim_messages_run_idx').on(table.runId),
    check('ops_sim_messages_direction_check', sql`${table.direction} IN ('bot', 'persona', 'aviso')`),
  ]
);
export type OpsSimMessage = typeof opsSimMessages.$inferSelect;

// =====================================================================================================================
// CIMIENTOS DE LA PLATAFORMA (núcleo, 23 nov 2026; docs/DISENO-TECNICO-CIMIENTOS.md). Los usan SEO y, después, Ads.
// =====================================================================================================================

// Alcance de un proyecto: qué webs, propiedades de Google, fichas y redes del cliente son suyas.
export const projectAssets = pgTable(
  'project_assets',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    clientAssetId: uuid('client_asset_id')
      .notNull()
      .references(() => clientAssets.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 12 }).notNull().default('principal'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.clientAssetId] }),
    index('project_assets_asset_idx').on(table.clientAssetId),
    check('project_assets_role_check', sql`${table.role} IN ('principal', 'secundario')`),
  ]
);
export type ProjectAsset = typeof projectAssets.$inferSelect;

// Páginas que han cambiado de dirección con Brain (migración 0132): la antigua y la nueva son la misma página.
export const projectPageMoves = pgTable(
  'project_page_moves',
  {
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    fromKey: text('from_key').notNull(),
    fromUrl: text('from_url').notNull(),
    toUrl: text('to_url').notNull(),
    movedAt: timestamp('moved_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ name: 'project_page_moves_pk', columns: [table.projectId, table.fromKey] })]
);

// Qué comunicaciones recibe cada contacto del cliente (por tipo; opcionalmente solo de un proyecto).
export const clientContactSubscriptions = pgTable(
  'client_contact_subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => clientContacts.id, { onDelete: 'cascade' }),
    // informes | preguntas | avisos | aprobaciones | facturacion | todo
    kind: varchar('kind', { length: 16 }).notNull(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('client_contact_subs_unique').on(table.contactId, table.kind, sql`coalesce(${table.projectId}, '00000000-0000-0000-0000-000000000000'::uuid)`),
    index('client_contact_subs_tenant_idx').on(table.tenantId),
    check('client_contact_subs_kind_check', sql`${table.kind} IN ('informes', 'preguntas', 'avisos', 'aprobaciones', 'facturacion', 'todo')`),
  ]
);
export type ClientContactSubscription = typeof clientContactSubscriptions.$inferSelect;

// Todo lo que sale hacia un cliente, lo escriba quien lo escriba (persona, agente o sistema).
export const clientMessages = pgTable(
  'client_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    kind: varchar('kind', { length: 16 }).notNull(),
    subject: varchar('subject', { length: 300 }).notNull(),
    bodyText: text('body_text').notNull(),
    toContactIds: uuid('to_contact_ids').array().notNull(),
    ccContactIds: uuid('cc_contact_ids').array().notNull().default(sql`'{}'::uuid[]`),
    // persona | agente | sistema
    authorKind: varchar('author_kind', { length: 10 }).notNull(),
    authorName: varchar('author_name', { length: 255 }).notNull(),
    authorUserId: integer('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    authorAgentKey: varchar('author_agent_key', { length: 60 }),
    // borrador | pendiente_aprobacion | aprobado | enviado | rechazado | fallido
    status: varchar('status', { length: 22 }).notNull(),
    approvalRequired: boolean('approval_required').notNull(),
    decidedBy: varchar('decided_by', { length: 255 }),
    decidedAt: timestamp('decided_at'),
    rejectReason: text('reject_reason'),
    sentAt: timestamp('sent_at'),
    providerMessageId: varchar('provider_message_id', { length: 300 }),
    lastError: text('last_error'),
    // Hilo: las respuestas que entran por el buzón se unen por aquí (Message-ID / In-Reply-To).
    threadKey: varchar('thread_key', { length: 300 }).notNull(),
    replyToInboundId: uuid('reply_to_inbound_id'),
    dedupeKey: varchar('dedupe_key', { length: 200 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('client_messages_dedupe_unique').on(table.tenantId, table.dedupeKey),
    index('client_messages_status_idx').on(table.tenantId, table.status),
    index('client_messages_client_idx').on(table.clientId, table.createdAt),
    index('client_messages_thread_idx').on(table.threadKey),
    check('client_messages_kind_check', sql`${table.kind} IN ('informes', 'preguntas', 'avisos', 'aprobaciones', 'facturacion')`),
    check('client_messages_author_check', sql`${table.authorKind} IN ('persona', 'agente', 'sistema')`),
    check('client_messages_status_check', sql`${table.status} IN ('borrador', 'pendiente_aprobacion', 'aprobado', 'enviado', 'rechazado', 'fallido')`),
  ]
);
export type ClientMessage = typeof clientMessages.$inferSelect;

// Preguntas al cliente (25 nov 2026, migración 0064, aprobado por Enric; docs/DISENO-PREGUNTAS-CLIENTE.md).
// Banco editable por servicio (null = General): de aquí salen las preguntas de cada cliente según lo que le hacemos.
export const clientQuestionTemplates = pgTable(
  'client_question_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Clave del servicio (ops_services.key, validada en el código); null = General (a todos los clientes).
    serviceKey: varchar('service_key', { length: 40 }),
    text: text('text').notNull(),
    // Para qué la preguntamos: ayuda al cliente en el cuestionario y a la IA al leer la respuesta.
    help: text('help'),
    // texto | lista | si_no | numero | direccion | fecha
    answerType: varchar('answer_type', { length: 12 }).notNull().default('texto'),
    // Dónde se guarda la respuesta: memoria[.tipo] | ficha.<campo> (validado en el código).
    target: varchar('target', { length: 60 }).notNull().default('memoria'),
    // alta (una vez, al empezar) | periodica (otra vez cada repeat_days días tras responderla)
    askWhen: varchar('ask_when', { length: 12 }).notNull().default('alta'),
    repeatDays: integer('repeat_days'),
    sortOrder: integer('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
    // sistema (banco inicial) | manual | ia (propuesta por la IA y aceptada por una persona)
    origin: varchar('origin', { length: 10 }).notNull().default('manual'),
    updatedBy: varchar('updated_by', { length: 255 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('client_question_templates_tenant_idx').on(table.tenantId, table.serviceKey, table.sortOrder),
    check('client_question_templates_type_check', sql`${table.answerType} IN ('texto', 'lista', 'si_no', 'numero', 'direccion', 'fecha')`),
    check('client_question_templates_when_check', sql`${table.askWhen} IN ('alta', 'periodica')`),
    check('client_question_templates_repeat_check', sql`${table.repeatDays} IS NULL OR ${table.repeatDays} BETWEEN 7 AND 730`),
    check('client_question_templates_origin_check', sql`${table.origin} IN ('sistema', 'manual', 'ia')`),
  ]
);
export type ClientQuestionTemplate = typeof clientQuestionTemplates.$inferSelect;

// Cuestionario en línea: enlace privado (solo se guarda el hash del token) que caduca.
export const clientQuestionnaires = pgTable(
  'client_questionnaires',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    // activo | completado | anulado
    status: varchar('status', { length: 12 }).notNull().default('activo'),
    expiresAt: timestamp('expires_at').notNull(),
    messageId: uuid('message_id').references(() => clientMessages.id, { onDelete: 'set null' }),
    createdByName: varchar('created_by_name', { length: 255 }),
    lastSeenAt: timestamp('last_seen_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('client_questionnaires_token_unique').on(table.tokenHash),
    index('client_questionnaires_client_idx').on(table.clientId, table.status),
    check('client_questionnaires_status_check', sql`${table.status} IN ('activo', 'completado', 'anulado')`),
  ]
);
export type ClientQuestionnaire = typeof clientQuestionnaires.$inferSelect;

// Las preguntas de cada cliente: del banco (por sus servicios), sueltas (solo para él) o de un dato que le falta a un
// módulo (p. ej. el expediente SEO). Guardan su texto (editable por cliente), su estado y la respuesta con su cita.
export const clientQuestions = pgTable(
  'client_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    // banco | suelta | dato
    origin: varchar('origin', { length: 10 }).notNull(),
    templateId: uuid('template_id').references(() => clientQuestionTemplates.id, { onDelete: 'set null' }),
    // Pregunta de un módulo («seo:<proyecto>:telefono»): quien la registró recibe la respuesta.
    sourceKey: varchar('source_key', { length: 120 }),
    serviceKey: varchar('service_key', { length: 40 }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    text: text('text').notNull(),
    help: text('help'),
    // El texto se cambió solo para este cliente: el banco ya no lo pisa.
    customText: boolean('custom_text').notNull().default(false),
    answerType: varchar('answer_type', { length: 12 }).notNull().default('texto'),
    target: varchar('target', { length: 120 }).notNull().default('memoria'),
    // pendiente | enviada | respondida | no_aplica
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    answer: jsonb('answer'),
    answerText: text('answer_text'),
    answerQuote: text('answer_quote'),
    // correo | cuestionario | manual
    answeredVia: varchar('answered_via', { length: 12 }),
    answeredBy: varchar('answered_by', { length: 255 }),
    answeredAt: timestamp('answered_at'),
    // aplicada | distinta (la ficha dice otra cosa) | no (no se guarda en la ficha)
    applied: varchar('applied', { length: 10 }),
    askedAt: timestamp('asked_at'),
    messageId: uuid('message_id').references(() => clientMessages.id, { onDelete: 'set null' }),
    questionnaireId: uuid('questionnaire_id').references(() => clientQuestionnaires.id, { onDelete: 'set null' }),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('client_questions_client_idx').on(table.tenantId, table.clientId, table.status),
    index('client_questions_message_idx').on(table.messageId),
    index('client_questions_questionnaire_idx').on(table.questionnaireId),
    // Como mucho una abierta (pendiente o enviada) por pregunta del banco y por dato de un módulo.
    uniqueIndex('client_questions_open_template_unique').on(table.clientId, table.templateId).where(sql`${table.templateId} IS NOT NULL AND ${table.status} IN ('pendiente', 'enviada')`),
    uniqueIndex('client_questions_open_source_unique').on(table.clientId, table.sourceKey).where(sql`${table.sourceKey} IS NOT NULL AND ${table.status} IN ('pendiente', 'enviada')`),
    check('client_questions_origin_check', sql`${table.origin} IN ('banco', 'suelta', 'dato')`),
    check('client_questions_type_check', sql`${table.answerType} IN ('texto', 'lista', 'si_no', 'numero', 'direccion', 'fecha')`),
    check('client_questions_status_check', sql`${table.status} IN ('pendiente', 'enviada', 'respondida', 'no_aplica')`),
    check('client_questions_via_check', sql`${table.answeredVia} IS NULL OR ${table.answeredVia} IN ('correo', 'cuestionario', 'manual')`),
    check('client_questions_applied_check', sql`${table.applied} IS NULL OR ${table.applied} IN ('aplicada', 'distinta', 'no')`),
  ]
);
export type ClientQuestion = typeof clientQuestions.$inferSelect;

// Textos editables de los correos a clientes (asunto y cuerpo con huecos {cliente}, {preguntas}, {enlace}…).
// Sin fila, se usa el texto por defecto del código.
export const clientCommsTemplates = pgTable(
  'client_comms_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 40 }).notNull(),
    subject: varchar('subject', { length: 300 }).notNull(),
    body: text('body').notNull(),
    updatedBy: varchar('updated_by', { length: 255 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique('client_comms_templates_key_unique').on(table.tenantId, table.key)]
);
export type ClientCommsTemplate = typeof clientCommsTemplates.$inferSelect;

// Cola de trabajos: la reclama un trabajador (FOR UPDATE SKIP LOCKED), con latido, reintentos y concurrencia por tipo.
export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 60 }).notNull(),
    // proyecto | cliente | cuenta
    scopeType: varchar('scope_type', { length: 10 }).notNull().default('cuenta'),
    scopeId: varchar('scope_id', { length: 64 }),
    payload: jsonb('payload').notNull().default({}),
    priority: smallint('priority').notNull().default(5),
    runAt: timestamp('run_at').notNull().defaultNow(),
    // pendiente | en_curso | hecho | fallido | cancelado
    status: varchar('status', { length: 10 }).notNull().default('pendiente'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    lockedBy: varchar('locked_by', { length: 60 }),
    lockedAt: timestamp('locked_at'),
    heartbeatAt: timestamp('heartbeat_at'),
    timeoutS: integer('timeout_s').notNull().default(300),
    lastError: text('last_error'),
    result: jsonb('result'),
    dedupeKey: varchar('dedupe_key', { length: 200 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    finishedAt: timestamp('finished_at'),
  },
  (table) => [
    index('jobs_ready_idx').on(table.runAt, table.priority).where(sql`${table.status} = 'pendiente'`),
    index('jobs_running_idx').on(table.kind).where(sql`${table.status} = 'en_curso'`),
    index('jobs_tenant_kind_idx').on(table.tenantId, table.kind, table.createdAt),
    uniqueIndex('jobs_dedupe_open_unique').on(table.tenantId, table.dedupeKey).where(sql`${table.dedupeKey} IS NOT NULL AND ${table.status} IN ('pendiente', 'en_curso')`),
    check('jobs_status_check', sql`${table.status} IN ('pendiente', 'en_curso', 'hecho', 'fallido', 'cancelado')`),
    check('jobs_scope_check', sql`${table.scopeType} IN ('proyecto', 'cliente', 'cuenta')`),
  ]
);
export type Job = typeof jobs.$inferSelect;

// Procesos periódicos: cada fila genera un trabajo cuando vence (generaliza est_process_runs).
export const jobSchedules = pgTable(
  'job_schedules',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    processKey: varchar('process_key', { length: 60 }).notNull(),
    scopeType: varchar('scope_type', { length: 10 }).notNull().default('cuenta'),
    // '' = toda la cuenta.
    scopeId: varchar('scope_id', { length: 64 }).notNull().default(''),
    everyMinutes: integer('every_minutes').notNull(),
    nextRunAt: timestamp('next_run_at').notNull().defaultNow(),
    lastRunAt: timestamp('last_run_at'),
    lastStatus: varchar('last_status', { length: 10 }),
    lastError: text('last_error'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    enabled: boolean('enabled').notNull().default(true),
    pausedUntil: timestamp('paused_until'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.processKey, table.scopeId] }),
    index('job_schedules_due_idx').on(table.nextRunAt).where(sql`${table.enabled}`),
  ]
);
export type JobSchedule = typeof jobSchedules.$inferSelect;

// --- Search Console en detalle ----------------------------------------------------------------------------------------
export const gscProperties = pgTable(
  'gsc_properties',
  {
    id: serial('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientAssetId: uuid('client_asset_id').references(() => clientAssets.id, { onDelete: 'set null' }),
    siteUrl: varchar('site_url', { length: 300 }).notNull(),
    // dominio | prefijo | plataforma
    kind: varchar('kind', { length: 12 }).notNull(),
    firstDate: date('first_date', { mode: 'string' }),
    lastDate: date('last_date', { mode: 'string' }),
    // Cursor de la descarga: { backfillTo, truncatedDays: [...] }.
    syncState: jsonb('sync_state').notNull().default({}),
    // activa | error | inactiva
    status: varchar('status', { length: 10 }).notNull().default('activa'),
    lastError: text('last_error'),
    lastSyncAt: timestamp('last_sync_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [unique('gsc_properties_site_unique').on(table.tenantId, table.siteUrl), check('gsc_properties_kind_check', sql`${table.kind} IN ('dominio', 'prefijo', 'plataforma')`)]
);
export type GscProperty = typeof gscProperties.$inferSelect;

export const gscQueries = pgTable(
  'gsc_queries',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    propertyId: integer('property_id')
      .notNull()
      .references(() => gscProperties.id, { onDelete: 'cascade' }),
    query: text('query').notNull(),
    queryHash: varchar('query_hash', { length: 40 }).notNull(),
    branded: boolean('branded'),
    firstSeen: date('first_seen', { mode: 'string' }).notNull(),
  },
  (table) => [unique('gsc_queries_hash_unique').on(table.propertyId, table.queryHash)]
);

export const gscPages = pgTable(
  'gsc_pages',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    propertyId: integer('property_id')
      .notNull()
      .references(() => gscProperties.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    urlHash: varchar('url_hash', { length: 40 }).notNull(),
    firstSeen: date('first_seen', { mode: 'string' }).notNull(),
  },
  (table) => [unique('gsc_pages_hash_unique').on(table.propertyId, table.urlHash)]
);

// Lo último que dijo Google de cada página (inspección de URL, 1 ene 2027). Una fila por dirección, sin historia.
export const gscInspections = pgTable(
  'gsc_inspections',
  {
    propertyId: integer('property_id')
      .notNull()
      .references(() => gscProperties.id, { onDelete: 'cascade' }),
    urlHash: varchar('url_hash', { length: 40 }).notNull(),
    url: text('url').notNull(),
    // indexada | sin_rastrear | sin_indexar | noindex | robots | falso_404 | error | otra | redirige | otro
    reason: varchar('reason', { length: 20 }).notNull(),
    verdict: varchar('verdict', { length: 24 }),
    coverage: varchar('coverage', { length: 200 }),
    robots: varchar('robots', { length: 40 }),
    indexing: varchar('indexing', { length: 40 }),
    fetchState: varchar('fetch_state', { length: 40 }),
    googleCanonical: text('google_canonical'),
    userCanonical: text('user_canonical'),
    lastCrawl: date('last_crawl', { mode: 'string' }),
    // Resultados enriquecidos que Google ha leído: [{ tipo, errores, avisos }].
    rich: jsonb('rich').$type<{ tipo: string; errores: string[]; avisos: string[] }[]>(),
    badSince: timestamp('bad_since'),
    checkedAt: timestamp('checked_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ name: 'gsc_inspections_pk', columns: [table.propertyId, table.urlHash] })]
);
export type GscInspection = typeof gscInspections.$inferSelect;

// Detalle diario (tabla PARTICIONADA por mes en la migración 0060; aquí solo para tipos y consultas).
// device: 1 móvil, 2 ordenador, 3 tableta. searchType: 1 web, 2 imágenes, 3 vídeo, 4 news, 5 discover, 6 googleNews.
// pos_sum = posición × impresiones (para agregar bien: posición = pos_sum / impresiones).
export const gscDaily = pgTable(
  'gsc_daily',
  {
    propertyId: integer('property_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    searchType: smallint('search_type').notNull(),
    device: smallint('device').notNull(),
    queryId: bigint('query_id', { mode: 'number' }).notNull(),
    pageId: bigint('page_id', { mode: 'number' }).notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    posSum: doublePrecision('pos_sum').notNull(),
  },
  (table) => [primaryKey({ columns: [table.propertyId, table.date, table.searchType, table.device, table.queryId, table.pageId] })]
);

// Totales del día sin dimensiones (para saber cuántos clics son de consultas anónimas).
export const gscDailyTotals = pgTable(
  'gsc_daily_totals',
  {
    propertyId: integer('property_id')
      .notNull()
      .references(() => gscProperties.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    searchType: smallint('search_type').notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    posSum: doublePrecision('pos_sum').notNull(),
    // Suma de las filas con consulta: la diferencia con el total son las anónimas.
    queryClicks: integer('query_clicks').notNull().default(0),
    truncated: boolean('truncated').notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.propertyId, table.date, table.searchType] })]
);

export const gscDailyCountry = pgTable(
  'gsc_daily_country',
  {
    propertyId: integer('property_id')
      .notNull()
      .references(() => gscProperties.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    country: varchar('country', { length: 3 }).notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    posSum: doublePrecision('pos_sum').notNull(),
  },
  (table) => [primaryKey({ columns: [table.propertyId, table.date, table.country] })]
);

// Resumen mensual consulta × página (para siempre; el detalle diario se guarda 24 meses).
export const gscMonthly = pgTable(
  'gsc_monthly',
  {
    propertyId: integer('property_id')
      .notNull()
      .references(() => gscProperties.id, { onDelete: 'cascade' }),
    month: date('month', { mode: 'string' }).notNull(),
    queryId: bigint('query_id', { mode: 'number' }).notNull(),
    pageId: bigint('page_id', { mode: 'number' }).notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    posSum: doublePrecision('pos_sum').notNull(),
  },
  (table) => [primaryKey({ columns: [table.propertyId, table.month, table.queryId, table.pageId] }), index('gsc_monthly_page_idx').on(table.propertyId, table.pageId)]
);

// --- Rastreador -------------------------------------------------------------------------------------------------------
export const crawlRuns = pgTable(
  'crawl_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    // propio | competidor
    target: varchar('target', { length: 12 }).notNull().default('propio'),
    rootUrl: text('root_url').notNull(),
    // pendiente | en_curso | hecho | error
    status: varchar('status', { length: 10 }).notNull().default('pendiente'),
    maxPages: integer('max_pages').notNull().default(500),
    pagesDone: integer('pages_done').notNull().default(0),
    robotsTxt: text('robots_txt'),
    sitemaps: text('sitemaps').array(),
    // Frontera pendiente mientras dura (la vacía el trabajador).
    state: jsonb('state').notNull().default({}),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    error: text('error'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('crawl_runs_project_idx').on(table.projectId, table.target, table.createdAt),
    check('crawl_runs_target_check', sql`${table.target} IN ('propio', 'competidor')`),
    check('crawl_runs_status_check', sql`${table.status} IN ('pendiente', 'en_curso', 'hecho', 'error')`),
  ]
);
export type CrawlRun = typeof crawlRuns.$inferSelect;

export const crawlPages = pgTable(
  'crawl_pages',
  {
    runId: uuid('run_id')
      .notNull()
      .references(() => crawlRuns.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    urlHash: varchar('url_hash', { length: 40 }).notNull(),
    statusCode: integer('status_code'),
    redirectTo: text('redirect_to'),
    contentType: varchar('content_type', { length: 120 }),
    title: text('title'),
    metaDescription: text('meta_description'),
    h1: text('h1').array(),
    headings: jsonb('headings'),
    canonical: text('canonical'),
    robotsMeta: varchar('robots_meta', { length: 200 }),
    xRobots: varchar('x_robots', { length: 200 }),
    lang: varchar('lang', { length: 20 }),
    hreflang: jsonb('hreflang'),
    wordCount: integer('word_count'),
    contentHash: varchar('content_hash', { length: 40 }),
    simhash: varchar('simhash', { length: 16 }),
    linksInternal: integer('links_internal'),
    linksExternal: integer('links_external'),
    depth: integer('depth'),
    inSitemap: boolean('in_sitemap').notNull().default(false),
    jsonld: jsonb('jsonld'),
    schemaTypes: text('schema_types').array(),
    imagesWithoutAlt: integer('images_without_alt'),
    // Hechos acotados (0067): { ext: enlaces a otras webs (≤ 100), res: CSS y JS que carga (≤ 40) }.
    facts: jsonb('facts').$type<{ ext?: string[]; res?: string[]; gen?: string; sig?: string[] }>(),
    bytes: integer('bytes'),
    fetchMs: integer('fetch_ms'),
    error: text('error'),
    fetchedAt: timestamp('fetched_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.runId, table.urlHash] })]
);
export type CrawlPage = typeof crawlPages.$inferSelect;

export const crawlLinks = pgTable(
  'crawl_links',
  {
    runId: uuid('run_id')
      .notNull()
      .references(() => crawlRuns.id, { onDelete: 'cascade' }),
    fromHash: varchar('from_hash', { length: 40 }).notNull(),
    toHash: varchar('to_hash', { length: 40 }).notNull(),
    anchor: varchar('anchor', { length: 200 }),
    nofollow: boolean('nofollow').notNull().default(false),
  },
  (table) => [index('crawl_links_to_idx').on(table.runId, table.toHash), index('crawl_links_from_idx').on(table.runId, table.fromHash)]
);

// --- Hallazgos tipados ------------------------------------------------------------------------------------------------
export const findings = pgTable(
  'findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 60 }).notNull(),
    ruleVersion: integer('rule_version').notNull().default(1),
    // info | aviso | importante | critico
    severity: varchar('severity', { length: 10 }).notNull(),
    // abierto | resuelto | descartado | aceptado
    status: varchar('status', { length: 10 }).notNull().default('abierto'),
    dedupeKey: varchar('dedupe_key', { length: 300 }).notNull(),
    url: text('url'),
    query: text('query'),
    metric: varchar('metric', { length: 40 }),
    value: doublePrecision('value'),
    evidence: jsonb('evidence').notNull().default({}),
    source: varchar('source', { length: 80 }).notNull(),
    requestId: uuid('request_id'),
    firstSeen: timestamp('first_seen').notNull().defaultNow(),
    lastSeen: timestamp('last_seen').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at'),
    dismissedBy: varchar('dismissed_by', { length: 255 }),
    dismissReason: text('dismiss_reason'),
  },
  (table) => [
    unique('findings_dedupe_unique').on(table.projectId, table.dedupeKey),
    index('findings_project_status_idx').on(table.projectId, table.status, table.severity),
    index('findings_project_kind_idx').on(table.projectId, table.kind),
    index('findings_project_url_idx').on(table.projectId, table.url),
    check('findings_severity_check', sql`${table.severity} IN ('info', 'aviso', 'importante', 'critico')`),
    check('findings_status_check', sql`${table.status} IN ('abierto', 'resuelto', 'descartado', 'aceptado')`),
  ]
);
export type Finding = typeof findings.$inferSelect;

// =====================================================================================================================
// HITO 1 SEO (23 nov 2026, migración 0061; docs/DISENO-TECNICO-HITO1.md, aprobado por Enric con la revisión del §9).
// =====================================================================================================================

// Núcleo: registro de intervenciones. Cada trabajo hecho (encargo) con su técnica y su hipótesis (qué métrica, en qué
// dirección, en cuánto tiempo), escrito al aprobarlo: es el dato que no se puede recuperar después. Lo escriben SEO
// (plan de mejora), Estrategia (propuestas aprobadas) y, después, Ads; la fecha de «hecho» la pone el núcleo
// preguntando a la fuente de trabajo. Sirve para medir qué técnicas funcionan, por tipo de negocio.
export type InterventionHypothesis = {
  metric?: string;
  direction?: 'sube' | 'baja';
  magnitudePct?: number;
  windowDays?: number;
  /** Cómo y cuándo se comprobará (SEO parte 1, 26 nov 2026): primero que está hecho (nueva auditoría o velocidad) y luego el efecto en Search Console. */
  verify?: { check: 'reauditoria' | 'velocidad' | 'gsc'; checkAfterDays: number; how: string };
};
export const interventions = pgTable(
  'interventions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    // seo | ads | web | otro
    domain: varchar('domain', { length: 20 }).notNull(),
    // Clave de la taxonomía (lib/core/techniques.ts) y su versión.
    technique: varchar('technique', { length: 40 }).notNull(),
    taxonomyVersion: smallint('taxonomy_version').notNull().default(1),
    // Copia del tipo de negocio al registrarla (la ficha puede cambiar).
    businessType: varchar('business_type', { length: 60 }),
    urls: text('urls').array().notNull().default(sql`'{}'::text[]`),
    queries: text('queries').array().notNull().default(sql`'{}'::text[]`),
    hypothesis: jsonb('hypothesis').$type<InterventionHypothesis>().notNull().default({}),
    // Quién la registra y con qué id propio (p. ej. «seo.plan» + id de la propuesta, «estrategia» + id de la sugerencia).
    source: varchar('source', { length: 40 }).notNull(),
    sourceRef: varchar('source_ref', { length: 60 }).notNull(),
    // El encargo (id de la fuente de trabajo). Null = hecho sin encargo (p. ej. el propio cliente).
    requestRef: varchar('request_ref', { length: 60 }),
    // prevista | hecha | cancelada
    status: varchar('status', { length: 12 }).notNull().default('prevista'),
    doneAt: timestamp('done_at'),
    // Resultado medido (I+D fase B). Se deja preparado para no migrar otra vez.
    outcome: jsonb('outcome').$type<Record<string, unknown>>(),
    measuredAt: timestamp('measured_at'),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('interventions_source_unique').on(table.tenantId, table.source, table.sourceRef),
    index('interventions_request_idx').on(table.tenantId, table.requestRef),
    index('interventions_technique_idx').on(table.tenantId, table.domain, table.technique, table.doneAt),
    index('interventions_client_idx').on(table.clientId, table.doneAt),
    check('interventions_domain_check', sql`${table.domain} IN ('seo', 'ads', 'web', 'otro')`),
    check('interventions_status_check', sql`${table.status} IN ('prevista', 'hecha', 'cancelada')`),
  ]
);
export type Intervention = typeof interventions.$inferSelect;

// Base de conocimiento (núcleo): bitácora de I+D. Lo publicado por fuentes oficiales (Google Search Central, panel de
// incidencias…), leído sin IA. Las core updates avisan al momento; una vez por semana se resume y, si merece la pena,
// se propone una entrada de la base (que solo publica Enric). Ads tendrá sus fuentes aquí (domain).
export const kbFeedItems = pgTable(
  'kb_feed_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    domain: varchar('domain', { length: 20 }).notNull(),
    sourceKey: varchar('source_key', { length: 40 }).notNull(),
    // Huella del elemento en su fuente (id, guid o hash de url+título): no se repite.
    hash: varchar('hash', { length: 64 }).notNull(),
    url: text('url'),
    title: varchar('title', { length: 500 }).notNull(),
    summary: text('summary'),
    publishedAt: timestamp('published_at'),
    // core_update | incidencia | documentacion | novedad
    kind: varchar('kind', { length: 20 }).notNull().default('novedad'),
    // Para una incidencia o core update: cuándo empieza y termina (si la fuente lo dice).
    startsAt: timestamp('starts_at'),
    endsAt: timestamp('ends_at'),
    notifiedAt: timestamp('notified_at'),
    digestWeek: date('digest_week'),
    articleId: uuid('article_id').references(() => kbArticles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('kb_feed_items_unique').on(table.tenantId, table.sourceKey, table.hash),
    index('kb_feed_items_recent_idx').on(table.tenantId, table.domain, table.publishedAt),
    check('kb_feed_items_kind_check', sql`${table.kind} IN ('core_update', 'incidencia', 'documentacion', 'novedad')`),
  ]
);
export type KbFeedItem = typeof kbFeedItems.$inferSelect;

// SEO: expediente provisional del proyecto. Cada dato con origen, confianza y estado: el sistema lo recoge solo y una
// persona confirma. Lo confirmado que es del cliente (teléfono, dirección, tipo de negocio) se propone a la ficha del
// núcleo, nunca se sobrescribe solo.
export const seoDossierFacts = pgTable(
  'seo_dossier_facts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    field: varchar('field', { length: 40 }).notNull(),
    value: jsonb('value').notNull(),
    // ficha | web | places | wayback | gsc | busqueda | persona | ia | cliente (respuesta del cliente a las 3 preguntas, 0062)
    source: varchar('source', { length: 20 }).notNull(),
    sourceRef: text('source_ref'),
    confidence: smallint('confidence').notNull().default(50),
    // provisional | confirmado | descartado
    status: varchar('status', { length: 12 }).notNull().default('provisional'),
    decidedBy: varchar('decided_by', { length: 120 }),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_dossier_facts_unique').on(table.projectId, table.field, table.source),
    check('seo_dossier_facts_source_check', sql`${table.source} IN ('ficha', 'web', 'places', 'wayback', 'gsc', 'busqueda', 'persona', 'ia', 'cliente')`),
    check('seo_dossier_facts_status_check', sql`${table.status} IN ('provisional', 'confirmado', 'descartado')`),
    check('seo_dossier_facts_confidence_check', sql`${table.confidence} BETWEEN 0 AND 100`),
  ]
);
export type SeoDossierFact = typeof seoDossierFacts.$inferSelect;

// SEO: plan de mejora del proyecto. Propuestas hechas por reglas a partir de los hallazgos abiertos (agrupadas por
// técnica, con horas y prioridad por impacto en Search Console). Al aprobarse, se convierten en encargo con el contrato
// del núcleo y se registra su intervención. «plan_key» evita duplicar al volver a generar el plan.
export const seoPlanItems = pgTable(
  'seo_plan_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    planKey: varchar('plan_key', { length: 120 }).notNull(),
    title: varchar('title', { length: 300 }).notNull(),
    description: text('description').notNull(),
    technique: varchar('technique', { length: 40 }).notNull(),
    findingIds: uuid('finding_ids').array().notNull().default(sql`'{}'::uuid[]`),
    urls: text('urls').array().notNull().default(sql`'{}'::text[]`),
    // 1 (alta) a 3 (baja)
    priority: smallint('priority').notNull().default(2),
    score: doublePrecision('score').notNull().default(0),
    estHours: decimal('est_hours', { precision: 5, scale: 1 }).notNull(),
    hypothesis: jsonb('hypothesis').$type<InterventionHypothesis>().notNull().default({}),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    // pendiente | aprobada | descartada | hecha | caducada
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    requestRef: varchar('request_ref', { length: 60 }),
    requestUrl: text('request_url'),
    requestError: text('request_error'),
    decidedBy: varchar('decided_by', { length: 120 }),
    decidedAt: timestamp('decided_at'),
    rejectNote: text('reject_note'),
    // reglas | ia | persona
    origin: varchar('origin', { length: 10 }).notNull().default('reglas'),
    // Estrategia por ciclos (migración 0078): de qué ciclo y línea sale (null = cola reactiva por reglas).
    cycleId: uuid('cycle_id'),
    cycleLineId: uuid('cycle_line_id'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_plan_items_key_unique').on(table.projectId, table.planKey),
    index('seo_plan_items_project_idx').on(table.projectId, table.status, table.priority),
    check('seo_plan_items_status_check', sql`${table.status} IN ('pendiente', 'aprobada', 'descartada', 'hecha', 'caducada')`),
    check('seo_plan_items_priority_check', sql`${table.priority} BETWEEN 1 AND 3`),
    check('seo_plan_items_origin_check', sql`${table.origin} IN ('reglas', 'ia', 'persona')`),
  ]
);
export type SeoPlanItem = typeof seoPlanItems.$inferSelect;

// SEO: reseñas de la ficha de Google del cliente (es del cliente, no del proyecto: varios proyectos comparten ficha).
// El borrador de respuesta siempre se aprueba antes de publicarse.
// Gasto en datos de pago por proyecto (SEO parte 0, 26 nov 2026; migración 0065): tope mensual por proyecto.
export const seoDataSpend = pgTable(
  'seo_data_spend',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 30 }).notNull(),
    operation: varchar('operation', { length: 60 }).notNull(),
    costUsd: decimal('cost_usd', { precision: 10, scale: 4 }).notNull().default('0'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('seo_data_spend_project_idx').on(table.projectId, table.createdAt)]
);

// Mediciones de velocidad por página (26 nov 2026; migración 0066): datos reales (CrUX) y laboratorio (Lighthouse).
export const seoSpeedChecks = pgTable(
  'seo_speed_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    runId: uuid('run_id').notNull(),
    url: text('url').notNull(),
    kind: varchar('kind', { length: 12 }).notNull(),
    scope: varchar('scope', { length: 10 }),
    category: varchar('category', { length: 10 }),
    score: integer('score'),
    lcpMs: integer('lcp_ms'),
    inpMs: integer('inp_ms'),
    cls: real('cls'),
    fcpMs: integer('fcp_ms'),
    tbtMs: integer('tbt_ms'),
    siMs: integer('si_ms'),
    data: jsonb('data').notNull().default({}),
    measuredAt: timestamp('measured_at').notNull().defaultNow(),
  },
  (table) => [index('seo_speed_checks_project_idx').on(table.projectId, table.measuredAt), check('seo_speed_checks_kind_check', sql`${table.kind} IN ('campo', 'laboratorio')`)]
);
export type SeoSpeedCheck = typeof seoSpeedChecks.$inferSelect;

// Posiciones (SEO parte 4, 26 nov 2026; migración 0069): búsquedas que se siguen y su posición real cada semana.
export const seoRankKeywords = pgTable(
  'seo_rank_keywords',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    keyword: varchar('keyword', { length: 150 }).notNull(),
    keywordKey: varchar('keyword_key', { length: 150 }).notNull(),
    // gsc | servicio_zona | marca | manual
    origin: varchar('origin', { length: 16 }).notNull(),
    language: varchar('language', { length: 5 }).notNull().default('es'),
    device: varchar('device', { length: 8 }).notNull().default('mobile'),
    // activa | pausada | quitada (quitada: no se vuelve a proponer)
    status: varchar('status', { length: 10 }).notNull().default('activa'),
    impressions: integer('impressions'),
    volume: integer('volume'),
    volumeAt: timestamp('volume_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('seo_rank_keywords_unique').on(table.projectId, table.keywordKey, table.device),
    check('seo_rank_keywords_origin_check', sql`${table.origin} IN ('gsc', 'servicio_zona', 'marca', 'manual')`),
    check('seo_rank_keywords_status_check', sql`${table.status} IN ('activa', 'pausada', 'quitada')`),
    check('seo_rank_keywords_device_check', sql`${table.device} IN ('mobile', 'desktop')`),
  ]
);
export type SeoRankKeyword = typeof seoRankKeywords.$inferSelect;

export const seoRankChecks = pgTable(
  'seo_rank_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    keywordId: uuid('keyword_id')
      .notNull()
      .references(() => seoRankKeywords.id, { onDelete: 'cascade' }),
    runId: uuid('run_id').notNull(),
    taskId: varchar('task_id', { length: 64 }),
    // pendiente (aún sin enviar) | enviada | hecha | fallida | caducada
    status: varchar('status', { length: 10 }).notNull().default('pendiente'),
    locationName: varchar('location_name', { length: 120 }),
    language: varchar('language', { length: 5 }),
    device: varchar('device', { length: 8 }),
    position: integer('position'),
    url: text('url'),
    clientUrls: text('client_urls').array(),
    localPack: boolean('local_pack'),
    localRank: integer('local_rank'),
    aio: boolean('aio'),
    aioCites: boolean('aio_cites'),
    features: text('features').array(),
    top10: text('top10').array(),
    // URLs del top 10 (0073, parte 7): validar grupos por URL y el tipo de página.
    top10Urls: text('top10_urls').array(),
    costUsd: decimal('cost_usd', { precision: 10, scale: 5 }),
    error: text('error'),
    postedAt: timestamp('posted_at'),
    checkedAt: timestamp('checked_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('seo_rank_checks_unique').on(table.keywordId, table.runId),
    index('seo_rank_checks_project_idx').on(table.projectId, table.checkedAt),
    index('seo_rank_checks_open_idx').on(table.status).where(sql`${table.status} IN ('pendiente', 'enviada')`),
    check('seo_rank_checks_status_check', sql`${table.status} IN ('pendiente', 'enviada', 'hecha', 'fallida', 'caducada')`),
  ]
);
export type SeoRankCheck = typeof seoRankChecks.$inferSelect;

// Local (SEO parte 5a, 26 nov 2026; migración 0070): fichas de Google del cliente y de sus competidores, POR CLIENTE, y
// sus fotos periódicas (DataForSEO my_business_info: se pueden guardar; Google Places solo permite guardar el place_id).
export const seoLocalPlaces = pgTable(
  'seo_local_places',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    // cliente | competidor
    role: varchar('role', { length: 12 }).notNull(),
    clientCompetitorId: uuid('client_competitor_id').references(() => clientCompetitors.id, { onDelete: 'set null' }),
    cid: varchar('cid', { length: 40 }).notNull(),
    placeId: varchar('place_id', { length: 120 }),
    title: varchar('title', { length: 255 }).notNull(),
    // propuesta | confirmada | descartada
    status: varchar('status', { length: 12 }).notNull().default('propuesta'),
    // Lo confirmado (nombre, categoría, teléfono, web, horario): los cambios se comparan con esto, no con la foto anterior.
    baseline: jsonb('baseline').$type<Record<string, unknown>>(),
    decidedBy: varchar('decided_by', { length: 120 }),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('seo_local_places_unique').on(table.clientId, table.cid),
    check('seo_local_places_role_check', sql`${table.role} IN ('cliente', 'competidor')`),
    check('seo_local_places_status_check', sql`${table.status} IN ('propuesta', 'confirmada', 'descartada')`),
  ]
);
export type SeoLocalPlace = typeof seoLocalPlaces.$inferSelect;

export const seoLocalSnapshots = pgTable(
  'seo_local_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    placeRowId: uuid('place_row_id')
      .notNull()
      .references(() => seoLocalPlaces.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }),
    category: varchar('category', { length: 160 }),
    additionalCategories: text('additional_categories').array(),
    phone: varchar('phone', { length: 40 }),
    domain: varchar('domain', { length: 255 }),
    status: varchar('status', { length: 20 }),
    rating: real('rating'),
    votes: integer('votes'),
    distribution: jsonb('distribution'),
    hours: jsonb('hours').$type<Record<string, string>>(),
    isClaimed: boolean('is_claimed'),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    costUsd: decimal('cost_usd', { precision: 10, scale: 5 }),
    takenAt: timestamp('taken_at').notNull().defaultNow(),
  },
  (table) => [index('seo_local_snapshots_place_idx').on(table.placeRowId, table.takenAt)]
);
export type SeoLocalSnapshot = typeof seoLocalSnapshots.$inferSelect;

// Geo-grid (SEO parte 5b, 27 nov 2026; migración 0071): una ejecución por búsqueda y una fila por punto de la cuadrícula.
export const seoGeogridRuns = pgTable(
  'seo_geogrid_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    placeRowId: uuid('place_row_id')
      .notNull()
      .references(() => seoLocalPlaces.id, { onDelete: 'cascade' }),
    batchId: uuid('batch_id').notNull(),
    keyword: varchar('keyword', { length: 150 }).notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    stepKm: real('step_km').notNull(),
    zoom: integer('zoom').notNull(),
    size: integer('size').notNull().default(5),
    language: varchar('language', { length: 5 }).notNull().default('es'),
    summary: jsonb('summary').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('seo_geogrid_runs_project_idx').on(table.projectId, table.createdAt)]
);
export type SeoGeogridRun = typeof seoGeogridRuns.$inferSelect;

export const seoGeogridPoints = pgTable(
  'seo_geogrid_points',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    runId: uuid('run_id')
      .notNull()
      .references(() => seoGeogridRuns.id, { onDelete: 'cascade' }),
    row: integer('row').notNull(),
    col: integer('col').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    taskId: varchar('task_id', { length: 64 }),
    status: varchar('status', { length: 10 }).notNull().default('pendiente'),
    rank: integer('rank'),
    // Los 20 primeros: { r: puesto, c: cid, t: título, d: dominio, v: nota, n: reseñas, k: categoría }
    results: jsonb('results').$type<{ r: number; c: string | null; t: string; d: string | null; v: number | null; n: number | null; k: string | null }[]>(),
    costUsd: decimal('cost_usd', { precision: 10, scale: 5 }),
    error: text('error'),
    postedAt: timestamp('posted_at'),
    checkedAt: timestamp('checked_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('seo_geogrid_points_unique').on(table.runId, table.row, table.col),
    index('seo_geogrid_points_open_idx').on(table.status).where(sql`${table.status} IN ('pendiente', 'enviada')`),
    check('seo_geogrid_points_status_check', sql`${table.status} IN ('pendiente', 'enviada', 'hecha', 'fallida', 'caducada')`),
  ]
);
export type SeoGeogridPoint = typeof seoGeogridPoints.$inferSelect;

// SEO parte 6, tanda 6b (0072): registro de cambios de la web y páginas de dinero (docs/DISENO-SEO-TECNICO-2BC.md).
/** Foto estructurada de una página (vigilancia de dinero). */
export type MoneySnap = { status: number; title: string | null; h1: string | null; canonical: string | null; indexable: boolean; words: number; simhash: string | null; at: string };
export const seoChangeLog = pgTable(
  'seo_change_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    urlHash: varchar('url_hash', { length: 40 }).notNull(),
    // title | meta_description | h1 | canonical | indexable | status | content | schema | url_new | url_gone | host | tech
    field: varchar('field', { length: 30 }).notNull(),
    before: text('before'),
    after: text('after'),
    extra: jsonb('extra').$type<Record<string, unknown>>(),
    // rastreo | dinero
    source: varchar('source', { length: 10 }).notNull(),
    // id del rastreo o «dinero:<id del trabajo>»: un reintento no duplica.
    batch: varchar('batch', { length: 64 }).notNull(),
    prevObservedAt: timestamp('prev_observed_at'),
    detectedAt: timestamp('detected_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('seo_change_log_unique').on(table.projectId, table.batch, table.urlHash, table.field),
    index('seo_change_log_project_idx').on(table.projectId, table.detectedAt.desc()),
    index('seo_change_log_url_idx').on(table.projectId, table.urlHash, table.detectedAt),
    check('seo_change_log_source_check', sql`${table.source} IN ('rastreo', 'dinero')`),
  ]
);
export type SeoChangeLog = typeof seoChangeLog.$inferSelect;

export const seoMoneyPages = pgTable(
  'seo_money_pages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    urlHash: varchar('url_hash', { length: 40 }).notNull(),
    // home | top | pinned | encargo (varios a la vez)
    reasons: text('reasons').array().notNull().default(sql`'{}'::text[]`),
    expiresAt: timestamp('expires_at'),
    outSince: timestamp('out_since'),
    active: boolean('active').notNull().default(true),
    baseline: jsonb('baseline').$type<MoneySnap>(),
    baselineVersion: integer('baseline_version').notNull().default(1),
    last: jsonb('last').$type<MoneySnap>(),
    stable: jsonb('stable').$type<MoneySnap>(),
    lastCheckedAt: timestamp('last_checked_at'),
    pendingKind: varchar('pending_kind', { length: 40 }),
    pendingSince: timestamp('pending_since'),
    failStreak: integer('fail_streak').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('seo_money_pages_unique').on(table.projectId, table.urlHash), index('seo_money_pages_active_idx').on(table.projectId, table.active)]
);
export type SeoMoneyPage = typeof seoMoneyPages.$inferSelect;

// SEO parte 7 (0073): demanda por búsqueda (volumen, intención por la SERP, ideas y su estado). docs/DISENO-SEO-DEMANDA.md.
export const seoDemand = pgTable(
  'seo_demand',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    keyword: varchar('keyword', { length: 200 }).notNull(),
    keywordKey: varchar('keyword_key', { length: 200 }).notNull(),
    language: varchar('language', { length: 5 }).notNull().default('es'),
    volume: integer('volume'),
    cpc: real('cpc'),
    competition: varchar('competition', { length: 10 }),
    monthly: jsonb('monthly').$type<{ month: string; volume: number }[]>(),
    volumeAt: timestamp('volume_at'),
    // mapa (búsqueda principal de un tema) | idea (ideas de palabras)
    origin: varchar('origin', { length: 10 }).notNull(),
    // auto | nueva | seguida | descartada
    status: varchar('status', { length: 12 }).notNull().default('auto'),
    seed: varchar('seed', { length: 200 }),
    topicKey: varchar('topic_key', { length: 80 }),
    rankKeywordId: uuid('rank_keyword_id').references(() => seoRankKeywords.id, { onDelete: 'set null' }),
    // local | transaccional | informacional | mixta
    intent: varchar('intent', { length: 15 }),
    // servicio | articulo | directorio | mixto
    pageType: varchar('page_type', { length: 15 }),
    top10Urls: text('top10_urls').array(),
    serpAt: timestamp('serp_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('seo_demand_unique').on(table.projectId, table.keywordKey, table.language),
    index('seo_demand_project_idx').on(table.projectId, table.origin, table.status),
    check('seo_demand_origin_check', sql`${table.origin} IN ('mapa', 'idea')`),
    check('seo_demand_status_check', sql`${table.status} IN ('auto', 'nueva', 'seguida', 'descartada')`),
  ]
);
export type SeoDemand = typeof seoDemand.$inferSelect;

// SEO parte 9a (0074): briefs de contenido con la SERP real (docs/DISENO-SEO-CONTENIDO.md).
export const seoBriefs = pgTable(
  'seo_briefs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    keyword: varchar('keyword', { length: 200 }).notNull(),
    topicKey: varchar('topic_key', { length: 80 }),
    targetUrl: text('target_url'),
    // preparando | borrador | listo | usado | fallido | archivado
    status: varchar('status', { length: 12 }).notNull().default('preparando'),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    publishedUrl: text('published_url'),
    // Borrador en WordPress (parte 9b, 27 nov 2026): id de la entrada y enlace de edición que construimos nosotros.
    wpPostId: integer('wp_post_id'),
    // Estrategia por ciclos (migración 0078): línea de la que sale este brief.
    cycleLineId: uuid('cycle_line_id'),
    wpEditUrl: text('wp_edit_url'),
    error: text('error'),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('seo_briefs_project_idx').on(table.projectId, table.status, table.createdAt),
    check('seo_briefs_status_check', sql`${table.status} IN ('preparando', 'borrador', 'listo', 'usado', 'fallido', 'archivado')`),
  ]
);
export type SeoBrief = typeof seoBriefs.$inferSelect;

export const seoReviews = pgTable(
  'seo_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    clientAssetId: uuid('client_asset_id')
      .notNull()
      .references(() => clientAssets.id, { onDelete: 'cascade' }),
    externalId: varchar('external_id', { length: 300 }).notNull(),
    author: varchar('author', { length: 200 }),
    rating: smallint('rating'),
    text: text('text'),
    publishedAt: timestamp('published_at'),
    replyText: text('reply_text'),
    replyAt: timestamp('reply_at'),
    draft: text('draft'),
    // sin_borrador | pendiente | aprobado | publicado | descartado
    draftStatus: varchar('draft_status', { length: 12 }).notNull().default('sin_borrador'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_reviews_unique').on(table.clientAssetId, table.externalId),
    index('seo_reviews_client_idx').on(table.clientId, table.publishedAt),
    check('seo_reviews_draft_check', sql`${table.draftStatus} IN ('sin_borrador', 'pendiente', 'aprobado', 'publicado', 'descartado')`),
    check('seo_reviews_rating_check', sql`${table.rating} IS NULL OR ${table.rating} BETWEEN 1 AND 5`),
  ]
);
export type SeoReview = typeof seoReviews.$inferSelect;

// =====================================================================================================================
// HITO 2 SEO (24 nov 2026, migración 0062; docs/DISENO-TECNICO-HITO2.md, aprobado por Enric): mapa de palabras.
// =====================================================================================================================

// Un tema del mapa de palabras de un proyecto: consultas que Google trata como lo mismo (comparten página) o que se
// parecen, con su URL (o null = hace falta una página nueva) y sus cifras de los últimos 90 días.
export const seoTopics = pgTable(
  'seo_topics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    // Identifica el mismo tema entre ejecuciones (hash de sus consultas principales o de su URL).
    topicKey: varchar('topic_key', { length: 80 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    // null = página nueva (nadie de la web lo cubre todavía)
    url: text('url'),
    // pagina (comparten URL en Search Console) | parecido (texto) | competencia (huecos)
    origin: varchar('origin', { length: 12 }).notNull(),
    // { clics, impresiones, posicion, ctr, tendenciaPct, volumen, consultas }
    metrics: jsonb('metrics').$type<Record<string, number | null>>().notNull().default({}),
    // activo | descartado
    status: varchar('status', { length: 12 }).notNull().default('activo'),
    namedBy: varchar('named_by', { length: 10 }).notNull().default('reglas'),
    runAt: timestamp('run_at').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_topics_key_unique').on(table.projectId, table.topicKey),
    index('seo_topics_project_idx').on(table.projectId, table.status),
    check('seo_topics_origin_check', sql`${table.origin} IN ('pagina', 'parecido', 'competencia')`),
    check('seo_topics_status_check', sql`${table.status} IN ('activo', 'descartado')`),
    check('seo_topics_named_check', sql`${table.namedBy} IN ('reglas', 'ia', 'persona')`),
  ]
);
export type SeoTopic = typeof seoTopics.$inferSelect;

export const seoTopicQueries = pgTable(
  'seo_topic_queries',
  {
    topicId: uuid('topic_id')
      .notNull()
      .references(() => seoTopics.id, { onDelete: 'cascade' }),
    queryHash: varchar('query_hash', { length: 40 }).notNull(),
    query: text('query').notNull(),
    // gsc | competencia | manual
    source: varchar('source', { length: 12 }).notNull().default('gsc'),
    clicks: integer('clicks').notNull().default(0),
    impressions: integer('impressions').notNull().default(0),
    position: doublePrecision('position'),
    volume: integer('volume'),
  },
  (table) => [
    primaryKey({ name: 'seo_topic_queries_pk', columns: [table.topicId, table.queryHash] }),
    check('seo_topic_queries_source_check', sql`${table.source} IN ('gsc', 'competencia', 'manual')`),
  ]
);

// Embeddings de textos cortos (consultas), guardados por texto y modelo: una consulta repetida entre proyectos o
// ejecuciones no se vuelve a pagar. Sin tenant: el vector de un texto público es el mismo para todos.
export const seoTextEmbeddings = pgTable(
  'seo_text_embeddings',
  {
    textHash: varchar('text_hash', { length: 40 }).notNull(),
    model: varchar('model', { length: 80 }).notNull(),
    embedding: vector('embedding', { dimensions: 1536 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ name: 'seo_text_embeddings_pk', columns: [table.textHash, table.model] })]
);


// ---------------------------------------------------------------------------
// Cierre del módulo SEO (27 nov 2026; docs/DISENO-SEO-CIERRE.md con la auditoría Opus). Migración 0075, aditiva.
// ---------------------------------------------------------------------------

// Núcleo · conexiones de un cliente con herramientas externas (WordPress para borradores, GoHighLevel para leads). El
// secreto va cifrado (lib/ai/encryption.ts) y nunca vuelve al navegador. Se borra en cascada con el cliente.
export const clientConnections = pgTable(
  'client_connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    // wordpress | gohighlevel
    kind: varchar('kind', { length: 20 }).notNull(),
    baseUrl: text('base_url'),
    externalId: varchar('external_id', { length: 120 }),
    username: varchar('username', { length: 120 }),
    secretEncrypted: text('secret_encrypted').notNull(),
    secretIv: varchar('secret_iv', { length: 64 }).notNull(),
    // ok | error
    status: varchar('status', { length: 10 }).notNull().default('ok'),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
    lastOkAt: timestamp('last_ok_at'),
    lastError: text('last_error'),
    lastSyncAt: timestamp('last_sync_at'),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('client_connections_unique').on(table.tenantId, table.clientId, table.kind),
    check('client_connections_kind_check', sql`${table.kind} IN ('wordpress', 'gohighlevel')`),
    check('client_connections_status_check', sql`${table.status} IN ('ok', 'error')`),
  ]
);
export type ClientConnection = typeof clientConnections.$inferSelect;

// Núcleo · leads de un cliente (envíos de formularios). Solo lo necesario para medir: ni nombre, ni correo, ni teléfono, ni
// id del contacto (RGPD, auditoría del 27 nov); URL sin parámetros y los utm_* aparte. Retención 25 meses.
export const clientLeads = pgTable(
  'client_leads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 20 }).notNull(),
    externalId: varchar('external_id', { length: 100 }).notNull(),
    formId: varchar('form_id', { length: 100 }),
    formName: varchar('form_name', { length: 200 }),
    pageUrl: varchar('page_url', { length: 500 }),
    referrer: varchar('referrer', { length: 500 }),
    // organico | pago | directo | social | referido | otros
    channel: varchar('channel', { length: 10 }).notNull().default('otros'),
    utm: jsonb('utm').$type<Record<string, string>>().notNull().default({}),
    hasGclid: boolean('has_gclid').notNull().default(false),
    submittedAt: timestamp('submitted_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('client_leads_unique').on(table.tenantId, table.provider, table.externalId),
    index('client_leads_client_idx').on(table.clientId, table.submittedAt),
  ]
);
export type ClientLead = typeof clientLeads.$inferSelect;

// SEO · panel de IA mensual: preguntas que se hacen a los asistentes (15 como máximo por proyecto).
export const seoAiQuestions = pgTable(
  'seo_ai_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    question: varchar('question', { length: 300 }).notNull(),
    questionKey: varchar('question_key', { length: 150 }).notNull(),
    // plantilla | manual
    origin: varchar('origin', { length: 10 }).notNull(),
    // propuesta | activa | quitada
    status: varchar('status', { length: 10 }).notNull().default('propuesta'),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_ai_questions_unique').on(table.projectId, table.questionKey),
    check('seo_ai_questions_status_check', sql`${table.status} IN ('propuesta', 'activa', 'quitada')`),
  ]
);

// SEO · panel de IA: una fila por pregunta, mes, muestra (1-3) y asistente. Clave única = un reintento no paga dos veces.
export const seoAiChecks = pgTable(
  'seo_ai_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => seoAiQuestions.id, { onDelete: 'cascade' }),
    runMonth: date('run_month').notNull(),
    sample: smallint('sample').notNull().default(1),
    assistant: varchar('assistant', { length: 12 }).notNull(),
    // pendiente | enviando | hecha | fallida
    status: varchar('status', { length: 10 }).notNull().default('pendiente'),
    clientCited: boolean('client_cited'),
    clientNamed: boolean('client_named'),
    competitors: jsonb('competitors').$type<{ domain: string; name: string; cited: boolean; named: boolean }[]>().notNull().default([]),
    sources: jsonb('sources').$type<string[]>().notNull().default([]),
    excerpt: varchar('excerpt', { length: 700 }),
    costUsd: decimal('cost_usd', { precision: 8, scale: 4 }),
    error: text('error'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_ai_checks_unique').on(table.questionId, table.runMonth, table.sample, table.assistant),
    index('seo_ai_checks_project_idx').on(table.projectId, table.runMonth),
    check('seo_ai_checks_status_check', sql`${table.status} IN ('pendiente', 'enviando', 'hecha', 'fallida')`),
    check('seo_ai_checks_assistant_check', sql`${table.assistant} IN ('chatgpt', 'gemini', 'google_ai', 'perplexity')`),
  ]
);
export type SeoAiCheck = typeof seoAiChecks.$inferSelect;

// SEO · webs que pueden enlazar al cliente (2 ene 2027). Brain prepara el mensaje y comprueba; lo envía una persona. No se guardan
// nombres ni correos: solo su página de contacto.
export const seoLinkTargets = pgTable(
  'seo_link_targets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    domain: varchar('domain', { length: 200 }).notNull(),
    // mano | competencia | ia
    origin: varchar('origin', { length: 12 }).notNull(),
    theirUrl: text('their_url').notNull(),
    ourUrl: text('our_url'),
    reason: text('reason'),
    note: text('note'),
    // mirando | lista | enviada | conseguida | perdida | descartada
    status: varchar('status', { length: 12 }).notNull().default('mirando'),
    draft: jsonb('draft').$type<{ asunto: string; texto: string; ca?: boolean }>(),
    contactUrl: text('contact_url'),
    sentAt: timestamp('sent_at'),
    remindedAt: timestamp('reminded_at'),
    foundUrl: text('found_url'),
    nofollow: boolean('nofollow'),
    checkedAt: timestamp('checked_at'),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_link_targets_unique').on(table.projectId, table.domain),
    index('seo_link_targets_status_idx').on(table.tenantId, table.status, table.checkedAt),
    check('seo_link_targets_origin_check', sql`${table.origin} IN ('mano', 'competencia', 'ia')`),
    check('seo_link_targets_status_check', sql`${table.status} IN ('mirando', 'lista', 'enviada', 'conseguida', 'perdida', 'descartada')`),
  ]
);
export type SeoLinkTarget = typeof seoLinkTargets.$inferSelect;

// SEO · Autoridad: foto mensual de enlaces del cliente y de su competencia confirmada; los huecos van en la fila del cliente.
export const seoLinkSnapshots = pgTable(
  'seo_link_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    domain: varchar('domain', { length: 255 }).notNull(),
    isClient: boolean('is_client').notNull().default(false),
    month: date('month').notNull(),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
    gap: jsonb('gap').$type<{ domain: string; rank: number | null; linksTo: string[] }[]>().notNull().default([]),
    newLost: jsonb('new_lost').$type<{ month: string; newDomains: number; lostDomains: number }[]>().notNull().default([]),
    costUsd: decimal('cost_usd', { precision: 8, scale: 4 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [unique('seo_link_snapshots_unique').on(table.projectId, table.domain, table.month)]
);
export type SeoLinkSnapshot = typeof seoLinkSnapshots.$inferSelect;


// Núcleo · uso de las pantallas (plan de UX del SEO v2, fase 0, 27 nov 2026; migración 0077, aditiva). Solo qué vista se
// abre, quién y de qué proyecto: la línea base para saber si el rediseño funciona. Retención 180 días.
export const appUsageEvents = pgTable(
  'app_usage_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id'),
    area: varchar('area', { length: 30 }).notNull(),
    view: varchar('view', { length: 40 }).notNull(),
    scopeId: uuid('scope_id'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('app_usage_events_idx').on(table.tenantId, table.area, table.createdAt)]
);


// ---------------------------------------------------------------------------
// SEO · Estrategias por ciclos (docs/PLAN-SEO-CICLOS.md, aprobado por Enric el 27 nov 2026, con la auditoría Opus §11).
// Migración 0078, aditiva. Cliente → Proyecto → Ciclos (uno activo) → Líneas del catálogo → Huecos (calendario semanal).
// ---------------------------------------------------------------------------
export const seoCycles = pgTable(
  'seo_cycles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    // cimientos | estrategia
    kind: varchar('kind', { length: 12 }).notNull().default('estrategia'),
    name: varchar('name', { length: 160 }).notNull(),
    periodMonths: smallint('period_months').notNull().default(3),
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    endsOn: date('ends_on', { mode: 'string' }).notNull(),
    // propuesto | activo | cerrado | leido | cancelado
    status: varchar('status', { length: 12 }).notNull().default('propuesto'),
    monthlyHours: decimal('monthly_hours', { precision: 5, scale: 1 }),
    reservePct: smallint('reserve_pct').notNull().default(30),
    // lote_admin (un administrador aprueba el mes) | automatico
    approvalMode: varchar('approval_mode', { length: 12 }).notNull().default('lote_admin'),
    thesis: text('thesis'),
    baseline: jsonb('baseline').$type<Record<string, unknown>>().notNull().default({}),
    options: jsonb('options').$type<Record<string, unknown>>(),
    businessType: varchar('business_type', { length: 40 }),
    createdBy: varchar('created_by', { length: 120 }),
    approvedBy: varchar('approved_by', { length: 120 }),
    approvedAt: timestamp('approved_at'),
    closedAt: timestamp('closed_at'),
    closeReport: jsonb('close_report').$type<Record<string, unknown>>(),
    readDueOn: date('read_due_on', { mode: 'string' }),
    readReport: jsonb('read_report').$type<Record<string, unknown>>(),
    // Jefe SEO D2: plan de servicio del que sale este ciclo.
    masterPlanId: uuid('master_plan_id'),
    // Estrategia SEO (0125): objetivo del cliente, propuesta de la que sale y prórroga de lo aprobado.
    objectiveId: uuid('objective_id'),
    proposalId: uuid('proposal_id'),
    extendedUntil: date('extended_until', { mode: 'string' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_cycles_seq_unique').on(table.projectId, table.seq),
    uniqueIndex('seo_cycles_one_active').on(table.projectId).where(sql`${table.status} = 'activo'`),
    check('seo_cycles_kind_check', sql`${table.kind} IN ('cimientos', 'estrategia')`),
    check('seo_cycles_status_check', sql`${table.status} IN ('propuesto', 'activo', 'cerrado', 'leido', 'cancelado')`),
    check('seo_cycles_approval_check', sql`${table.approvalMode} IN ('lote_admin', 'automatico')`),
  ]
);
export type SeoCycle = typeof seoCycles.$inferSelect;

export const seoCycleLines = pgTable(
  'seo_cycle_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    cycleId: uuid('cycle_id')
      .notNull()
      .references(() => seoCycles.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    playbook: varchar('playbook', { length: 40 }).notNull(),
    playbookVersion: smallint('playbook_version').notNull().default(1),
    params: jsonb('params').$type<Record<string, unknown>>().notNull().default({}),
    technique: varchar('technique', { length: 40 }).notNull(),
    hoursBudget: decimal('hours_budget', { precision: 6, scale: 1 }).notNull().default('0'),
    goal: jsonb('goal').$type<Record<string, unknown>>().notNull().default({}),
    // activa | cancelada
    status: varchar('status', { length: 12 }).notNull().default('activa'),
    sort: smallint('sort').notNull().default(0),
    scorecard: jsonb('scorecard').$type<Record<string, unknown>>().notNull().default({}),
    // Jefe SEO D2: frente del plan de servicio que desarrolla esta línea.
    masterItemId: uuid('master_item_id'),
    // Estrategia SEO (0125): línea del trimestre anterior que continúa, y cómo acabó.
    carriedFrom: uuid('carried_from'),
    closedAt: timestamp('closed_at'),
    closeReason: text('close_reason'),
    verdict: varchar('verdict', { length: 16 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('seo_cycle_lines_cycle_idx').on(table.cycleId),
    check('seo_cycle_lines_status_check', sql`${table.status} IN ('activa', 'cancelada')`),
  ]
);
export type SeoCycleLine = typeof seoCycleLines.$inferSelect;

export const seoCycleSlots = pgTable(
  'seo_cycle_slots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    cycleId: uuid('cycle_id')
      .notNull()
      .references(() => seoCycles.id, { onDelete: 'cascade' }),
    lineId: uuid('line_id')
      .notNull()
      .references(() => seoCycleLines.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    dueWeek: date('due_week', { mode: 'string' }).notNull(),
    n: smallint('n').notNull().default(1),
    title: varchar('title', { length: 300 }).notNull(),
    // tecnico | redactor | agente
    role: varchar('role', { length: 12 }).notNull(),
    estHours: decimal('est_hours', { precision: 5, scale: 1 }).notNull().default('0'),
    topicKey: varchar('topic_key', { length: 80 }),
    keyword: varchar('keyword', { length: 200 }),
    targetUrl: text('target_url'),
    findingIds: uuid('finding_ids').array().notNull().default(sql`'{}'::uuid[]`),
    // previsto | aprobado | encargado | hecho | saltado
    status: varchar('status', { length: 12 }).notNull().default('previsto'),
    skipReason: text('skip_reason'),
    approvedBy: varchar('approved_by', { length: 120 }),
    approvedAt: timestamp('approved_at'),
    planItemId: uuid('plan_item_id').references(() => seoPlanItems.id, { onDelete: 'set null' }),
    briefId: uuid('brief_id').references(() => seoBriefs.id, { onDelete: 'set null' }),
    interventionSource: varchar('intervention_source', { length: 40 }),
    interventionRef: varchar('intervention_ref', { length: 80 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_cycle_slots_unique').on(table.lineId, table.dueWeek, table.n),
    index('seo_cycle_slots_project_idx').on(table.projectId, table.status, table.dueWeek),
    check('seo_cycle_slots_status_check', sql`${table.status} IN ('previsto', 'aprobado', 'encargado', 'hecho', 'saltado')`),
    check('seo_cycle_slots_role_check', sql`${table.role} IN ('tecnico', 'redactor', 'agente')`),
  ]
);
export type SeoCycleSlot = typeof seoCycleSlots.$inferSelect;


// SEO · Análisis inicial (docs/PLAN-SEO-JEFE.md, D0, con la auditoría Opus; migración 0079, aditiva). El estado de cada
// etapa se calcula siempre con los datos actuales: aquí solo la ejecución abierta (una por proyecto), lo que un
// administrador decidió saltar (con quién y por qué) y el último empujón de cada acción (para no repetirla).
export const seoSetupRuns = pgTable(
  'seo_setup_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    // abierta | completada | cancelada
    status: varchar('status', { length: 12 }).notNull().default('abierta'),
    startedBy: varchar('started_by', { length: 120 }),
    skipped: jsonb('skipped').$type<{ key: string; by: string; at: string; reason: string }[]>().notNull().default([]),
    lastActions: jsonb('last_actions').$type<Record<string, string>>().notNull().default({}),
    lastError: text('last_error'),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    finishedAt: timestamp('finished_at'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('seo_setup_runs_one_open').on(table.projectId).where(sql`${table.status} = 'abierta'`),
    index('seo_setup_runs_project_idx').on(table.projectId, table.startedAt),
    check('seo_setup_runs_status_check', sql`${table.status} IN ('abierta', 'completada', 'cancelada')`),
  ]
);
export type SeoSetupRun = typeof seoSetupRuns.$inferSelect;


// SEO · Jefe SEO, D2 (docs/PLAN-SEO-JEFE.md §4, con la auditoría Opus; migración 0080, aditiva). Plan de servicio a 12-24
// meses por versiones (una aprobada por proyecto), sus frentes con evidencias de CLAVE ESTABLE (con la copia de su valor) y
// las propuestas del Jefe que una persona decide (con lo que cambió y por qué: el «criterio de Enric»).
export const seoMasterPlans = pgTable(
  'seo_master_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    // borrador | sombra | propuesto | aprobado | sustituido | rechazado
    status: varchar('status', { length: 12 }).notNull().default('sombra'),
    horizonMonths: smallint('horizon_months').notNull().default(12),
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    thesis: text('thesis').notNull(),
    diagnosis: jsonb('diagnosis').$type<unknown[]>().notNull().default([]),
    risks: jsonb('risks').$type<unknown[]>().notNull().default([]),
    unknowns: jsonb('unknowns').$type<unknown[]>().notNull().default([]),
    discarded: jsonb('discarded').$type<unknown[]>().notNull().default([]),
    confidence: varchar('confidence', { length: 10 }),
    dataGaps: jsonb('data_gaps').$type<string[]>().notNull().default([]),
    rejectedEvidence: jsonb('rejected_evidence').$type<string[]>().notNull().default([]),
    scorer: jsonb('scorer').$type<Record<string, unknown>>().notNull().default({}),
    promptVersion: varchar('prompt_version', { length: 40 }),
    model: varchar('model', { length: 60 }),
    aiJobId: uuid('ai_job_id'),
    costUsd: decimal('cost_usd', { precision: 8, scale: 4 }),
    shadowScore: smallint('shadow_score'),
    reviewNote: text('review_note'),
    decidedBy: varchar('decided_by', { length: 120 }),
    decidedAt: timestamp('decided_at'),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_master_plans_version_unique').on(table.projectId, table.version),
    uniqueIndex('seo_master_plans_one_approved').on(table.projectId).where(sql`${table.status} = 'aprobado'`),
    check('seo_master_plans_status_check', sql`${table.status} IN ('borrador', 'sombra', 'propuesto', 'aprobado', 'sustituido', 'rechazado')`),
  ]
);
export type SeoMasterPlan = typeof seoMasterPlans.$inferSelect;

export const seoMasterPlanItems = pgTable(
  'seo_master_plan_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => seoMasterPlans.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    // Clave estable del frente entre versiones (p. ej. «contenido:servicios»).
    frenteKey: varchar('frente_key', { length: 80 }).notNull(),
    // rendimiento | existente | servicio_zona | contenido | local | autoridad | visibilidad_ia
    kind: varchar('kind', { length: 16 }).notNull(),
    playbook: varchar('playbook', { length: 40 }),
    params: jsonb('params').$type<Record<string, unknown>>().notNull().default({}),
    title: varchar('title', { length: 200 }).notNull(),
    rationale: text('rationale').notNull(),
    evidence: jsonb('evidence').$type<{ id: string; label: string; data: Record<string, unknown> }[]>().notNull().default([]),
    fromQuarter: smallint('from_quarter').notNull().default(1),
    toQuarter: smallint('to_quarter').notNull().default(1),
    priority: smallint('priority').notNull().default(2),
    forecast: text('forecast'),
    sort: smallint('sort').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('seo_master_plan_items_plan_idx').on(table.planId)]
);
export type SeoMasterPlanItem = typeof seoMasterPlanItems.$inferSelect;

export const seoJefeProposals = pgTable(
  'seo_jefe_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    // plan | ciclo | revision | cambio
    kind: varchar('kind', { length: 10 }).notNull(),
    basePlanId: uuid('base_plan_id'),
    baseVersion: integer('base_version'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    scorer: jsonb('scorer').$type<Record<string, unknown>>().notNull().default({}),
    // pendiente | aprobada | ajustada | rechazada | caducada
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    decidedBy: varchar('decided_by', { length: 120 }),
    decisionReason: text('decision_reason'),
    edits: jsonb('edits').$type<Record<string, unknown>>(),
    threadPeer: varchar('thread_peer', { length: 200 }),
    aiJobId: uuid('ai_job_id'),
    promptVersion: varchar('prompt_version', { length: 40 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    decidedAt: timestamp('decided_at'),
  },
  (table) => [
    index('seo_jefe_proposals_project_idx').on(table.projectId, table.status),
    check('seo_jefe_proposals_kind_check', sql`${table.kind} IN ('plan', 'ciclo', 'revision', 'cambio')`),
    check('seo_jefe_proposals_status_check', sql`${table.status} IN ('pendiente', 'aprobada', 'ajustada', 'rechazada', 'caducada')`),
  ]
);
export type SeoJefeProposal = typeof seoJefeProposals.$inferSelect;

// SEO · fuentes de novedades editables (27 nov 2026, migración 0082). RSS o Atom, webs con su RSS detectado, canales de
// YouTube y el panel de incidencias de Google, con su nivel. Las de serie las crea el código (lib/seo/id/fuentes.ts).
export const seoSources = pgTable(
  'seo_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    // Clave estable: es la source_key de kb_feed_items (no se repite lo ya guardado).
    key: varchar('key', { length: 40 }).notNull(),
    label: varchar('label', { length: 160 }).notNull(),
    // google_status | rss | youtube
    kind: varchar('kind', { length: 16 }).notNull(),
    inputUrl: text('input_url').notNull(),
    feedUrl: text('feed_url').notNull(),
    // oficial | reputada | comunidad
    level: varchar('level', { length: 12 }).notNull().default('reputada'),
    active: boolean('active').notNull().default(true),
    builtin: boolean('builtin').notNull().default(false),
    lastCheckedAt: timestamp('last_checked_at'),
    lastOkAt: timestamp('last_ok_at'),
    lastError: text('last_error'),
    itemsTotal: integer('items_total').notNull().default(0),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('seo_sources_key_unique').on(table.tenantId, table.key),
    index('seo_sources_tenant_idx').on(table.tenantId, table.active),
    check('seo_sources_kind_check', sql`${table.kind} IN ('google_status', 'rss', 'youtube')`),
    check('seo_sources_level_check', sql`${table.level} IN ('oficial', 'reputada', 'comunidad')`),
  ]
);
export type SeoSourceRow = typeof seoSources.$inferSelect;

// --- Módulo Google Ads (28 nov 2026, migración 0084; docs/ads/DISENO-TECNICO-ADS.md v2) --------------------------------
// Paso 1: ajustes, cuentas de la MCC, estado de la descarga, cupo, estructura, métricas diarias y por hora, cobertura por
// día (cero frente a «sin dato»), fotos de estado y políticas, URL de destino e historial de cambios. Paso 2 (vacías por
// ahora): objetivos, nivel del cliente, hallazgos, respuestas, resultado de cada regla y revisiones. Todo es lectura.

export type AdsSettingsState = {
  lastMorningSync?: string;
  // Lote 3A: pasadas de métricas por reloj, tope del histórico antiguo y consultas críticas en su versión mínima.
  metricSlots?: Record<string, string>;
  historyOpsPerDay?: number;
  minimalQueries?: Record<string, string>;
  lastTest?: { at: string; ok: boolean; message: string; accounts?: number };
};

export const adsSettings = pgTable(
  'ads_settings',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    mccCustomerId: varchar('mcc_customer_id', { length: 10 }),
    authMode: varchar('auth_mode', { length: 20 }).notNull().default('none'),
    credentialsEncrypted: text('credentials_encrypted'),
    credentialsIv: varchar('credentials_iv', { length: 64 }),
    credentialsHint: varchar('credentials_hint', { length: 200 }),
    credentialsAddedAt: timestamp('credentials_added_at'),
    developerTokenEncrypted: text('developer_token_encrypted'),
    developerTokenIv: varchar('developer_token_iv', { length: 64 }),
    apiVersion: varchar('api_version', { length: 8 }).notNull().default('v26'),
    apiVersionSunset: date('api_version_sunset'),
    syncEnabled: boolean('sync_enabled').notNull().default(false),
    dailyOpsBudget: integer('daily_ops_budget').notNull().default(2500),
    historyMonths: integer('history_months').notNull().default(37),
    aiMonthlyCapUsd: decimal('ai_monthly_cap_usd', { precision: 10, scale: 2 }).notNull().default('25'),
    alertsEnabled: boolean('alerts_enabled').notNull().default(false),
    alertHours: varchar('alert_hours', { length: 11 }).notNull().default('09:00-19:00'),
    alertDays: varchar('alert_days', { length: 20 }).notNull().default('1,2,3,4,5'),
    maxInterruptionsPerDay: integer('max_interruptions_per_day').notNull().default(2),
    agencyEmailDomains: jsonb('agency_email_domains').$type<string[]>().notNull().default([]),
    agencyUserEmails: jsonb('agency_user_emails').$type<string[]>().notNull().default([]),
    state: jsonb('state').$type<AdsSettingsState>().notNull().default({}),
    // 30 nov 2026 (migración 0098): conexión «Conectar con Google» (OAuth). `connection_kind` = 'oauth' cuando la conexión
    // real va con el correo conectado; `auth_mode` sigue diciendo real ('service_account') / simulado / nada. Secretos cifrados.
    connectionKind: varchar('connection_kind', { length: 20 }),
    oauthClientId: varchar('oauth_client_id', { length: 200 }),
    oauthClientSecretEncrypted: text('oauth_client_secret_encrypted'),
    oauthClientSecretIv: varchar('oauth_client_secret_iv', { length: 64 }),
    oauthRefreshTokenEncrypted: text('oauth_refresh_token_encrypted'),
    oauthRefreshTokenIv: varchar('oauth_refresh_token_iv', { length: 64 }),
    oauthEmail: varchar('oauth_email', { length: 255 }),
    oauthConnectedAt: timestamp('oauth_connected_at'),
    oauthConnectedBy: integer('oauth_connected_by').references(() => users.id, { onDelete: 'set null' }),
    oauthStatus: varchar('oauth_status', { length: 20 }),
    oauthError: varchar('oauth_error', { length: 300 }),
    updatedBy: varchar('updated_by', { length: 120 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [check('ads_settings_auth_mode_check', sql`${table.authMode} IN ('none', 'service_account', 'sim')`)]
);
export type AdsSettingsRow = typeof adsSettings.$inferSelect;

export const adsAccounts = pgTable(
  'ads_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    platform: varchar('platform', { length: 10 }).notNull().default('google'),
    customerId: varchar('customer_id', { length: 10 }).notNull(),
    name: varchar('name', { length: 255 }),
    currency: varchar('currency', { length: 3 }),
    timeZone: varchar('time_zone', { length: 64 }),
    status: varchar('status', { length: 20 }),
    isTest: boolean('is_test').notNull().default(false),
    simulated: boolean('simulated').notNull().default(false),
    tracked: boolean('tracked').notNull().default(true),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    linkedBy: varchar('linked_by', { length: 10 }),
    linkNote: text('link_note'),
    autoTagging: boolean('auto_tagging'),
    // 30 nov 2026 (0098): desde qué MCC se entra (cabecera login-customer-id) y las rutas alternativas, por orden.
    loginCustomerId: varchar('login_customer_id', { length: 10 }),
    loginRoutes: jsonb('login_routes').$type<string[]>().notNull().default([]),
    // 21 dic 2026 (0123): tipo de cuenta (R9). Lo elige una persona al dar de alta; null = sin elegir. Sin valor por
    // defecto ni deducción por nombre, cliente o Google. La sincronización (upsertAccount) no lo escribe nunca.
    accountType: varchar('account_type', { length: 10 }).$type<'contactos' | 'tienda'>(),
    firstSeenAt: timestamp('first_seen_at').notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_accounts_customer_unique').on(table.tenantId, table.platform, table.customerId),
    index('ads_accounts_tenant_idx').on(table.tenantId, table.tracked),
    index('ads_accounts_client_idx').on(table.clientId),
    check('ads_accounts_linked_by_check', sql`${table.linkedBy} IS NULL OR ${table.linkedBy} IN ('ficha', 'manual')`),
    check('ads_accounts_account_type_check', sql`${table.accountType} IS NULL OR ${table.accountType} IN ('contactos', 'tienda')`)
  ]
);
export type AdsAccount = typeof adsAccounts.$inferSelect;

export const adsClients = pgTable(
  'ads_clients',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    level: varchar('level', { length: 1 }),
    updatedBy: varchar('updated_by', { length: 120 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    primaryKey({ name: 'ads_clients_pk', columns: [table.tenantId, table.clientId] }),
    check('ads_clients_level_check', sql`${table.level} IS NULL OR ${table.level} IN ('A', 'B', 'C')`)
  ]
);

export const adsSyncState = pgTable(
  'ads_sync_state',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    scopeKey: varchar('scope_key', { length: 64 }).notNull().default(''),
    accountId: uuid('account_id').references(() => adsAccounts.id, { onDelete: 'cascade' }),
    source: varchar('source', { length: 20 }).notNull(),
    lastOkAt: timestamp('last_ok_at'),
    lastAttemptAt: timestamp('last_attempt_at'),
    lastDataDate: date('last_data_date'),
    cursor: jsonb('cursor').$type<Record<string, unknown>>().notNull().default({}),
    expectedEveryMinutes: integer('expected_every_minutes').notNull().default(360),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    lastError: text('last_error'),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_sync_state_unique').on(table.tenantId, table.scopeKey, table.source),
    check('ads_sync_state_source_check', sql`${table.source} IN ('descubrir', 'estructura', 'metricas', 'historico', 'cambios', 'latido', 'landing')`)
  ]
);
export type AdsSyncStateRow = typeof adsSyncState.$inferSelect;

export const adsApiUsage = pgTable(
  'ads_api_usage',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    operations: integer('operations').notNull().default(0),
    errors: integer('errors').notNull().default(0),
    lastError: text('last_error'),
    // --- Lote 3A «Cupo y descarga» (29 nov 2026, migración 0095): operaciones por clase y tipo de trabajo, y las aplazadas
    // por su techo ({ vigilancia: { latido: 12 }, diaria: {…}, fondo: {…}, aplazadas: {…} }; lib/ads/quota.ts).
    byKind: jsonb('by_kind').$type<Record<string, Record<string, number>>>().notNull().default({}),
    // --- fin lote 3A
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [primaryKey({ name: 'ads_api_usage_pk', columns: [table.tenantId, table.day] })]
);

export const adsBudgets = pgTable(
  'ads_budgets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    nativeId: varchar('native_id', { length: 24 }).notNull(),
    name: varchar('name', { length: 255 }),
    amount: decimal('amount', { precision: 14, scale: 2 }),
    period: varchar('period', { length: 20 }),
    explicitlyShared: boolean('explicitly_shared').notNull().default(false),
    deliveryMethod: varchar('delivery_method', { length: 20 }),
    status: varchar('status', { length: 20 }),
    referenceCount: integer('reference_count'),
    firstSeenAt: timestamp('first_seen_at').notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow()
  },
  (table) => [unique('ads_budgets_unique').on(table.accountId, table.nativeId)]
);

export type AdsScheduleSlot = { day: string; startHour: number; startMinute: number; endHour: number; endMinute: number };

export const adsCampaigns = pgTable(
  'ads_campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    platform: varchar('platform', { length: 10 }).notNull().default('google'),
    nativeId: varchar('native_id', { length: 24 }).notNull(),
    name: varchar('name', { length: 255 }),
    channelType: varchar('channel_type', { length: 40 }),
    channelSubtype: varchar('channel_subtype', { length: 40 }),
    status: varchar('status', { length: 20 }),
    servingStatus: varchar('serving_status', { length: 20 }),
    primaryStatus: varchar('primary_status', { length: 30 }),
    biddingStrategyType: varchar('bidding_strategy_type', { length: 40 }),
    biddingStrategyNativeId: varchar('bidding_strategy_native_id', { length: 24 }),
    budgetNativeId: varchar('budget_native_id', { length: 24 }),
    targetCpa: decimal('target_cpa', { precision: 14, scale: 2 }),
    targetRoas: decimal('target_roas', { precision: 10, scale: 4 }),
    startDate: date('start_date'),
    endDate: date('end_date'),
    adSchedule: jsonb('ad_schedule').$type<AdsScheduleSlot[] | null>(),
    attrs: jsonb('attrs').$type<Record<string, unknown>>().notNull().default({}),
    firstSeenAt: timestamp('first_seen_at').notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow()
  },
  (table) => [unique('ads_campaigns_unique').on(table.accountId, table.nativeId), index('ads_campaigns_tenant_idx').on(table.tenantId, table.accountId)]
);
export type AdsCampaign = typeof adsCampaigns.$inferSelect;

export const adsConfigVersions = pgTable(
  'ads_config_versions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    entityType: varchar('entity_type', { length: 24 }).notNull(),
    entityNativeId: varchar('entity_native_id', { length: 200 }).notNull(),
    validFrom: timestamp('valid_from').notNull().defaultNow(),
    validTo: timestamp('valid_to'),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
    hash: varchar('hash', { length: 64 }).notNull()
  },
  (table) => [
    uniqueIndex('ads_config_versions_current').on(table.accountId, table.entityType, table.entityNativeId).where(sql`${table.validTo} IS NULL`),
    index('ads_config_versions_entity_idx').on(table.accountId, table.entityType, table.entityNativeId, table.validFrom),
    check('ads_config_versions_type_check', sql`${table.entityType} IN ('cuenta', 'campana', 'presupuesto', 'estrategia', 'accion_conversion')`)
  ]
);

export const adsConversionActions = pgTable(
  'ads_conversion_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    resourceName: varchar('resource_name', { length: 200 }).notNull(),
    nativeId: varchar('native_id', { length: 24 }),
    ownerCustomerId: varchar('owner_customer_id', { length: 10 }),
    name: varchar('name', { length: 255 }),
    category: varchar('category', { length: 40 }),
    type: varchar('type', { length: 60 }),
    status: varchar('status', { length: 20 }),
    primaryForGoal: boolean('primary_for_goal'),
    includeInConversions: boolean('include_in_conversions'),
    countingType: varchar('counting_type', { length: 30 }),
    attrs: jsonb('attrs').$type<Record<string, unknown>>().notNull().default({}),
    firstSeenAt: timestamp('first_seen_at').notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow()
  },
  (table) => [unique('ads_conversion_actions_unique').on(table.accountId, table.resourceName)]
);

export const adsDailyCampaign = pgTable(
  'ads_daily_campaign',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => adsCampaigns.id, { onDelete: 'cascade' }),
    platform: varchar('platform', { length: 10 }).notNull().default('google'),
    day: date('day').notNull(),
    cost: decimal('cost', { precision: 14, scale: 2 }).notNull(),
    impressions: bigint('impressions', { mode: 'number' }).notNull(),
    clicks: bigint('clicks', { mode: 'number' }).notNull(),
    conversions: decimal('conversions', { precision: 14, scale: 4 }),
    conversionsValue: decimal('conversions_value', { precision: 14, scale: 2 }),
    allConversions: decimal('all_conversions', { precision: 14, scale: 4 }),
    conversionsByConvDate: decimal('conversions_by_conv_date', { precision: 14, scale: 4 }),
    ext: jsonb('ext').$type<Record<string, unknown>>().notNull().default({}),
    syncedAt: timestamp('synced_at').notNull().defaultNow()
  },
  (table) => [unique('ads_daily_campaign_unique').on(table.campaignId, table.day), index('ads_daily_campaign_account_idx').on(table.accountId, table.day)]
);

export const adsDailyConversion = pgTable(
  'ads_daily_conversion',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => adsCampaigns.id, { onDelete: 'cascade' }),
    conversionAction: varchar('conversion_action', { length: 200 }).notNull(),
    day: date('day').notNull(),
    conversions: decimal('conversions', { precision: 14, scale: 4 }),
    allConversions: decimal('all_conversions', { precision: 14, scale: 4 }),
    conversionsValue: decimal('conversions_value', { precision: 14, scale: 2 }),
    conversionsByConvDate: decimal('conversions_by_conv_date', { precision: 14, scale: 4 }),
    allConversionsByConvDate: decimal('all_conversions_by_conv_date', { precision: 14, scale: 4 }),
    syncedAt: timestamp('synced_at').notNull().defaultNow()
  },
  (table) => [unique('ads_daily_conversion_unique').on(table.campaignId, table.conversionAction, table.day), index('ads_daily_conversion_account_idx').on(table.accountId, table.day)]
);

export const adsDailyCoverage = pgTable(
  'ads_daily_coverage',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    syncedAt: timestamp('synced_at').notNull().defaultNow(),
    complete: boolean('complete').notNull().default(false),
    controlCost: decimal('control_cost', { precision: 14, scale: 2 }),
    controlImpressions: bigint('control_impressions', { mode: 'number' }),
    rowsCost: decimal('rows_cost', { precision: 14, scale: 2 }),
    rowsImpressions: bigint('rows_impressions', { mode: 'number' }),
    note: text('note')
  },
  (table) => [primaryKey({ name: 'ads_daily_coverage_pk', columns: [table.accountId, table.day] }), index('ads_daily_coverage_tenant_idx').on(table.tenantId, table.day)]
);

export const adsHourlyCampaign = pgTable(
  'ads_hourly_campaign',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => adsCampaigns.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    hour: smallint('hour').notNull(),
    impressions: bigint('impressions', { mode: 'number' }).notNull(),
    clicks: bigint('clicks', { mode: 'number' }).notNull(),
    cost: decimal('cost', { precision: 14, scale: 2 }).notNull(),
    conversions: decimal('conversions', { precision: 14, scale: 4 }),
    syncedAt: timestamp('synced_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_hourly_campaign_unique').on(table.campaignId, table.day, table.hour),
    index('ads_hourly_campaign_account_idx').on(table.accountId, table.day),
    check('ads_hourly_campaign_hour_check', sql`${table.hour} BETWEEN 0 AND 23`)
  ]
);

export const adsCampaignStatusDaily = pgTable(
  'ads_campaign_status_daily',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => adsCampaigns.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    status: varchar('status', { length: 20 }),
    primaryStatus: varchar('primary_status', { length: 30 }),
    primaryStatusReasons: jsonb('primary_status_reasons').$type<string[]>().notNull().default([]),
    servingStatus: varchar('serving_status', { length: 20 }),
    biddingStatus: varchar('bidding_status', { length: 40 }),
    budgetAmount: decimal('budget_amount', { precision: 14, scale: 2 }),
    observations: integer('observations').notNull().default(1),
    worstPrimaryStatus: varchar('worst_primary_status', { length: 30 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [unique('ads_campaign_status_daily_unique').on(table.campaignId, table.day), index('ads_campaign_status_daily_account_idx').on(table.accountId, table.day)]
);

export const adsAdGroupPolicyDaily = pgTable(
  'ads_ad_group_policy_daily',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id').references(() => adsCampaigns.id, { onDelete: 'cascade' }),
    entityKind: varchar('entity_kind', { length: 12 }).notNull().default('ad_group'),
    adGroupNativeId: varchar('ad_group_native_id', { length: 24 }).notNull(),
    name: varchar('name', { length: 255 }),
    adGroupStatus: varchar('ad_group_status', { length: 20 }),
    day: date('day').notNull(),
    adsTotal: integer('ads_total').notNull().default(0),
    adsApproved: integer('ads_approved').notNull().default(0),
    adsLimited: integer('ads_limited').notNull().default(0),
    adsDisapproved: integer('ads_disapproved').notNull().default(0),
    keywordsDisapproved: integer('keywords_disapproved').notNull().default(0),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_ad_group_policy_daily_unique').on(table.accountId, table.entityKind, table.adGroupNativeId, table.day),
    check('ads_ad_group_policy_daily_kind_check', sql`${table.entityKind} IN ('ad_group', 'asset_group')`)
  ]
);

export const adsChangeEvents = pgTable(
  'ads_change_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    eventResourceName: varchar('event_resource_name', { length: 300 }).notNull(),
    changeAt: timestamp('change_at', { withTimezone: true }).notNull(),
    changeAtLocal: varchar('change_at_local', { length: 32 }).notNull(),
    userEmail: varchar('user_email', { length: 255 }),
    clientType: varchar('client_type', { length: 60 }),
    actorClass: varchar('actor_class', { length: 12 }).notNull().default('desconocido'),
    resourceType: varchar('resource_type', { length: 60 }),
    changedResource: varchar('changed_resource', { length: 300 }),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }),
    operation: varchar('operation', { length: 20 }),
    changedFields: jsonb('changed_fields').$type<string[]>().notNull().default([]),
    oldValue: jsonb('old_value').$type<Record<string, unknown> | null>(),
    newValue: jsonb('new_value').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_change_events_unique').on(table.accountId, table.eventResourceName),
    index('ads_change_events_account_idx').on(table.accountId, table.changeAt.desc()),
    check('ads_change_events_actor_check', sql`${table.actorClass} IN ('agencia', 'cliente', 'google', 'herramienta', 'desconocido')`)
  ]
);

export const adsLandingUrls = pgTable(
  'ads_landing_urls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    urlNormalized: text('url_normalized').notNull(),
    url: text('url').notNull(),
    origins: jsonb('origins').$type<string[]>().notNull().default([]),
    campaignNativeIds: jsonb('campaign_native_ids').$type<string[]>().notNull().default([]),
    cost7d: decimal('cost_7d', { precision: 14, scale: 2 }),
    clicks7d: bigint('clicks_7d', { mode: 'number' }),
    firstSeenAt: timestamp('first_seen_at').notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow(),
    lastCheckAt: timestamp('last_check_at'),
    lastCheckStatus: varchar('last_check_status', { length: 40 }),
    lastCheckOk: boolean('last_check_ok'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    // Paso 5 (migración 0087): prueba activa del formulario SIN envío (MED-18) y su huella (MED-16). form_status:
    // con_formulario | sin_formulario | no_comprobable.
    formStatus: varchar('form_status', { length: 20 }),
    formFingerprint: varchar('form_fingerprint', { length: 64 }),
    formSummary: jsonb('form_summary').$type<Record<string, unknown>>().notNull().default({}),
    formCheckedAt: timestamp('form_checked_at'),
    formSeenAt: timestamp('form_seen_at'),
    formChangedAt: timestamp('form_changed_at'),
    formFailures: integer('form_failures').notNull().default(0)
  },
  (table) => [unique('ads_landing_urls_unique').on(table.accountId, table.urlNormalized)]
);

export const adsGoals = pgTable(
  'ads_goals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    kind: varchar('kind', { length: 12 }).notNull().default('provisional'),
    cplMax: decimal('cpl_max', { precision: 14, scale: 2 }),
    budgetMin: decimal('budget_min', { precision: 14, scale: 2 }),
    budgetUsual: decimal('budget_usual', { precision: 14, scale: 2 }),
    budgetMax: decimal('budget_max', { precision: 14, scale: 2 }),
    capacityPerWeek: integer('capacity_per_week'),
    calendar: jsonb('calendar').$type<Record<string, unknown>>().notNull().default({}),
    rules: jsonb('rules').$type<Record<string, unknown>>().notNull().default({}),
    dataQuality: jsonb('data_quality').$type<Record<string, unknown>>().notNull().default({}),
    agreedBy: varchar('agreed_by', { length: 120 }),
    validFrom: date('valid_from').notNull(),
    frozenBaselineFrom: date('frozen_baseline_from'),
    frozenBaselineTo: date('frozen_baseline_to'),
    notes: text('notes'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    // Paso 7 (0089): el formulario completo del acuerdo (NEG-01) y el motivo de cada versión nueva.
    agreement: jsonb('agreement').$type<Record<string, unknown>>().notNull().default({}),
    changeReason: text('change_reason')
  },
  (table) => [unique('ads_goals_version_unique').on(table.clientId, table.version), check('ads_goals_kind_check', sql`${table.kind} IN ('provisional', 'acordado')`)]
);

export const adsFindings = pgTable(
  'ads_findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id').references(() => adsCampaigns.id, { onDelete: 'set null' }),
    scope: varchar('scope', { length: 10 }).notNull().default('cuenta'),
    kind: varchar('kind', { length: 32 }).notNull(),
    causeKey: varchar('cause_key', { length: 300 }).notNull(),
    episodeStartedAt: timestamp('episode_started_at').notNull().defaultNow(),
    channel: varchar('channel', { length: 12 }).notNull(),
    recipient: varchar('recipient', { length: 10 }).notNull().default('gestor'),
    severity: varchar('severity', { length: 10 }).notNull().default('media'),
    title: varchar('title', { length: 300 }).notNull(),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    exposure: decimal('exposure', { precision: 14, scale: 2 }),
    currency: varchar('currency', { length: 3 }),
    confidence: varchar('confidence', { length: 10 }),
    status: varchar('status', { length: 12 }).notNull().default('abierto'),
    firstSeenAt: timestamp('first_seen_at').notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow(),
    lastCheckedAt: timestamp('last_checked_at'),
    uncheckedSince: timestamp('unchecked_since'),
    resolvedAt: timestamp('resolved_at'),
    silencedUntil: timestamp('silenced_until'),
    notifiedAt: timestamp('notified_at'),
    notifyState: varchar('notify_state', { length: 12 })
  },
  (table) => [
    uniqueIndex('ads_findings_open_cause').on(table.tenantId, table.causeKey).where(sql`${table.status} IN ('abierto', 'silenciado')`),
    index('ads_findings_account_idx').on(table.tenantId, table.accountId, table.status),
    check('ads_findings_scope_check', sql`${table.scope} IN ('cuenta', 'campana', 'agencia')`),
    check(
      'ads_findings_kind_check',
      sql`${table.kind} IN ('cuenta_no_sirve', 'rechazo_con_gasto', 'landing_caida', 'campana_parada_desbocada', 'lead_no_llega', 'pausado_aportaba', 'llamadas', 'ritmo_gasto', 'termino_come_gasto', 'lote_terminos', 'cambio_ajeno', 'medicion_rota', 'caida_leads', 'lanzamiento', 'fuente_sin_datos')`
    ),
    check('ads_findings_channel_check', sql`${table.channel} IN ('interrupcion', 'parte', 'lote', 'revision')`),
    check('ads_findings_recipient_check', sql`${table.recipient} IN ('gestor', 'tecnico')`),
    check('ads_findings_status_check', sql`${table.status} IN ('abierto', 'resuelto', 'silenciado', 'descartado')`)
  ]
);

export const adsFindingResponses = pgTable(
  'ads_finding_responses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    findingId: uuid('finding_id')
      .notNull()
      .references(() => adsFindings.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    response: varchar('response', { length: 24 }).notNull(),
    reason: text('reason'),
    until: date('until'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_finding_responses_finding_idx').on(table.findingId, table.createdAt),
    check('ads_finding_responses_check', sql`${table.response} IN ('hecho', 'lo_hago_yo', 'esperando_cliente', 'cliente_lo_quiere', 'ya_lo_sabia', 'no_es_problema', 'posponer', 'encargar')`)
  ]
);

export const adsRuleRuns = pgTable(
  'ads_rule_runs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    scopeKey: varchar('scope_key', { length: 64 }).notNull().default(''),
    accountId: uuid('account_id').references(() => adsAccounts.id, { onDelete: 'cascade' }),
    rule: varchar('rule', { length: 40 }).notNull(),
    evaluatedAt: timestamp('evaluated_at').notNull().defaultNow(),
    outcome: varchar('outcome', { length: 14 }).notNull(),
    reason: text('reason'),
    dataThrough: date('data_through')
  },
  (table) => [unique('ads_rule_runs_unique').on(table.tenantId, table.scopeKey, table.rule), check('ads_rule_runs_outcome_check', sql`${table.outcome} IN ('ok', 'hallazgo', 'no_comprobado')`)]
);

export const adsReviewRequests = pgTable('ads_review_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(()=>tenants.id,{onDelete:'cascade'}),
  accountId: uuid('account_id').notNull().references(()=>adsAccounts.id,{onDelete:'cascade'}),
  kind: varchar('kind',{length:12}).notNull(),
  sourceId: uuid('source_id').notNull(),
  title: text('title').notNull(),
  note: text('note').notNull(),
  requestedBy: integer('requested_by').references(()=>users.id,{onDelete:'set null'}),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  outcome: text('outcome'),
  resolvedBy: integer('resolved_by').references(()=>users.id,{onDelete:'set null'}),
  resolvedAt: timestamp('resolved_at')
},t=>[
  uniqueIndex('ads_review_open').on(t.tenantId,t.kind,t.sourceId).where(sql`${t.resolvedAt} IS NULL`),
  index('ads_review_inbox').on(t.tenantId,t.resolvedAt,t.createdAt)
]);

export const adsAccountReviews = pgTable(
  'ads_account_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    reviewedBy: integer('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    reviewedAt: timestamp('reviewed_at').notNull().defaultNow(),
    nextReviewOn: date('next_review_on')
  },
  (table) => [index('ads_account_reviews_account_idx').on(table.accountId, table.reviewedAt)]
);

// --- Google Ads, paso 3 (28 nov 2026, migración 0085; docs/ads/DISENO-TECNICO-ADS.md §13): auditoría de higiene de
// entrada por cuenta y su vigilancia diaria. Todo es lectura de Google Ads.

/** Datos de la auditoría que se piden aparte (consultas aisladas: un campo mal escrito solo afecta a sus controles). */
export const adsAuditData = pgTable(
  'ads_audit_data',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 24 }).notNull(),
    ok: boolean('ok').notNull().default(false),
    error: text('error'),
    syncedAt: timestamp('synced_at').notNull().defaultNow(),
    dataFrom: date('data_from'),
    dataTo: date('data_to'),
    data: jsonb('data').$type<unknown>().notNull().default([])
  },
  (table) => [unique('ads_audit_data_unique').on(table.accountId, table.kind), index('ads_audit_data_tenant_idx').on(table.tenantId)]
);
export type AdsAuditDataRow = typeof adsAuditData.$inferSelect;

/** Auditoría de entrada de una cuenta (EST-07), con su fecha. Repetirla deja la anterior como sustituida. */
export const adsAudits = pgTable(
  'ads_audits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 12 }).notNull().default('entrada'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    dataThrough: date('data_through'),
    baseline: jsonb('baseline').$type<Record<string, unknown>>().notNull().default({}),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
    readAt: timestamp('read_at'),
    readBy: integer('read_by').references(() => users.id, { onDelete: 'set null' }),
    supersededAt: timestamp('superseded_at')
  },
  (table) => [index('ads_audits_account_idx').on(table.tenantId, table.accountId, table.createdAt), check('ads_audits_kind_check', sql`${table.kind} IN ('entrada')`)]
);
export type AdsAuditRow = typeof adsAudits.$inferSelect;

/** Un control dentro de una auditoría: resultado de entrada (inmutable), el de la vigilancia y la respuesta del gestor. */
export const adsAuditItems = pgTable(
  'ads_audit_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    auditId: uuid('audit_id')
      .notNull()
      .references(() => adsAudits.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    control: varchar('control', { length: 32 }).notNull(),
    tanda: integer('tanda').notNull(),
    risk: varchar('risk', { length: 4 }).notNull().default('R1'),
    initialStatus: varchar('initial_status', { length: 14 }).notNull(),
    status: varchar('status', { length: 14 }).notNull(),
    needsConfirmation: boolean('needs_confirmation').notNull().default(false),
    title: varchar('title', { length: 300 }).notNull(),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    exposure: decimal('exposure', { precision: 14, scale: 2 }),
    currency: varchar('currency', { length: 3 }),
    prediction: jsonb('prediction').$type<Record<string, unknown>>(),
    checkedAt: timestamp('checked_at').notNull().defaultNow(),
    fixedAt: timestamp('fixed_at'),
    regressedAt: timestamp('regressed_at'),
    regressionCount: integer('regression_count').notNull().default(0),
    regressionCause: text('regression_cause'),
    response: varchar('response', { length: 20 }),
    responseReason: text('response_reason'),
    respondedBy: integer('responded_by').references(() => users.id, { onDelete: 'set null' }),
    respondedAt: timestamp('responded_at'),
    history: jsonb('history').$type<Record<string, unknown>[]>().notNull().default([])
  },
  (table) => [
    unique('ads_audit_items_unique').on(table.auditId, table.control),
    index('ads_audit_items_account_idx').on(table.tenantId, table.accountId),
    check('ads_audit_items_status_check', sql`${table.status} IN ('bien', 'mal', 'no_comprobado') AND ${table.initialStatus} IN ('bien', 'mal', 'no_comprobado')`),
    check('ads_audit_items_response_check', sql`${table.response} IS NULL OR ${table.response} IN ('hecho', 'cliente_lo_quiere', 'no_aplica', 'mas_tarde')`)
  ]
);
export type AdsAuditItemRow = typeof adsAuditItems.$inferSelect;

/** Fecha de confirmación de cada dato de la ficha que usa Ads (NEG-07). Candidata al núcleo junto a ads_goals. */
export const adsClientFacts = pgTable(
  'ads_client_facts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    fact: varchar('fact', { length: 20 }).notNull(),
    confirmedAt: timestamp('confirmed_at').notNull().defaultNow(),
    confirmedBy: integer('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
    valueSnapshot: text('value_snapshot')
  },
  (table) => [
    unique('ads_client_facts_unique').on(table.clientId, table.fact),
    check('ads_client_facts_fact_check', sql`${table.fact} IN ('marca', 'zona', 'telefono', 'horario', 'competidores', 'sector', 'servicios')`)
  ]
);

// --- Google Ads · paso 4: lote de términos (28 nov 2026; docs/ads/DISENO-TECNICO-ADS.md §14). Todo es lectura. ----------

/** Términos de búsqueda por día (search_term_view y, aparte, los de Performance Max). Se guardan 400 días. */
export const adsTermDaily = pgTable(
  'ads_term_daily',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    source: varchar('source', { length: 10 }).notNull().default('busqueda'),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
    adGroupNativeId: varchar('ad_group_native_id', { length: 24 }).notNull().default(''),
    term: varchar('term', { length: 300 }).notNull(),
    termNorm: varchar('term_norm', { length: 300 }).notNull(),
    day: date('day').notNull(),
    status: varchar('status', { length: 20 }),
    impressions: integer('impressions').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    cost: decimal('cost', { precision: 14, scale: 2 }).notNull().default('0'),
    conversions: decimal('conversions', { precision: 14, scale: 4 }).notNull().default('0'),
    syncedAt: timestamp('synced_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_term_daily_unique').on(table.accountId, table.source, table.campaignNativeId, table.adGroupNativeId, table.term, table.day),
    index('ads_term_daily_account_idx').on(table.accountId, table.day),
    index('ads_term_daily_norm_idx').on(table.accountId, table.termNorm),
    check('ads_term_daily_source_check', sql`${table.source} IN ('busqueda', 'pmax')`)
  ]
);

/** Un término normalizado de una cuenta: su clasificación (motivo, protegido, juez, estadística). */
export const adsTerms = pgTable(
  'ads_terms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    termNorm: varchar('term_norm', { length: 300 }).notNull(),
    firstSeenDay: date('first_seen_day'),
    lastSeenDay: date('last_seen_day'),
    matchSources: jsonb('match_sources').$type<string[]>().notNull().default([]),
    excluded: boolean('excluded').notNull().default(false),
    motive: varchar('motive', { length: 24 }),
    motiveMethod: varchar('motive_method', { length: 12 }),
    protected: boolean('protected').notNull().default(false),
    protectedReason: varchar('protected_reason', { length: 200 }),
    similarity: decimal('similarity', { precision: 6, scale: 4 }),
    similarityRef: varchar('similarity_ref', { length: 64 }),
    judge: jsonb('judge').$type<Record<string, unknown> | null>(),
    stats: jsonb('stats').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [unique('ads_terms_unique').on(table.accountId, table.termNorm), index('ads_terms_tenant_idx').on(table.tenantId, table.accountId)]
);
export type AdsTermRow = typeof adsTerms.$inferSelect;

/** Caché del juez de términos (IA pequeña): por término normalizado y huella del contexto que vio. Caduca a 90 días. */
export const adsTermJudgments = pgTable(
  'ads_term_judgments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contextHash: varchar('context_hash', { length: 64 }).notNull(),
    termNorm: varchar('term_norm', { length: 300 }).notNull(),
    verdict: varchar('verdict', { length: 12 }).notNull(),
    motive: varchar('motive', { length: 24 }),
    confidence: decimal('confidence', { precision: 4, scale: 3 }).notNull().default('0'),
    reason: varchar('reason', { length: 300 }),
    model: varchar('model', { length: 100 }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_term_judgments_unique').on(table.tenantId, table.contextHash, table.termNorm),
    check('ads_term_judgments_verdict_check', sql`${table.verdict} IN ('relacionado', 'ajeno', 'dudoso')`)
  ]
);

/** Lote de términos de una cuenta (TER-01): se crea según la cadencia del nivel del cliente y se cierra al decidirlo todo. */
export const adsTermBatches = pgTable(
  'ads_term_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    periodFrom: date('period_from').notNull(),
    periodTo: date('period_to').notNull(),
    status: varchar('status', { length: 12 }).notNull().default('abierto'),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
    calibration: jsonb('calibration').$type<Record<string, unknown>>().notNull().default({}),
    closedAt: timestamp('closed_at')
  },
  (table) => [
    index('ads_term_batches_account_idx').on(table.tenantId, table.accountId, table.createdAt),
    uniqueIndex('ads_term_batches_one_open').on(table.accountId).where(sql`${table.status} = 'abierto'`),
    check('ads_term_batches_status_check', sql`${table.status} IN ('abierto', 'cerrado', 'sustituido')`)
  ]
);
export type AdsTermBatchRow = typeof adsTermBatches.$inferSelect;

/** Propuesta de un lote: una negativa (texto, concordancia y nivel) con su decisión y su cierre por el historial. */
export const adsTermProposals = pgTable(
  'ads_term_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => adsTermBatches.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 20 }).notNull().default('negativa'),
    motive: varchar('motive', { length: 24 }).notNull(),
    risk: varchar('risk', { length: 4 }).notNull().default('R1'),
    text: varchar('text', { length: 300 }).notNull(),
    matchType: varchar('match_type', { length: 8 }).notNull(),
    level: varchar('level', { length: 10 }).notNull().default('campana'),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }),
    termNorms: jsonb('term_norms').$type<string[]>().notNull().default([]),
    cost: decimal('cost', { precision: 14, scale: 2 }).notNull().default('0'),
    clicks: integer('clicks').notNull().default(0),
    conversions: decimal('conversions', { precision: 14, scale: 4 }).notNull().default('0'),
    currency: varchar('currency', { length: 3 }),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    decision: varchar('decision', { length: 12 }).notNull().default('pendiente'),
    decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at'),
    decisionReason: varchar('decision_reason', { length: 300 }),
    appliedAt: timestamp('applied_at'),
    appliedEvent: varchar('applied_event', { length: 300 }),
    appliedByEmail: varchar('applied_by_email', { length: 255 }),
    reviewOn: date('review_on'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_term_proposals_batch_idx').on(table.batchId),
    index('ads_term_proposals_account_idx').on(table.tenantId, table.accountId, table.decision),
    check('ads_term_proposals_kind_check', sql`${table.kind} IN ('negativa', 'revisar_negativa')`),
    check('ads_term_proposals_match_check', sql`${table.matchType} IN ('EXACT', 'PHRASE')`),
    check('ads_term_proposals_level_check', sql`${table.level} IN ('campana', 'grupo', 'cuenta')`),
    check('ads_term_proposals_decision_check', sql`${table.decision} IN ('pendiente', 'aprobada', 'excluida')`)
  ]
);
export type AdsTermProposalRow = typeof adsTermProposals.$inferSelect;

/** Listas de la cuenta que mantiene el gestor: lo que el cliente no ofrece y los términos protegidos a mano. */
export const adsTermRules = pgTable(
  'ads_term_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 12 }).notNull(),
    value: varchar('value', { length: 200 }).notNull(),
    valueNorm: varchar('value_norm', { length: 200 }).notNull(),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [unique('ads_term_rules_unique').on(table.accountId, table.kind, table.valueNorm), check('ads_term_rules_kind_check', sql`${table.kind} IN ('no_ofrece', 'protegido')`)]
);

/** Estado de los términos de cada cuenta: la fuente (MED-00 de términos), la simulación previa y la cadencia del lote. */
export const adsTermAccounts = pgTable(
  'ads_term_accounts',
  {
    accountId: uuid('account_id')
      .primaryKey()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    lastOkAt: timestamp('last_ok_at'),
    lastAttemptAt: timestamp('last_attempt_at'),
    lastError: text('last_error'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    lastDataDate: date('last_data_date'),
    historyFrom: date('history_from'),
    extraOkAt: jsonb('extra_ok_at').$type<Record<string, string>>().notNull().default({}),
    extraErrors: jsonb('extra_errors').$type<Record<string, string>>().notNull().default({}),
    calibration: jsonb('calibration').$type<Record<string, unknown>>().notNull().default({}),
    calibratedAt: timestamp('calibrated_at'),
    nextBatchOn: date('next_batch_on'),
    lastBatchAt: timestamp('last_batch_at'),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [index('ads_term_accounts_tenant_idx').on(table.tenantId)]
);
export type AdsTermAccountRow = typeof adsTermAccounts.$inferSelect;

// --- Google Ads, paso 5 (29 nov 2026, migración 0087; docs/ads/DISENO-TECNICO-ADS.md §15): lo que no se ve desde las
// métricas de campaña. Cierres del cliente (EST-10) y casos de oro (APR-06). Candidatas al núcleo, como ads_client_facts.

/** Cierre del cliente (vacaciones, fiestas, baja): silencia alarmas y vigila que los anuncios no sigan gastando. */
export const adsClosures = pgTable(
  'ads_closures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    startsOn: date('starts_on').notNull(),
    endsOn: date('ends_on').notNull(),
    reason: varchar('reason', { length: 200 }).notNull(),
    // pausar | solo_formulario | seguir (el cliente quiere seguir anunciando: no se avisa)
    plan: varchar('plan', { length: 16 }).notNull().default('pausar'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_closures_account_idx').on(table.accountId, table.endsOn),
    check('ads_closures_plan_check', sql`${table.plan} IN ('pausar', 'solo_formulario', 'seguir')`),
    check('ads_closures_dates_check', sql`${table.endsOn} >= ${table.startsOn}`)
  ]
);
export type AdsClosureRow = typeof adsClosures.$inferSelect;

/** Caso de oro (APR-06): incidente con desenlace conocido, para examinar al motor antes de enviar avisos. */
export const adsGoldenCases = pgTable(
  'ads_golden_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => adsAccounts.id, { onDelete: 'set null' }),
    findingId: uuid('finding_id').references(() => adsFindings.id, { onDelete: 'set null' }),
    catalogRef: varchar('catalog_ref', { length: 40 }),
    expectedKind: varchar('expected_kind', { length: 32 }),
    // acierto | falsa_alarma | se_escapo
    caseType: varchar('case_type', { length: 14 }).notNull(),
    title: varchar('title', { length: 300 }).notNull(),
    occurredOn: date('occurred_on').notNull(),
    outcome: text('outcome').notNull(),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull().default({}),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_golden_cases_tenant_idx').on(table.tenantId, table.createdAt),
    uniqueIndex('ads_golden_cases_finding_unique').on(table.findingId).where(sql`${table.findingId} IS NOT NULL`),
    check('ads_golden_cases_type_check', sql`${table.caseType} IN ('acierto', 'falsa_alarma', 'se_escapo')`)
  ]
);
export type AdsGoldenCaseRow = typeof adsGoldenCases.$inferSelect;

// --- Google Ads · paso 7: revisión, cierre de mes, previsión e informe al cliente (29 nov 2026, migración 0089;
// docs/ads/DISENO-TECNICO-ADS.md «Paso revision»). Nada escribe en Google Ads ni envía nada al cliente por sí solo.

/** Cierre de mes por cuenta (INF-07): «previo» desde el día −5 con la proyección; «final» desde el día 1 del siguiente. */
export const adsMonthCloses = pgTable(
  'ads_month_closes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    month: date('month').notNull(),
    stage: varchar('stage', { length: 10 }).notNull().default('previo'),
    status: varchar('status', { length: 10 }).notNull().default('borrador'),
    currency: varchar('currency', { length: 3 }),
    spend: decimal('spend', { precision: 14, scale: 2 }).notNull().default('0'),
    projection: decimal('projection', { precision: 14, scale: 2 }),
    referenceAmount: decimal('reference_amount', { precision: 14, scale: 2 }),
    referenceMode: varchar('reference_mode', { length: 12 }),
    bandMin: decimal('band_min', { precision: 14, scale: 2 }),
    bandMax: decimal('band_max', { precision: 14, scale: 2 }),
    deviation: decimal('deviation', { precision: 8, scale: 4 }),
    verdict: varchar('verdict', { length: 16 }),
    conversions: decimal('conversions', { precision: 14, scale: 4 }).notNull().default('0'),
    cpl: decimal('cpl', { precision: 14, scale: 2 }),
    targetCpl: decimal('target_cpl', { precision: 14, scale: 2 }),
    targetKind: varchar('target_kind', { length: 12 }),
    complete: boolean('complete').notNull().default(false),
    missingDays: integer('missing_days').notNull().default(0),
    invoiceAmount: decimal('invoice_amount', { precision: 14, scale: 2 }),
    proposal: jsonb('proposal').$type<Record<string, unknown>>().notNull().default({}),
    valueLog: jsonb('value_log').$type<Record<string, unknown>>().notNull().default({}),
    notes: text('notes'),
    closedBy: integer('closed_by').references(() => users.id, { onDelete: 'set null' }),
    closedAt: timestamp('closed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_month_closes_unique').on(table.accountId, table.month),
    index('ads_month_closes_tenant_idx').on(table.tenantId, table.month),
    check('ads_month_closes_stage_check', sql`${table.stage} IN ('previo', 'final')`),
    check('ads_month_closes_status_check', sql`${table.status} IN ('borrador', 'cerrado')`),
    check('ads_month_closes_verdict_check', sql`${table.verdict} IS NULL OR ${table.verdict} IN ('en_banda', 'por_encima', 'por_debajo', 'sin_referencia')`)
  ]
);
export type AdsMonthCloseRow = typeof adsMonthCloses.$inferSelect;

/** Previsión del mes por cuenta (PLAN-01): rango P10-P50-P90 y, cerrado el mes, su error publicado. */
export const adsForecasts = pgTable(
  'ads_forecasts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    month: date('month').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    spendPlanned: decimal('spend_planned', { precision: 14, scale: 2 }),
    p10: decimal('p10', { precision: 14, scale: 2 }),
    p50: decimal('p50', { precision: 14, scale: 2 }),
    p90: decimal('p90', { precision: 14, scale: 2 }),
    method: varchar('method', { length: 40 }).notNull(),
    inputs: jsonb('inputs').$type<Record<string, unknown>>().notNull().default({}),
    note: text('note'),
    actual: decimal('actual', { precision: 14, scale: 4 }),
    actualSpend: decimal('actual_spend', { precision: 14, scale: 2 }),
    errorPct: decimal('error_pct', { precision: 8, scale: 4 }),
    inRange: boolean('in_range'),
    scoredAt: timestamp('scored_at')
  },
  (table) => [unique('ads_forecasts_unique').on(table.accountId, table.month), index('ads_forecasts_tenant_idx').on(table.tenantId, table.month)]
);
export type AdsForecastRow = typeof adsForecasts.$inferSelect;

/** Informe mensual al cliente (INF-03): borrador que revisa una persona; sale solo por la aprobación del núcleo. */
export const adsClientReports = pgTable(
  'ads_client_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    month: date('month').notNull(),
    status: varchar('status', { length: 14 }).notNull().default('borrador'),
    subject: varchar('subject', { length: 300 }).notNull(),
    body: text('body').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    edited: boolean('edited').notNull().default(false),
    generatedAt: timestamp('generated_at').notNull().defaultNow(),
    editedBy: integer('edited_by').references(() => users.id, { onDelete: 'set null' }),
    editedAt: timestamp('edited_at'),
    messageId: uuid('message_id'),
    sentToApprovalAt: timestamp('sent_to_approval_at'),
    sentBy: integer('sent_by').references(() => users.id, { onDelete: 'set null' })
  },
  (table) => [
    unique('ads_client_reports_unique').on(table.accountId, table.month),
    index('ads_client_reports_tenant_idx').on(table.tenantId, table.month),
    check('ads_client_reports_status_check', sql`${table.status} IN ('borrador', 'en_aprobacion', 'descartado')`)
  ]
);
export type AdsClientReportRow = typeof adsClientReports.$inferSelect;

/** Pendientes del cliente (7.7): qué se le pidió, cuándo y a quién. Salen en el guion (punto 6) y en el informe. */
export const adsClientPendings = pgTable(
  'ads_client_pendings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 16 }).notNull(),
    title: varchar('title', { length: 300 }).notNull(),
    askedOn: date('asked_on').notNull(),
    askedTo: varchar('asked_to', { length: 120 }),
    dueOn: date('due_on'),
    status: varchar('status', { length: 12 }).notNull().default('abierto'),
    resolvedAt: timestamp('resolved_at'),
    note: text('note'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_client_pendings_account_idx').on(table.accountId, table.status),
    check('ads_client_pendings_kind_check', sql`${table.kind} IN ('landing', 'acceso', 'marcar_leads', 'presupuesto', 'textos', 'datos', 'otro')`),
    check('ads_client_pendings_status_check', sql`${table.status} IN ('abierto', 'hecho', 'descartado')`)
  ]
);
export type AdsClientPendingRow = typeof adsClientPendings.$inferSelect;

/** Minutos dedicados a cada cuenta (AGE-01/AGE-04): la revisión, el informe, el cierre, una reunión. */
export const adsTimeLog = pgTable(
  'ads_time_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    day: date('day').notNull(),
    minutes: integer('minutes').notNull(),
    kind: varchar('kind', { length: 12 }).notNull(),
    note: varchar('note', { length: 200 }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_time_log_account_idx').on(table.accountId, table.day),
    check('ads_time_log_kind_check', sql`${table.kind} IN ('revision', 'informe', 'cierre', 'reunion', 'terminos', 'otro')`),
    check('ads_time_log_minutes_check', sql`${table.minutes} > 0 AND ${table.minutes} <= 600`)
  ]
);

// --- Google Ads · escritura (29 nov 2026, migración 0090; docs/ads/DISENO-TECNICO-ADS.md «Paso escritura») -----------------
// Escrituras acotadas del paquete C: negativas aprobadas con un clic (decisión 9) y pausa de emergencia por página caída
// (decisión 10a). Todo apagado por defecto; credencial de escritura propia (la de lectura nunca se sube de rol).

/** Interruptores, límites y credencial de escritura de la cuenta de la herramienta. */
export const adsWriteSettings = pgTable('ads_write_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  writesEnabled: boolean('writes_enabled').notNull().default(false),
  negativesEnabled: boolean('negatives_enabled').notNull().default(false),
  pauseEnabled: boolean('pause_enabled').notNull().default(false),
  maxNegativesPerClick: integer('max_negatives_per_click').notNull().default(100),
  maxPausesPerDay: integer('max_pauses_per_day').notNull().default(3),
  controlUrl: varchar('control_url', { length: 300 }).notNull().default('https://www.google.com/'),
  writerUserIds: jsonb('writer_user_ids').$type<number[]>().notNull().default([]),
  writeCredentialsEncrypted: text('write_credentials_encrypted'),
  writeCredentialsIv: varchar('write_credentials_iv', { length: 64 }),
  writeCredentialsHint: varchar('write_credentials_hint', { length: 200 }),
  writeCredentialsEmail: varchar('write_credentials_email', { length: 255 }),
  writeCredentialsAddedAt: timestamp('write_credentials_added_at'),
  enabledBy: integer('enabled_by').references(() => users.id, { onDelete: 'set null' }),
  enabledAt: timestamp('enabled_at'),
  updatedBy: varchar('updated_by', { length: 120 }),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
});
export type AdsWriteSettingsRow = typeof adsWriteSettings.$inferSelect;

/** Interruptor de escritura por cuenta de Ads (apagado por defecto). */
export const adsWriteAccounts = pgTable(
  'ads_write_accounts',
  {
    accountId: uuid('account_id')
      .primaryKey()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').notNull().default(false),
    ppcEnabled: boolean('ppc_enabled').notNull().default(false),
    clientNotifiedOn: date('client_notified_on'),
    updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [index('ads_write_accounts_tenant_idx').on(table.tenantId)]
);

/** Registro de cada escritura en Google Ads: qué, quién la pidió, qué aprobación la respalda, respuesta y cómo deshacerla. */
export const adsWriteLog = pgTable(
  'ads_write_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    origin: varchar('origin', { length: 20 }).notNull(),
    lane: varchar('lane', { length: 10 }).notNull(),
    status: varchar('status', { length: 12 }).notNull().default('enviando'),
    simulated: boolean('simulated').notNull().default(false),
    summary: varchar('summary', { length: 300 }).notNull(),
    requests: jsonb('requests').$type<{ service: string; operations: Record<string, unknown>[] }[]>().notNull().default([]),
    responses: jsonb('responses').$type<Record<string, unknown>[]>().notNull().default([]),
    resources: jsonb('resources').$type<Record<string, string>>().notNull().default({}),
    undo: jsonb('undo').$type<{ service: string; operations: Record<string, unknown>[] }[]>().notNull().default([]),
    proposalIds: jsonb('proposal_ids').$type<string[]>().notNull().default([]),
    operations: integer('operations').notNull().default(0),
    error: text('error'),
    requestedBy: integer('requested_by').references(() => users.id, { onDelete: 'set null' }),
    approval: varchar('approval', { length: 300 }).notNull(),
    undoOf: uuid('undo_of'),
    undoneAt: timestamp('undone_at'),
    undoneBy: integer('undone_by').references(() => users.id, { onDelete: 'set null' }),
    // 30 nov 2026 (0098): billete con el que se confirmó y quién lo confirmó.
    confirmationId: uuid('confirmation_id'),
    confirmedBy: integer('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    finishedAt: timestamp('finished_at')
  },
  (table) => [
    uniqueIndex('ads_ppc_confirmation_once').on(table.confirmationId).where(sql`${table.origin}='ppc'`),
    index('ads_write_log_account_idx').on(table.tenantId, table.accountId, table.createdAt),
    uniqueIndex('ads_write_log_one_inflight').on(table.accountId, table.lane).where(sql`${table.status} = 'enviando'`),
    uniqueIndex('ads_trial_once').on(table.accountId).where(sql`${table.lane}='lab' AND ${table.status} IN ('enviando','incierta','aplicada')`),
    uniqueIndex('ads_fixture_once').on(table.accountId,table.origin).where(sql`${table.lane}='ensayo' AND ${table.status} IN ('enviando','incierta','aplicada')`),
    check('ads_write_log_origin_check', sql`${table.origin} IN ('negativas', 'deshacer', 'pausa_emergencia', 'reanudar', 'alta_lab', 'crear_prueba', 'retirar_prueba', 'ppc')`),
    check('ads_write_log_lane_check', sql`${table.lane} IN ('negativas', 'pausa', 'lab', 'ensayo', 'ppc')`),
    check('ads_write_log_status_check', sql`${table.status} IN ('enviando', 'aplicada', 'fallida', 'incierta', 'simulada')`)
  ]
);
export type AdsWriteLogRow = typeof adsWriteLog.$inferSelect;

/** Listas de exclusión creadas por la herramienta (una por campaña): la herramienta solo toca estas, nunca las de personas. */
export const adsWriteLists = pgTable(
  'ads_write_lists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    sharedSetResource: varchar('shared_set_resource', { length: 300 }).notNull(),
    campaignLinkResource: varchar('campaign_link_resource', { length: 300 }),
    createdWriteId: uuid('created_write_id'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [unique('ads_write_lists_unique').on(table.accountId, table.campaignNativeId)]
);

/** Pausas de emergencia por página caída (decisión 10a): evidencia, reanudación confirmada y su registro. */
export const adsEmergencyPauses = pgTable(
  'ads_emergency_pauses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
    campaignName: varchar('campaign_name', { length: 255 }),
    landingIds: jsonb('landing_ids').$type<string[]>().notNull().default([]),
    urls: jsonb('urls').$type<string[]>().notNull().default([]),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    status: varchar('status', { length: 14 }).notNull().default('activa'),
    okChecks: jsonb('ok_checks').$type<Record<string, { ok: number; seenAt: string | null }>>().notNull().default({}),
    pausedAt: timestamp('paused_at').notNull().defaultNow(),
    pauseWriteId: uuid('pause_write_id'),
    resumedAt: timestamp('resumed_at'),
    resumeWriteId: uuid('resume_write_id'),
    closedReason: varchar('closed_reason', { length: 300 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_emergency_pauses_tenant_idx').on(table.tenantId, table.status, table.pausedAt),
    uniqueIndex('ads_emergency_pauses_one_active').on(table.accountId, table.campaignNativeId).where(sql`${table.status} = 'activa'`),
    check('ads_emergency_pauses_status_check', sql`${table.status} IN ('activa', 'reanudada', 'no_reanudada', 'anulada', 'caducada')`)
  ]
);
export type AdsEmergencyPauseRow = typeof adsEmergencyPauses.$inferSelect;

// ---------------------------------------------------------------------------------------------------------------------
// Ads · leads (paquete D; pasos 0b, 8 y 9; 29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md «Paso leads»). Migración 0091,
// aditiva. Todo apagado por defecto: «consulta legal hecha» (cuenta) y «cliente autorizado» (por cliente); el sector
// sensible bloquea la subida. Datos personales seudonimizados: identificadores de clic solo con consentimiento concedido,
// plazo de conservación y supresión.
// ---------------------------------------------------------------------------------------------------------------------

/** Ajustes de leads de la cuenta: el interruptor legal, la credencial aparte de la Data Manager API (cifrada) y los valores. */
export const adsLeadSettings = pgTable('ads_lead_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  legalDone: boolean('legal_done').notNull().default(false),
  legalBy: varchar('legal_by', { length: 120 }),
  legalAt: timestamp('legal_at'),
  legalNote: text('legal_note'),
  dmKeyEncrypted: text('dm_key_encrypted'),
  dmKeyIv: varchar('dm_key_iv', { length: 64 }),
  dmKeyHint: varchar('dm_key_hint', { length: 200 }),
  retentionMonths: integer('retention_months').notNull().default(13),
  planPerWeek: integer('plan_per_week').notNull().default(2),
  qualifiedValue: decimal('qualified_value', { precision: 14, scale: 2 }).notNull().default('1'),
  currency: varchar('currency', { length: 3 }).notNull().default('EUR'),
  updatedBy: varchar('updated_by', { length: 120 }),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
});
export type AdsLeadSettingsRow = typeof adsLeadSettings.$inferSelect;

/** Interruptores por cliente: autorización, sector sensible, lista semanal y subida. */
export const adsLeadClients = pgTable(
  'ads_lead_clients',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    authorized: boolean('authorized').notNull().default(false),
    authorizedBy: varchar('authorized_by', { length: 120 }),
    authorizedAt: timestamp('authorized_at'),
    authorizationNote: text('authorization_note'),
    revokedAt: timestamp('revoked_at'),
    purgeHoldNote: text('purge_hold_note'),
    sensitive: boolean('sensitive'),
    sensitiveBy: varchar('sensitive_by', { length: 120 }),
    sensitiveNote: text('sensitive_note'),
    sensitiveCaptureAllowed: boolean('sensitive_capture_allowed').notNull().default(false),
    weeklyList: boolean('weekly_list').notNull().default(false),
    uploadEnabled: boolean('upload_enabled').notNull().default(false),
    uploadEnabledBy: varchar('upload_enabled_by', { length: 120 }),
    uploadEnabledAt: timestamp('upload_enabled_at'),
    uploadAccountId: uuid('upload_account_id').references(() => adsAccounts.id, { onDelete: 'set null' }),
    actionQualified: varchar('action_qualified', { length: 200 }),
    actionSale: varchar('action_sale', { length: 200 }),
    primaryConfirmedAt: timestamp('primary_confirmed_at'),
    nativeOffConfirmed: boolean('native_off_confirmed').notNull().default(false),
    testConsentAt: timestamp('test_consent_at'),
    captureVerifiedAt: timestamp('capture_verified_at'),
    captureCheck: jsonb('capture_check').$type<Record<string, unknown>>().notNull().default({}),
    updatedBy: varchar('updated_by', { length: 120 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [primaryKey({ name: 'ads_lead_clients_pk', columns: [table.tenantId, table.clientId] })]
);
export type AdsLeadClientRow = typeof adsLeadClients.$inferSelect;

/** Enlace lead ↔ clic (uno por lead de cliente autorizado). Se borra con el lead del núcleo (cascada). */
export const adsLeadLinks = pgTable(
  'ads_lead_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => clientLeads.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => adsAccounts.id, { onDelete: 'set null' }),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }),
    campaignBy: varchar('campaign_by', { length: 8 }),
    // google | microsoft | meta | ninguna
    platform: varchar('platform', { length: 10 }).notNull().default('ninguna'),
    hasClickId: boolean('has_click_id').notNull().default(false),
    // Solo con consentimiento concedido y sin bloqueo de sector sensible.
    gclid: varchar('gclid', { length: 300 }),
    gbraid: varchar('gbraid', { length: 300 }),
    wbraid: varchar('wbraid', { length: 300 }),
    clickAt: timestamp('click_at'),
    utm: jsonb('utm').$type<Record<string, string>>().notNull().default({}),
    consent: varchar('consent', { length: 8 }).notNull().default('unknown'),
    personalization: varchar('personalization', { length: 8 }).notNull().default('unknown'),
    submittedAt: timestamp('submitted_at').notNull(),
    stage: varchar('stage', { length: 12 }).notNull().default('nuevo'),
    invalidReason: varchar('invalid_reason', { length: 12 }),
    stageSource: varchar('stage_source', { length: 8 }),
    stageBy: varchar('stage_by', { length: 120 }),
    stageAt: timestamp('stage_at'),
    value: decimal('value', { precision: 14, scale: 2 }),
    currency: varchar('currency', { length: 3 }),
    service: varchar('service', { length: 120 }),
    isTest: boolean('is_test').notNull().default(false),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_lead_links_lead_unique').on(table.leadId),
    index('ads_lead_links_client_idx').on(table.clientId, table.submittedAt),
    index('ads_lead_links_expires_idx').on(table.expiresAt),
    check('ads_lead_links_stage_check', sql`${table.stage} IN ('nuevo', 'valido', 'cualificado', 'venta', 'no_valido')`),
    check('ads_lead_links_consent_check', sql`${table.consent} IN ('granted', 'denied', 'unknown') AND ${table.personalization} IN ('granted', 'denied', 'unknown')`),
    check('ads_lead_links_reason_check', sql`${table.invalidReason} IS NULL OR ${table.invalidReason} IN ('spam', 'fuera_zona', 'no_ofrece', 'duplicado', 'otro')`)
  ]
);
export type AdsLeadLinkRow = typeof adsLeadLinks.$inferSelect;

// ---------------------------------------------------------------------------
// Etapas de GoHighLevel en Ads (ADS-17-STORE, 17 dic 2026; migración 0115, aditiva). Configuración por tenant + cliente +
// embudo, secreto del workflow (solo su hash) y eventos mínimos pseudonimizados: ni contacto, ni subcuenta, ni id de
// oportunidad en claro. Nada de esto cambia la marca del lead ni sube nada a Google. Lógica: lib/ads/stages/store.ts.
// ---------------------------------------------------------------------------

/** Embudo de GoHighLevel que Ads escucha para un cliente: etapas permitidas y su significado. */
export const adsGhlStageConfigs = pgTable(
  'ads_ghl_stage_configs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    pipelineId: varchar('pipeline_id', { length: 128 }).notNull(),
    steps: jsonb('steps').$type<{ id: string; label: string; kind: 'step' | 'qualified' | 'won' }[]>().notNull().default([]),
    enabled: boolean('enabled').notNull().default(false),
    version: integer('version').notNull().default(1),
    updatedBy: varchar('updated_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [unique('ads_ghl_stage_configs_unique').on(table.tenantId, table.clientId, table.pipelineId)]
);
export type AdsGhlStageConfigRow = typeof adsGhlStageConfigs.$inferSelect;

/** Secreto del workflow de un cliente: solo el hash SHA-256. Uno activo como mucho; rotar revoca el anterior. */
export const adsGhlStageSecrets = pgTable(
  'ads_ghl_stage_secrets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    secretHash: varchar('secret_hash', { length: 64 }).notNull(),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    revokedAt: timestamp('revoked_at'),
    revokedBy: varchar('revoked_by', { length: 120 })
  },
  (table) => [
    uniqueIndex('ads_ghl_stage_secrets_active_uq').on(table.tenantId, table.clientId).where(sql`${table.revokedAt} IS NULL`),
    index('ads_ghl_stage_secrets_client_idx').on(table.tenantId, table.clientId)
  ]
);

/** Evento de etapa recibido. Claves pseudónimas (HMAC); se borra al caducar, con su embudo o con el cliente. */
export const adsGhlStageEvents = pgTable(
  'ads_ghl_stage_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    configId: uuid('config_id')
      .notNull()
      .references(() => adsGhlStageConfigs.id, { onDelete: 'cascade' }),
    stageId: varchar('stage_id', { length: 128 }).notNull(),
    // open | won | lost | abandoned
    status: varchar('status', { length: 10 }).notNull(),
    opportunityKey: varchar('opportunity_key', { length: 64 }).notNull(),
    eventKey: varchar('event_key', { length: 64 }),
    contentKey: varchar('content_key', { length: 64 }).notNull(),
    occurredAt: timestamp('occurred_at').notNull(),
    // exact (fecha del emisor) | observed (hora de recepción)
    timeSource: varchar('time_source', { length: 8 }).notNull(),
    // signed | workflow
    authKind: varchar('auth_kind', { length: 8 }).notNull(),
    leadLinkId: uuid('lead_link_id').references(() => adsLeadLinks.id, { onDelete: 'set null' }),
    // exacto | heredado | sin_envio | no_encontrado | ambiguo
    match: varchar('match', { length: 14 }).notNull().default('sin_envio'),
    receivedAt: timestamp('received_at').notNull().defaultNow(),
    expiresAt: timestamp('expires_at').notNull()
  },
  (table) => [
    unique('ads_ghl_stage_events_content_unique').on(table.tenantId, table.clientId, table.contentKey),
    uniqueIndex('ads_ghl_stage_events_event_uq').on(table.tenantId, table.clientId, table.eventKey).where(sql`${table.eventKey} IS NOT NULL`),
    index('ads_ghl_stage_events_config_idx').on(table.clientId, table.configId, table.occurredAt),
    index('ads_ghl_stage_events_opp_idx').on(table.clientId, table.opportunityKey, table.occurredAt),
    index('ads_ghl_stage_events_expires_idx').on(table.expiresAt),
    check('ads_ghl_stage_events_status_check', sql`${table.status} IN ('open', 'won', 'lost', 'abandoned')`),
    check('ads_ghl_stage_events_time_check', sql`${table.timeSource} IN ('exact', 'observed') AND ${table.authKind} IN ('signed', 'workflow')`),
    check('ads_ghl_stage_events_match_check', sql`${table.match} IN ('exacto', 'heredado', 'sin_envio', 'no_encontrado', 'ambiguo')`)
  ]
);
export type AdsGhlStageEventRow = typeof adsGhlStageEvents.$inferSelect;

/** Lista semanal «¿cuáles eran buenos?» (NEG-05): borrador, envío por el núcleo, respuesta y marcas confirmadas. */
export const adsLeadLists = pgTable(
  'ads_lead_lists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    week: date('week').notNull(),
    // borrador | enviada | respondida | cerrada | descartada
    status: varchar('status', { length: 12 }).notNull().default('borrador'),
    items: jsonb('items').$type<{ n: number; leadId: string; at: string; formName: string | null; page: string | null; channel: string }[]>().notNull().default([]),
    omitted: integer('omitted').notNull().default(0),
    subject: varchar('subject', { length: 300 }).notNull(),
    body: text('body').notNull(),
    messageId: uuid('message_id'),
    sentBy: varchar('sent_by', { length: 120 }),
    sentAt: timestamp('sent_at'),
    replyText: text('reply_text'),
    repliedAt: timestamp('replied_at'),
    suggestion: jsonb('suggestion').$type<Record<string, number[]>>().notNull().default({}),
    confirmedBy: varchar('confirmed_by', { length: 120 }),
    confirmedAt: timestamp('confirmed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_lead_lists_week_unique').on(table.clientId, table.week),
    index('ads_lead_lists_message_idx').on(table.messageId),
    check('ads_lead_lists_status_check', sql`${table.status} IN ('borrador', 'enviada', 'respondida', 'cerrada', 'descartada')`)
  ]
);
export type AdsLeadListRow = typeof adsLeadLists.$inferSelect;

/** Cada subida a Google (Data Manager API): idempotente por (enlace, tipo) y por transaction_id. */
export const adsLeadUploads = pgTable(
  'ads_lead_uploads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => adsAccounts.id, { onDelete: 'set null' }),
    linkId: uuid('link_id').references(() => adsLeadLinks.id, { onDelete: 'set null' }),
    kind: varchar('kind', { length: 12 }).notNull(),
    actionResource: varchar('action_resource', { length: 200 }),
    transactionId: varchar('transaction_id', { length: 64 }).notNull(),
    eventAt: timestamp('event_at'),
    value: decimal('value', { precision: 14, scale: 2 }),
    currency: varchar('currency', { length: 3 }),
    // pendiente | enviada | confirmada | error | desconocido | simulada | rechazada_validacion | sin_consentimiento | filtrada_spam
    status: varchar('status', { length: 22 }).notNull().default('pendiente'),
    reason: text('reason'),
    validateOnly: boolean('validate_only').notNull().default(false),
    requestId: varchar('request_id', { length: 200 }),
    batchKey: varchar('batch_key', { length: 80 }),
    sentAt: timestamp('sent_at'),
    confirmedAt: timestamp('confirmed_at'),
    suppressedNote: text('suppressed_note'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_lead_uploads_link_kind_unique').on(table.linkId, table.kind),
    unique('ads_lead_uploads_tx_unique').on(table.tenantId, table.transactionId),
    index('ads_lead_uploads_account_idx').on(table.accountId, table.eventAt),
    check('ads_lead_uploads_kind_check', sql`${table.kind} IN ('cualificado', 'venta')`),
    check('ads_lead_uploads_status_check', sql`${table.status} IN ('pendiente', 'enviada', 'confirmada', 'error', 'desconocido', 'simulada', 'rechazada_validacion', 'sin_consentimiento', 'filtrada_spam')`)
  ]
);
export type AdsLeadUploadRow = typeof adsLeadUploads.$inferSelect;

/** Conciliación diaria de lo subido frente a lo que cuenta Google, por cuenta y acción. */
export const adsLeadReconciliations = pgTable(
  'ads_lead_reconciliations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    actionResource: varchar('action_resource', { length: 200 }).notNull(),
    day: date('day').notNull(),
    windowFrom: date('window_from').notNull(),
    windowTo: date('window_to').notNull(),
    sent: integer('sent').notNull().default(0),
    noConsent: integer('no_consent').notNull().default(0),
    counted: decimal('counted', { precision: 14, scale: 4 }),
    ratio: decimal('ratio', { precision: 8, scale: 4 }),
    alert: varchar('alert', { length: 6 }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [unique('ads_lead_reconciliations_unique').on(table.accountId, table.actionResource, table.day)]
);

/** Plan de saneamiento de la medición por tandas (paso 8; decisión 13). Una acción abierta por cuenta. */
export const adsMeasurementPlan = pgTable(
  'ads_measurement_plan',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 30 }).notNull(),
    recipe: varchar('recipe', { length: 10 }).notNull(),
    week: date('week').notNull(),
    position: integer('position').notNull().default(1),
    title: varchar('title', { length: 300 }).notNull(),
    detail: text('detail').notNull(),
    oneAction: text('one_action').notNull(),
    changesReport: boolean('changes_report').notNull().default(false),
    // propuesta | aviso_borrador | aviso_enviado | en_paralelo | hecho | descartado
    status: varchar('status', { length: 16 }).notNull().default('propuesta'),
    noticeMessageId: uuid('notice_message_id'),
    oldAction: varchar('old_action', { length: 200 }),
    newAction: varchar('new_action', { length: 200 }),
    parallelFrom: date('parallel_from'),
    parallelUntil: date('parallel_until'),
    note: text('note'),
    decidedBy: varchar('decided_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_measurement_plan_account_idx').on(table.accountId, table.status),
    check('ads_measurement_plan_status_check', sql`${table.status} IN ('propuesta', 'aviso_borrador', 'aviso_enviado', 'en_paralelo', 'hecho', 'descartado')`),
    check('ads_measurement_plan_recipe_check', sql`${table.recipe} IN ('degradar', 'sustituir', 'tarea')`)
  ]
);
export type AdsMeasurementPlanRow = typeof adsMeasurementPlan.$inferSelect;

// --- Google Ads · paso 10 y paso final: planificación, landing, anuncios, propuestas R2, estadística entre cuentas y
// aprendizaje (29 nov 2026, migración 0092; docs/ads/DISENO-TECNICO-ADS.md, «Paso planificacion»). Todo es lectura. -------

/** Datos de planificación por cuenta y grupo (consultas aisladas). */
export const adsPlanData = pgTable(
  'ads_plan_data',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 30 }).notNull(),
    ok: boolean('ok').notNull().default(false),
    error: text('error'),
    syncedAt: timestamp('synced_at').notNull().defaultNow(),
    dataFrom: date('data_from'),
    dataTo: date('data_to'),
    data: jsonb('data').$type<unknown>().notNull().default([])
  },
  (table) => [unique('ads_plan_data_unique').on(table.accountId, table.kind), index('ads_plan_data_tenant_idx').on(table.tenantId, table.accountId)]
);
export type AdsPlanDataRow = typeof adsPlanData.$inferSelect;

/** Nivel de calidad guardado a diario (LAN-01). */
export const adsQualityDaily = pgTable(
  'ads_quality_daily',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
    adGroupNativeId: varchar('ad_group_native_id', { length: 24 }).notNull(),
    criterionId: varchar('criterion_id', { length: 24 }).notNull(),
    keywordText: varchar('keyword_text', { length: 300 }).notNull(),
    matchType: varchar('match_type', { length: 12 }),
    qualityScore: smallint('quality_score'),
    creative: varchar('creative', { length: 24 }),
    postClick: varchar('post_click', { length: 24 }),
    predictedCtr: varchar('predicted_ctr', { length: 24 }),
    impressions30d: integer('impressions_30d').notNull().default(0),
    cost30d: decimal('cost_30d', { precision: 14, scale: 2 }).notNull().default('0')
  },
  (table) => [unique('ads_quality_daily_unique').on(table.accountId, table.adGroupNativeId, table.criterionId, table.day), index('ads_quality_daily_account_idx').on(table.accountId, table.day)]
);

/** Simulaciones de presupuesto y objetivo de Google, guardadas cada día. */
export const adsSimulationDaily = pgTable(
  'ads_simulation_daily',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
    day: date('day').notNull(),
    simType: varchar('sim_type', { length: 20 }).notNull(),
    startDate: date('start_date'),
    endDate: date('end_date'),
    points: jsonb('points').$type<{ budget: number | null; target: number | null; cost: number; conversions: number; clicks: number; impressions: number }[]>().notNull().default([])
  },
  (table) => [unique('ads_simulation_daily_unique').on(table.accountId, table.campaignNativeId, table.simType, table.day), index('ads_simulation_daily_account_idx').on(table.accountId, table.day)]
);

/** Estado de planificación por cuenta. */
export const adsPlanAccounts = pgTable(
  'ads_plan_accounts',
  {
    accountId: uuid('account_id')
      .primaryKey()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    lastOkAt: timestamp('last_ok_at'),
    lastAttemptAt: timestamp('last_attempt_at'),
    lastError: text('last_error'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    lowVolumeOn: jsonb('low_volume_on').$type<string[]>().notNull().default([]),
    leadQuality: jsonb('lead_quality').$type<{ status: 'ok' | 'mal'; note: string | null; by: string | null; at: string } | null>(),
    sectorKey: varchar('sector_key', { length: 40 }),
    separationReasons: jsonb('separation_reasons').$type<Record<string, string>>().notNull().default({}),
    state: jsonb('state').$type<Record<string, unknown>>().notNull().default({}),
    nextReviewOn: date('next_review_on'),
    lastReviewAt: timestamp('last_review_at'),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [index('ads_plan_accounts_tenant_idx').on(table.tenantId)]
);
export type AdsPlanAccountRow = typeof adsPlanAccounts.$inferSelect;

/** Revisión de planificación (cuenta × fecha). */
export const adsPlanReviews = pgTable(
  'ads_plan_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    periodFrom: date('period_from').notNull(),
    periodTo: date('period_to').notNull(),
    status: varchar('status', { length: 12 }).notNull().default('abierta'),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
    readAt: timestamp('read_at'),
    readBy: integer('read_by').references(() => users.id, { onDelete: 'set null' })
  },
  (table) => [
    index('ads_plan_reviews_account_idx').on(table.tenantId, table.accountId, table.createdAt),
    uniqueIndex('ads_plan_reviews_one_open').on(table.accountId).where(sql`${table.status} = 'abierta'`),
    check('ads_plan_reviews_status_check', sql`${table.status} IN ('abierta', 'sustituida')`)
  ]
);
export type AdsPlanReviewRow = typeof adsPlanReviews.$inferSelect;

/** Elemento de una revisión de planificación. */
export const adsPlanItems = pgTable(
  'ads_plan_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    reviewId: uuid('review_id')
      .notNull()
      .references(() => adsPlanReviews.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    capability: varchar('capability', { length: 10 }).notNull(),
    section: varchar('section', { length: 14 }).notNull(),
    kind: varchar('kind', { length: 12 }).notNull(),
    status: varchar('status', { length: 14 }).notNull(),
    risk: varchar('risk', { length: 4 }).notNull().default('R0'),
    title: varchar('title', { length: 300 }).notNull(),
    entityKey: varchar('entity_key', { length: 160 }).notNull().default(''),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    exposure: decimal('exposure', { precision: 14, scale: 2 }),
    currency: varchar('currency', { length: 3 }),
    prediction: jsonb('prediction').$type<Record<string, unknown> | null>(),
    priority: integer('priority').notNull().default(0),
    response: varchar('response', { length: 20 }),
    responseReason: varchar('response_reason', { length: 300 }),
    respondedBy: integer('responded_by').references(() => users.id, { onDelete: 'set null' }),
    respondedAt: timestamp('responded_at'),
    appliedAt: timestamp('applied_at'),
    appliedEvent: varchar('applied_event', { length: 300 }),
    history: jsonb('history').$type<Record<string, unknown>[]>().notNull().default([]),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_plan_items_review_idx').on(table.reviewId),
    index('ads_plan_items_account_idx').on(table.tenantId, table.accountId),
    check('ads_plan_items_section_check', sql`${table.section} IN ('margen', 'dinero', 'anuncios', 'planificacion', 'terceros')`),
    check('ads_plan_items_kind_check', sql`${table.kind} IN ('propuesta', 'evidencia', 'oportunidad', 'argumento', 'borrador', 'tarea')`),
    check('ads_plan_items_status_check', sql`${table.status} IN ('mal', 'bien', 'no_comprobado', 'apagada', 'info')`),
    check('ads_plan_items_response_check', sql`${table.response} IS NULL OR ${table.response} IN ('hecho', 'cliente_lo_quiere', 'no_aplica', 'mas_tarde', 'aprobado', 'descartado')`)
  ]
);
export type AdsPlanItemRow = typeof adsPlanItems.$inferSelect;

/** APR-02: propuestas aplicadas, su predicción previa y su resultado medido (memoria de resultados). */
export const adsOutcomes = pgTable(
  'ads_outcomes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    sourceKind: varchar('source_kind', { length: 12 }).notNull(),
    sourceId: uuid('source_id').notNull(),
    capability: varchar('capability', { length: 16 }).notNull(),
    actionKey: varchar('action_key', { length: 60 }).notNull(),
    risk: varchar('risk', { length: 4 }).notNull(),
    title: varchar('title', { length: 300 }).notNull(),
    campaignNativeIds: jsonb('campaign_native_ids').$type<string[]>().notNull().default([]),
    prediction: jsonb('prediction').$type<Record<string, unknown>>().notNull(),
    appliedOn: date('applied_on').notNull(),
    windowDays: integer('window_days').notNull().default(28),
    evalOn: date('eval_on').notNull(),
    status: varchar('status', { length: 12 }).notNull().default('esperando'),
    verdict: varchar('verdict', { length: 16 }),
    controlKind: varchar('control_kind', { length: 16 }),
    measured: jsonb('measured').$type<Record<string, unknown>>().notNull().default({}),
    evaluatedAt: timestamp('evaluated_at'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_outcomes_source_unique').on(table.sourceKind, table.sourceId),
    index('ads_outcomes_tenant_idx').on(table.tenantId, table.status, table.evalOn),
    check('ads_outcomes_source_check', sql`${table.sourceKind} IN ('plan', 'auditoria', 'terminos', 'experimento')`),
    check('ads_outcomes_status_check', sql`${table.status} IN ('esperando', 'evaluado', 'sin_datos')`),
    check('ads_outcomes_verdict_check', sql`${table.verdict} IS NULL OR ${table.verdict} IN ('funciono', 'no_concluyente', 'perjudico')`)
  ]
);
export type AdsOutcomeRow = typeof adsOutcomes.$inferSelect;

/** APR-03: experimentos dentro de una cuenta. */
export const adsExperiments = pgTable(
  'ads_experiments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    planItemId: uuid('plan_item_id').references(() => adsPlanItems.id, { onDelete: 'set null' }),
    capability: varchar('capability', { length: 10 }).notNull(),
    title: varchar('title', { length: 300 }).notNull(),
    metric: varchar('metric', { length: 40 }).notNull(),
    unit: varchar('unit', { length: 12 }).notNull().default('campana'),
    treated: jsonb('treated').$type<string[]>().notNull().default([]),
    control: jsonb('control').$type<string[]>().notNull().default([]),
    seed: varchar('seed', { length: 64 }).notNull(),
    status: varchar('status', { length: 12 }).notNull().default('en_curso'),
    startsOn: date('starts_on').notNull(),
    endsOn: date('ends_on').notNull(),
    result: jsonb('result').$type<Record<string, unknown> | null>(),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [index('ads_experiments_account_idx').on(table.tenantId, table.accountId, table.status), check('ads_experiments_status_check', sql`${table.status} IN ('en_curso', 'terminado', 'cancelado')`)]
);
export type AdsExperimentRow = typeof adsExperiments.$inferSelect;

/** APR-04 y APR-05: referencia del sector (búsqueda de no marca, celdas con 3 o más cuentas). */
export const adsSectorReference = pgTable(
  'ads_sector_reference',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sectorKey: varchar('sector_key', { length: 40 }).notNull(),
    campaignType: varchar('campaign_type', { length: 24 }).notNull(),
    simulated: boolean('simulated').notNull().default(false),
    nAccounts: integer('n_accounts').notNull(),
    periodFrom: date('period_from').notNull(),
    periodTo: date('period_to').notNull(),
    medians: jsonb('medians').$type<Record<string, number | null>>().notNull().default({}),
    prior: jsonb('prior').$type<Record<string, number | null>>().notNull().default({}),
    computedAt: timestamp('computed_at').notNull().defaultNow()
  },
  (table) => [unique('ads_sector_reference_unique').on(table.tenantId, table.sectorKey, table.campaignType, table.simulated)]
);
export type AdsSectorReferenceRow = typeof adsSectorReference.$inferSelect;

// --- Google Ads · paso 6: diagnóstico con el porqué, en modo sombra (29 nov 2026, migración 0088;
// docs/ads/DISENO-TECNICO-ADS.md «Paso diagnostico»). Todo es lectura de Google Ads. ------------------------------------

/** Un diagnóstico por cuenta y día: lo que habría avisado (sombra) o lo que avisó (interruptor encendido). */
export const adsDiagnoses = pgTable(
  'ads_diagnoses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    asOf: date('as_of').notNull(),
    status: varchar('status', { length: 20 }).notNull(),
    kpi: varchar('kpi', { length: 12 }),
    wouldAlert: boolean('would_alert').notNull().default(false),
    fyi: boolean('fyi').notNull().default(false),
    confidence: varchar('confidence', { length: 10 }),
    causeKind: varchar('cause_kind', { length: 40 }),
    title: varchar('title', { length: 300 }).notNull(),
    exposure: decimal('exposure', { precision: 14, scale: 2 }),
    currency: varchar('currency', { length: 3 }),
    diagnosis: jsonb('diagnosis').$type<Record<string, unknown>>().notNull().default({}),
    findingId: uuid('finding_id').references(() => adsFindings.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_diagnoses_unique').on(table.accountId, table.asOf),
    index('ads_diagnoses_tenant_idx').on(table.tenantId, table.asOf),
    check('ads_diagnoses_status_check', sql`${table.status} IN ('sin_anomalia', 'anotado', 'diagnosticado', 'no_concluyente', 'no_comprobado')`)
  ]
);
export type AdsDiagnosisRow = typeof adsDiagnoses.$inferSelect;

/** Puntuación de cada persona sobre un diagnóstico (acertado / no acertado / no sé). */
export const adsDiagnosisScores = pgTable(
  'ads_diagnosis_scores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    diagnosisId: uuid('diagnosis_id')
      .notNull()
      .references(() => adsDiagnoses.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    score: varchar('score', { length: 12 }).notNull(),
    note: varchar('note', { length: 500 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_diagnosis_scores_unique').on(table.diagnosisId, table.userId),
    index('ads_diagnosis_scores_tenant_idx').on(table.tenantId, table.createdAt),
    check('ads_diagnosis_scores_check', sql`${table.score} IN ('acertado', 'no_acertado', 'no_se')`)
  ]
);

/** Calendario del diagnóstico: cambios de plataforma del equipo (GOO-04), festivos, cierres y negocio del cliente (DIA-07). */
export const adsDiagEvents = pgTable(
  'ads_diag_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => adsAccounts.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 12 }).notNull(),
    day: date('day').notNull(),
    endDay: date('end_day'),
    title: varchar('title', { length: 300 }).notNull(),
    evidence: jsonb('evidence'),
    measuredForLeads: boolean('measured_for_leads').notNull().default(false),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('ads_diag_events_tenant_idx').on(table.tenantId, table.day),
    check('ads_diag_events_kind_check', sql`${table.kind} IN ('plataforma', 'festivo', 'cierre', 'marketing', 'precio', 'otro')`)
  ]
);

/** Curva de madurez de las conversiones por cuenta y acción (5.4): reparto de días entre el clic y la conversión. */
export const adsConversionLag = pgTable(
  'ads_conversion_lag',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    conversionAction: varchar('conversion_action', { length: 200 }).notNull(),
    buckets: jsonb('buckets').$type<Record<string, number>>().notNull().default({}),
    total: decimal('total', { precision: 14, scale: 4 }).notNull().default('0'),
    computedAt: timestamp('computed_at').notNull().defaultNow()
  },
  (table) => [primaryKey({ name: 'ads_conversion_lag_pk', columns: [table.accountId, table.conversionAction] }), index('ads_conversion_lag_tenant_idx').on(table.tenantId)]
);

// --- Google Ads · Avisos y tareas (29 nov 2026, migración 0093; docs/ads/DISENO-AVISOS-TAREAS.md, «Decisión final (v2)»):
// quién recibe cada aviso y por dónde, el parte por persona, el estado de cada entrega y las tareas con aprobación. Sin
// filas, todo sigue como antes (al dueño por Telegram; ninguna tarea).

/** Destino «dueno», «gestor» o «p:<ficha>»; canales «», «telegram», «email» o «telegram,email». */
export const adsAlertRoutes = pgTable(
  'ads_alert_routes',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 32 }).notNull(),
    target: varchar('target', { length: 60 }).notNull(),
    channels: varchar('channels', { length: 20 }).notNull().default(''),
    updatedBy: varchar('updated_by', { length: 120 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    primaryKey({ name: 'ads_alert_routes_pk', columns: [table.tenantId, table.kind, table.target] }),
    check('ads_alert_routes_target_check', sql`${table.target} IN ('dueno', 'gestor') OR ${table.target} ~ '^p:[0-9a-f-]{36}$'`),
    check('ads_alert_routes_channels_check', sql`${table.channels} IN ('', 'telegram', 'email', 'telegram,email')`)
  ]
);

export const adsAlertPeople = pgTable(
  'ads_alert_people',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    target: varchar('target', { length: 60 }).notNull(),
    parteChannels: varchar('parte_channels', { length: 20 }).notNull().default('telegram'),
    updatedBy: varchar('updated_by', { length: 120 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    primaryKey({ name: 'ads_alert_people_pk', columns: [table.tenantId, table.target] }),
    check('ads_alert_people_target_check', sql`${table.target} = 'dueno' OR ${table.target} ~ '^p:[0-9a-f-]{36}$'`),
    check('ads_alert_people_channels_check', sql`${table.parteChannels} IN ('', 'telegram', 'email', 'telegram,email')`)
  ]
);

export const adsAlertDeliveries = pgTable(
  'ads_alert_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    findingId: uuid('finding_id').references(() => adsFindings.id, { onDelete: 'cascade' }),
    target: varchar('target', { length: 60 }).notNull(),
    channel: varchar('channel', { length: 10 }).notNull(),
    sort: varchar('sort', { length: 12 }).notNull(),
    key: varchar('key', { length: 200 }).notNull(),
    day: date('day').notNull(),
    status: varchar('status', { length: 10 }).notNull().default('pendiente'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    nextAttemptAt: timestamp('next_attempt_at'),
    fellBack: boolean('fell_back').notNull().default(false),
    sentAt: timestamp('sent_at'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_alert_deliveries_key_unique').on(table.tenantId, table.key),
    uniqueIndex('ads_alert_deliveries_finding_unique').on(table.findingId, table.target, table.channel).where(sql`${table.findingId} IS NOT NULL`),
    index('ads_alert_deliveries_tenant_idx').on(table.tenantId, table.target, table.day),
    index('ads_alert_deliveries_retry_idx').on(table.tenantId, table.status).where(sql`${table.status} = 'fallido'`),
    check('ads_alert_deliveries_channel_check', sql`${table.channel} IN ('telegram', 'email')`),
    check('ads_alert_deliveries_sort_check', sql`${table.sort} IN ('interrupcion', 'agrupado', 'parte', 'tecnico', 'prueba')`),
    check('ads_alert_deliveries_status_check', sql`${table.status} IN ('pendiente', 'enviado', 'fallido', 'omitido')`)
  ]
);

export const adsTaskRules = pgTable(
  'ads_task_rules',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 32 }).notNull(),
    mode: varchar('mode', { length: 12 }).notNull().default('no'),
    assignee: varchar('assignee', { length: 60 }),
    dueDays: integer('due_days'),
    updatedBy: varchar('updated_by', { length: 120 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    primaryKey({ name: 'ads_task_rules_pk', columns: [table.tenantId, table.kind] }),
    check('ads_task_rules_mode_check', sql`${table.mode} IN ('no', 'aprobacion', 'automatica')`),
    check('ads_task_rules_assignee_check', sql`${table.assignee} IS NULL OR ${table.assignee} IN ('gestor', 'dueno') OR ${table.assignee} ~ '^p:[0-9a-f-]{36}$'`),
    check('ads_task_rules_due_check', sql`${table.dueDays} IS NULL OR ${table.dueDays} BETWEEN 1 AND 60`)
  ]
);

export const adsTaskProposals = pgTable(
  'ads_task_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    findingId: uuid('finding_id')
      .notNull()
      .references(() => adsFindings.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => adsAccounts.id, { onDelete: 'set null' }),
    clientId: uuid('client_id'),
    kind: varchar('kind', { length: 32 }).notNull(),
    causeKey: varchar('cause_key', { length: 300 }).notNull(),
    mode: varchar('mode', { length: 12 }).notNull(),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    simulated: boolean('simulated').notNull().default(false),
    listId: varchar('list_id', { length: 50 }),
    assigneeId: varchar('assignee_id', { length: 50 }),
    assigneeName: varchar('assignee_name', { length: 255 }),
    dueDate: date('due_date'),
    taskRef: varchar('task_ref', { length: 64 }),
    taskUrl: text('task_url'),
    message: text('message'),
    noticeKey: varchar('notice_key', { length: 200 }),
    decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedByName: varchar('decided_by_name', { length: 120 }),
    decidedVia: varchar('decided_via', { length: 12 }),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_task_proposals_finding_unique').on(table.findingId),
    index('ads_task_proposals_status_idx').on(table.tenantId, table.status),
    index('ads_task_proposals_cause_idx').on(table.tenantId, table.causeKey),
    check('ads_task_proposals_mode_check', sql`${table.mode} IN ('aprobacion', 'automatica')`),
    check('ads_task_proposals_status_check', sql`${table.status} IN ('pendiente', 'creando', 'creada', 'anotada', 'enlazada', 'descartada', 'caducada', 'fallida')`),
    check('ads_task_proposals_via_check', sql`${table.decidedVia} IS NULL OR ${table.decidedVia} IN ('web', 'para_ti', 'telegram', 'automatica', 'encargar', 'sistema')`)
  ]
);
export type AdsTaskProposalRow = typeof adsTaskProposals.$inferSelect;

// --- Google Ads · tanda 5, lote 5B «Avisos útiles y reglas pendientes» (migración 0096) ---------------------------------
// La repetición de 90 días y sus marcas salen de ads_settings.state a tablas propias (antes de 25 cuentas), y el rastro de
// las propuestas de umbral de la tasa de avisos útiles (G7, APR-07) que una persona aprobó o descartó.

export const adsCalibrationRuns = pgTable(
  'ads_calibration_runs',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    at: timestamp('at').notNull(),
    by: varchar('by', { length: 120 }).notNull(),
    mode: varchar('mode', { length: 4 }).notNull(),
    days: integer('days').notNull(),
    accounts: jsonb('accounts').$type<unknown[]>().notNull().default([]),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [check('ads_calibration_runs_mode_check', sql`${table.mode} IN ('sim', 'real')`)]
);

export const adsCalibrationMarks = pgTable(
  'ads_calibration_marks',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    exampleId: varchar('example_id', { length: 16 }).notNull(),
    mark: varchar('mark', { length: 6 }).notNull(),
    kind: varchar('kind', { length: 32 }),
    accountId: uuid('account_id').references(() => adsAccounts.id, { onDelete: 'cascade' }),
    markedBy: integer('marked_by').references(() => users.id, { onDelete: 'set null' }),
    markedAt: timestamp('marked_at').notNull().defaultNow()
  },
  (table) => [primaryKey({ name: 'ads_calibration_marks_pk', columns: [table.tenantId, table.exampleId] }), check('ads_calibration_marks_mark_check', sql`${table.mark} IN ('real', 'falsa')`)]
);

export const adsThresholdDecisions = pgTable(
  'ads_threshold_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 32 }).notNull(),
    thresholdKey: varchar('threshold_key', { length: 40 }).notNull(),
    fromValue: decimal('from_value', { precision: 14, scale: 6 }).notNull(),
    toValue: decimal('to_value', { precision: 14, scale: 6 }).notNull(),
    decision: varchar('decision', { length: 12 }).notNull(),
    useful: integer('useful').notNull(),
    noise: integer('noise').notNull(),
    note: text('note'),
    decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedByName: varchar('decided_by_name', { length: 120 }),
    decidedAt: timestamp('decided_at').notNull().defaultNow()
  },
  (table) => [index('ads_threshold_decisions_kind_idx').on(table.tenantId, table.kind, table.decidedAt), check('ads_threshold_decisions_decision_check', sql`${table.decision} IN ('aprobada', 'descartada')`)]
);

// --- Google Ads · lote 5A «Cuota y profesor de subasta» (29 nov 2026, migración 0097; docs/ads/REVISION-FABLE-29NOV.md D5
// y G1). La cuota de impresiones de cada campaña tal y como la enseña Google Ads (sin segmentar por día), una foto al día de
// las ventanas de 7 y 30 días cerrados. Fracciones de 0 a 1; «< 10 %» llega como 0,0999 y «> 90 %» como 0,9001 (las
// traduce lib/ads/share.ts); null = Google no la da.
export const adsCampaignShare = pgTable(
  'ads_campaign_share',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
    snapshotDay: date('snapshot_day').notNull(),
    windowDays: smallint('window_days').notNull(),
    windowFrom: date('window_from').notNull(),
    windowTo: date('window_to').notNull(),
    impressions: integer('impressions').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    impressionShare: decimal('impression_share', { precision: 6, scale: 4 }),
    budgetLost: decimal('budget_lost', { precision: 6, scale: 4 }),
    rankLost: decimal('rank_lost', { precision: 6, scale: 4 }),
    topShare: decimal('top_share', { precision: 6, scale: 4 }),
    absTopShare: decimal('abs_top_share', { precision: 6, scale: 4 }),
    exactMatchShare: decimal('exact_match_share', { precision: 6, scale: 4 }),
    clickShare: decimal('click_share', { precision: 6, scale: 4 }),
    syncedAt: timestamp('synced_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_campaign_share_unique').on(table.accountId, table.campaignNativeId, table.windowDays, table.snapshotDay),
    index('ads_campaign_share_account_idx').on(table.accountId, table.snapshotDay),
    check('ads_campaign_share_window_check', sql`${table.windowDays} IN (7, 30)`)
  ]
);
export type AdsCampaignShareRow = typeof adsCampaignShare.$inferSelect;

// --- Google Ads · rediseño E6 (2 dic 2026, migración 0099; docs/ads/REDISENO-ADS.md §9 «Datos nuevos»). Hechos diarios por
// grupo, palabra clave y anuncio (solo filas con impresiones; métricas en columnas porque se ordenan y se suman), la
// dimensión con el nombre, el texto y el estado de cada pieza, y la foto diaria de lo no sumable de la ventana.
const adsDetailFacts = {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id')
    .notNull()
    .references(() => adsAccounts.id, { onDelete: 'cascade' }),
  day: date('day').notNull(),
  campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
  adGroupNativeId: varchar('ad_group_native_id', { length: 24 }).notNull()
};
const adsDetailMetrics = {
  impressions: integer('impressions').notNull().default(0),
  clicks: integer('clicks').notNull().default(0),
  cost: decimal('cost', { precision: 14, scale: 2 }).notNull().default('0'),
  conversions: decimal('conversions', { precision: 12, scale: 2 }).notNull().default('0'),
  conversionsValue: decimal('conversions_value', { precision: 14, scale: 2 }).notNull().default('0'),
  syncedAt: timestamp('synced_at').notNull().defaultNow()
};
export const adsDailyAdGroup = pgTable('ads_daily_ad_group', { ...adsDetailFacts, ...adsDetailMetrics }, (table) => [
  unique('ads_daily_ad_group_unique').on(table.accountId, table.adGroupNativeId, table.day),
  index('ads_daily_ad_group_account_idx').on(table.accountId, table.day)
]);
export const adsDailyKeyword = pgTable('ads_daily_keyword', { ...adsDetailFacts, criterionId: varchar('criterion_id', { length: 24 }).notNull(), ...adsDetailMetrics }, (table) => [
  unique('ads_daily_keyword_unique').on(table.accountId, table.adGroupNativeId, table.criterionId, table.day),
  index('ads_daily_keyword_account_idx').on(table.accountId, table.day)
]);
export const adsDailyAd = pgTable('ads_daily_ad', { ...adsDetailFacts, adId: varchar('ad_id', { length: 24 }).notNull(), ...adsDetailMetrics }, (table) => [
  unique('ads_daily_ad_unique').on(table.accountId, table.adGroupNativeId, table.adId, table.day),
  index('ads_daily_ad_account_idx').on(table.accountId, table.day)
]);
/** Dimensión: nivel «grupo» (entity_id = ''), «palabra» (id de criterio) o «anuncio» (id del anuncio). */
export const adsDetailEntity = pgTable(
  'ads_detail_entity',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    level: varchar('level', { length: 8 }).notNull(),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
    adGroupNativeId: varchar('ad_group_native_id', { length: 24 }).notNull(),
    entityId: varchar('entity_id', { length: 24 }).notNull().default(''),
    name: varchar('name', { length: 300 }),
    matchType: varchar('match_type', { length: 12 }),
    status: varchar('status', { length: 16 }),
    adType: varchar('ad_type', { length: 40 }),
    adStrength: varchar('ad_strength', { length: 16 }),
    finalUrl: text('final_url'),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_detail_entity_unique').on(table.accountId, table.level, table.adGroupNativeId, table.entityId),
    index('ads_detail_entity_account_idx').on(table.accountId, table.level),
    check('ads_detail_entity_level_check', sql`${table.level} IN ('grupo', 'palabra', 'anuncio')`)
  ]
);
/** Foto diaria de lo no sumable de la ventana (cuota, parte superior, primera posición, perdida por ranking). */
export const adsDetailWindow = pgTable(
  'ads_detail_window',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    level: varchar('level', { length: 8 }).notNull(),
    adGroupNativeId: varchar('ad_group_native_id', { length: 24 }).notNull(),
    entityId: varchar('entity_id', { length: 24 }).notNull().default(''),
    snapshotDay: date('snapshot_day').notNull(),
    windowDays: smallint('window_days').notNull(),
    windowFrom: date('window_from').notNull(),
    windowTo: date('window_to').notNull(),
    impressions: integer('impressions').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    impressionShare: decimal('impression_share', { precision: 6, scale: 4 }),
    topShare: decimal('top_share', { precision: 6, scale: 4 }),
    absTopShare: decimal('abs_top_share', { precision: 6, scale: 4 }),
    rankLost: decimal('rank_lost', { precision: 6, scale: 4 }),
    syncedAt: timestamp('synced_at').notNull().defaultNow()
  },
  (table) => [
    unique('ads_detail_window_unique').on(table.accountId, table.level, table.adGroupNativeId, table.entityId, table.windowDays, table.snapshotDay),
    index('ads_detail_window_account_idx').on(table.accountId, table.snapshotDay),
    check('ads_detail_window_level_check', sql`${table.level} IN ('grupo', 'palabra')`),
    check('ads_detail_window_days_check', sql`${table.windowDays} IN (7, 30)`)
  ]
);

// --- Google Ads · conexión OAuth y bloqueo de escrituras (30 nov 2026, migración 0098; docs/ads/DISENO-TECNICO-ADS.md
// «Conexión OAuth y bloqueo de escrituras (30 nov)»). Lo que ve el correo conectado, los planes de escritura con su billete
// de un solo uso y las propuestas de pausa y reanudación (la tarea del planificador ya no escribe: solo propone).

/** Cuentas que ve el correo conectado (para «Elegir cuentas»): una fila por cuenta, con su ruta de acceso. */
export const adsOauthDiscovery = pgTable(
  'ads_oauth_discovery',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: varchar('customer_id', { length: 10 }).notNull(),
    name: varchar('name', { length: 255 }),
    currency: varchar('currency', { length: 3 }),
    timeZone: varchar('time_zone', { length: 64 }),
    status: varchar('status', { length: 20 }),
    manager: boolean('manager').notNull().default(false),
    isTest: boolean('is_test').notNull().default(false),
    direct: boolean('direct').notNull().default(false),
    parentNames: jsonb('parent_names').$type<string[]>().notNull().default([]),
    loginCustomerId: varchar('login_customer_id', { length: 10 }),
    loginRoutes: jsonb('login_routes').$type<string[]>().notNull().default([]),
    simulated: boolean('simulated').notNull().default(false),
    seenAt: timestamp('seen_at').notNull().defaultNow()
  },
  (table) => [primaryKey({ name: 'ads_oauth_discovery_pk', columns: [table.tenantId, table.customerId] })]
);
export type AdsOauthDiscoveryRow = typeof adsOauthDiscovery.$inferSelect;

/** Plan de escritura guardado al «Aplicar» y su billete de un solo uso al «Confirmar» (G2). */
export const adsWriteConfirmations = pgTable(
  'ads_write_confirmations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    customerId: varchar('customer_id', { length: 10 }).notNull(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 20 }).notNull(),
    operations: jsonb('operations').$type<Record<string, unknown>[]>().notNull().default([]),
    opsHash: varchar('ops_hash', { length: 64 }).notNull(),
    summary: text('summary').notNull(),
    lines: jsonb('lines').$type<string[]>().notNull().default([]),
    context: jsonb('context').$type<Record<string, unknown>>().notNull().default({}),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    expiresAt: timestamp('expires_at').notNull(),
    consumedAt: timestamp('consumed_at'),
    writeId: uuid('write_id')
  },
  (table) => [
    index('ads_write_confirmations_tenant_idx').on(table.tenantId, table.status, table.createdAt),
    check('ads_write_confirmations_kind_check', sql`${table.kind} IN ('negativas', 'deshacer', 'pausar', 'reanudar', 'laboratorio', 'alta_lab', 'crear_prueba', 'retirar_prueba', 'ppc')`),
    check('ads_write_confirmations_status_check', sql`${table.status} IN ('pendiente', 'consumida', 'anulada', 'caducada')`)
  ]
);
export type AdsWriteConfirmationRow = typeof adsWriteConfirmations.$inferSelect;

/** Propuestas de pausa (página caída) y de reanudación (la página volvió): una persona las confirma en el panel. */
export const adsPauseProposals = pgTable(
  'ads_pause_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 10 }).notNull(),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
    campaignName: varchar('campaign_name', { length: 255 }),
    emergencyPauseId: uuid('emergency_pause_id'),
    landingIds: jsonb('landing_ids').$type<string[]>().notNull().default([]),
    urls: jsonb('urls').$type<string[]>().notNull().default([]),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    reason: varchar('reason', { length: 300 }).notNull(),
    status: varchar('status', { length: 12 }).notNull().default('abierta'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    decidedAt: timestamp('decided_at'),
    decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
    writeId: uuid('write_id'),
    closedReason: varchar('closed_reason', { length: 300 })
  },
  (table) => [
    index('ads_pause_proposals_tenant_idx').on(table.tenantId, table.status, table.createdAt),
    uniqueIndex('ads_pause_proposals_one_open').on(table.accountId, table.campaignNativeId, table.kind).where(sql`${table.status} = 'abierta'`),
    check('ads_pause_proposals_kind_check', sql`${table.kind} IN ('pausar', 'reanudar')`),
    check('ads_pause_proposals_status_check', sql`${table.status} IN ('abierta', 'confirmada', 'descartada', 'caducada')`)
  ]
);
export type AdsPauseProposalRow = typeof adsPauseProposals.$inferSelect;

// --- Google Ads · «Pregunta a la IA» (2 dic 2026, migración 0100; docs/ads/REDISENO-ADS.md §10.3). Las preguntas al experto
// por cuenta: límite por persona, candado (una pendiente a la vez), respuesta que consulta la pantalla e historial.
export const adsExpertQuestions = pgTable(
  'ads_expert_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    section: varchar('section', { length: 20 }).notNull(),
    questionId: varchar('question_id', { length: 32 }),
    text: varchar('text', { length: 500 }).notNull(),
    view: varchar('view', { length: 32 }),
    context: jsonb('context').$type<Record<string, unknown>>().notNull().default({}),
    /** pendiente · respondida · sin_vista · error */
    status: varchar('status', { length: 16 }).notNull().default('pendiente'),
    /** real (IA) · plantilla (sin IA: simulado, IA apagada o respuesta sin verificar) */
    mode: varchar('mode', { length: 12 }),
    answer: text('answer'),
    verified: boolean('verified'),
    links: jsonb('links').$type<{ label: string; href: string }[]>().notNull().default([]),
    packageVersion: integer('package_version'),
    promptVersion: integer('prompt_version'),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }),
    error: varchar('error', { length: 500 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    answeredAt: timestamp('answered_at')
  },
  (table) => [index('ads_expert_questions_account_idx').on(table.tenantId, table.accountId, table.createdAt), index('ads_expert_questions_user_idx').on(table.tenantId, table.userId, table.createdAt)]
);

// --- Google Ads · campaña × dispositivo × red por día (3 dic 2026, migración 0101): el «¿por qué?» por dispositivo y red.
export const adsDailySegment = pgTable(
  'ads_daily_segment',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => adsAccounts.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    campaignNativeId: varchar('campaign_native_id', { length: 24 }).notNull(),
    device: varchar('device', { length: 16 }).notNull(),
    network: varchar('network', { length: 24 }).notNull(),
    impressions: integer('impressions').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    cost: decimal('cost', { precision: 14, scale: 2 }).notNull().default('0'),
    conversions: decimal('conversions', { precision: 12, scale: 2 }).notNull().default('0'),
    conversionsValue: decimal('conversions_value', { precision: 14, scale: 2 }).notNull().default('0'),
    syncedAt: timestamp('synced_at').notNull().defaultNow()
  },
  (table) => [unique('ads_daily_segment_unique').on(table.accountId, table.campaignNativeId, table.device, table.network, table.day), index('ads_daily_segment_account_idx').on(table.accountId, table.day)]
);

// --- Módulo Web (agente de Desarrollo web, 11 dic 2026, migración 0109; docs/web/DISENO-AGENTE-WEB.md) -------------------
// Ajustes del módulo por cuenta: apagado y en modo simulado de serie (ninguna llamada real a GitHub ni a Cloudflare).
export const webSettings = pgTable(
  'web_settings',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').notNull().default(false),
    mode: varchar('mode', { length: 12 }).notNull().default('simulado'),
    githubOwner: varchar('github_owner', { length: 100 }).notNull().default('seobuda'),
    templateRepo: varchar('template_repo', { length: 200 }).notNull().default('seobuda/kijutech-web'),
    cloudflareAccountId: varchar('cloudflare_account_id', { length: 64 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [check('web_settings_mode_check', sql`${table.mode} IN ('simulado', 'real')`)]
);
export type WebSettingsRow = typeof webSettings.$inferSelect;

// Tokens del módulo (GitHub, Cloudflare), cifrados con AES-256-GCM. Nunca vuelven al navegador: solo su pista.
export const webCredentials = pgTable(
  'web_credentials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 20 }).notNull(),
    secret: text('secret').notNull(),
    hint: varchar('hint', { length: 20 }).notNull().default(''),
    status: varchar('status', { length: 20 }).notNull().default('sin_probar'),
    lastError: text('last_error'),
    lastOkAt: timestamp('last_ok_at'),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('web_credentials_provider_unique').on(table.tenantId, table.provider),
    check('web_credentials_provider_check', sql`${table.provider} IN ('github', 'cloudflare')`),
    check('web_credentials_status_check', sql`${table.status} IN ('sin_probar', 'conectada', 'error')`)
  ]
);

// Webs gestionadas: las Astro creadas con la plantilla y las WordPress con el conector propio. «propia» = de la agencia
// (la autonomía del agente se puede ajustar); «cliente» = cada cambio necesita aprobación humana explícita.
export const webSites = pgTable(
  'web_sites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 160 }).notNull(),
    kind: varchar('kind', { length: 12 }).notNull(),
    ownership: varchar('ownership', { length: 10 }).notNull().default('cliente'),
    domain: varchar('domain', { length: 253 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('borrador'),
    repo: varchar('repo', { length: 200 }),
    workerName: varchar('worker_name', { length: 63 }),
    connectorKeyId: varchar('connector_key_id', { length: 40 }),
    connectorSecret: text('connector_secret'),
    brief: jsonb('brief').notNull().default({}),
    provision: jsonb('provision').notNull().default({}),
    notes: text('notes'),
    lastError: text('last_error'),
    // Ejecuciones (0127): proyecto al que sirve, interruptor propio, recetas apagadas y lo que declaró el plugin.
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    execEnabled: boolean('exec_enabled').notNull().default(true),
    recipesOff: jsonb('recipes_off').$type<string[]>().notNull().default([]),
    env: jsonb('env').$type<Record<string, unknown>>().notNull().default({}),
    // Web de pruebas (0128): solo aquí funcionan las habilidades que aún no han pasado su prueba real.
    testSite: boolean('test_site').notNull().default(false),
    checkedAt: timestamp('checked_at'),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('web_sites_domain_unique').on(table.tenantId, table.domain),
    check('web_sites_kind_check', sql`${table.kind} IN ('astro', 'wordpress')`),
    check('web_sites_ownership_check', sql`${table.ownership} IN ('propia', 'cliente')`),
    check('web_sites_status_check', sql`${table.status} IN ('borrador', 'creando', 'desplegando', 'activa', 'error', 'pausada')`)
  ]
);
export type WebSite = typeof webSites.$inferSelect;

// Registro de operaciones de cada web: quién, qué, antes y después (parches, restauraciones, pasos de la creación).
export const webOperations = pgTable(
  'web_operations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id')
      .notNull()
      .references(() => webSites.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 24 }).notNull(),
    status: varchar('status', { length: 12 }).notNull(),
    summary: text('summary').notNull().default(''),
    detail: jsonb('detail').notNull().default({}),
    by: varchar('by', { length: 120 }).notNull().default(''),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('web_operations_site_idx').on(table.siteId, table.createdAt),
    check('web_operations_status_check', sql`${table.status} IN ('ok', 'error', 'aviso', 'simulado')`)
  ]
);
export type WebOperation = typeof webOperations.$inferSelect;

// Ejecuciones de Brain en las webs (0127; docs/web/DISENO-EJECUCIONES.md). Una ejecución = un trabajo; un elemento = una página.
export const webRuns = pgTable(
  'web_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id').notNull().references(() => webSites.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    recipe: varchar('recipe', { length: 60 }).notNull(),
    recipeVersion: integer('recipe_version').notNull().default(1),
    // Huella de las instrucciones con las que trabajó (0128): dice si dos trabajos usaron las mismas.
    skillHash: varchar('skill_hash', { length: 16 }),
    // Sin CHECK a propósito: mañana llegará de un audio o de un correo.
    originKind: varchar('origin_kind', { length: 24 }).notNull(),
    originRef: varchar('origin_ref', { length: 80 }),
    title: varchar('title', { length: 300 }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('preparando'),
    input: jsonb('input').$type<Record<string, unknown>>().notNull().default({}),
    requestedBy: varchar('requested_by', { length: 120 }).notNull(),
    requestedByUserId: integer('requested_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedBy: varchar('approved_by', { length: 120 }),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at'),
    planHash: varchar('plan_hash', { length: 64 }),
    runAt: timestamp('run_at'),
    revertAt: timestamp('revert_at'),
    driftAt: timestamp('drift_at'),
    leaseToken: varchar('lease_token', { length: 40 }),
    leaseUntil: timestamp('lease_until'),
    failures: integer('failures').notNull().default(0),
    costUsd: decimal('cost_usd', { precision: 10, scale: 6 }).notNull().default('0'),
    error: text('error'),
    reviewedBy: varchar('reviewed_by', { length: 120 }),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    index('web_runs_site_idx').on(table.siteId, table.status),
    index('web_runs_tenant_idx').on(table.tenantId, table.status, table.updatedAt),
    uniqueIndex('web_runs_origin_open_unique').on(table.tenantId, table.originKind, table.originRef).where(sql`${table.originRef} IS NOT NULL AND ${table.status} IN ('programada','preparando','lista','aplicando','pausada','por_revisar','deshaciendo')`)
  ]
);
export type WebRun = typeof webRuns.$inferSelect;

export const webRunItems = pgTable(
  'web_run_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id').notNull().references(() => webRuns.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    targetKey: varchar('target_key', { length: 300 }).notNull(),
    url: text('url'),
    label: varchar('label', { length: 300 }).notNull().default(''),
    status: varchar('status', { length: 24 }).notNull().default('pendiente'),
    doubtful: boolean('doubtful').notNull().default(false),
    reason: text('reason'),
    input: jsonb('input').$type<Record<string, unknown>>().notNull().default({}),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    changes: jsonb('changes').$type<Record<string, unknown>[]>().notNull().default([]),
    verify: jsonb('verify').$type<Record<string, unknown>>(),
    // Versión 2: varias propuestas de diseño y la elegida.
    variants: jsonb('variants').$type<Record<string, unknown>[]>(),
    chosenVariant: varchar('chosen_variant', { length: 40 }),
    attempts: integer('attempts').notNull().default(0),
    decidedBy: varchar('decided_by', { length: 120 }),
    decidedAt: timestamp('decided_at'),
    note: text('note'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [unique('web_run_items_target_unique').on(table.runId, table.targetKey), index('web_run_items_run_idx').on(table.runId, table.status, table.position)]
);
export type WebRunItem = typeof webRunItems.$inferSelect;

// Cómo se ve la página antes y después de un cambio (0130). Es una ayuda para revisar, no un dato del cliente: fuera de las copias diarias.
export const webRunShots = pgTable(
  'web_run_shots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    runId: uuid('run_id').notNull().references(() => webRuns.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id').notNull().references(() => webRunItems.id, { onDelete: 'cascade' }),
    attempt: integer('attempt').notNull().default(0),
    phase: varchar('phase', { length: 10 }).$type<'antes' | 'despues'>().notNull(),
    url: text('url').notNull(),
    status: varchar('status', { length: 12 }).$type<'pendiente' | 'vista' | 'no_vista' | 'descartada'>().notNull().default('pendiente'),
    expiresAt: timestamp('expires_at').notNull(),
    metrics: jsonb('metrics').$type<Record<string, unknown>>(),
    mime: varchar('mime', { length: 20 }),
    width: integer('width'),
    height: integer('height'),
    sizeBytes: integer('size_bytes'),
    data: bytea('data'),
    error: varchar('error', { length: 300 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('web_run_shots_unique').on(table.itemId, table.attempt, table.phase),
    index('web_run_shots_run_idx').on(table.runId),
    index('web_run_shots_tenant_idx').on(table.tenantId, table.createdAt),
    check('web_run_shots_phase_check', sql`${table.phase} IN ('antes','despues')`),
    check('web_run_shots_status_check', sql`${table.status} IN ('pendiente','vista','no_vista','descartada')`),
    check('web_run_shots_mime_check', sql`${table.mime} IS NULL OR ${table.mime} IN ('image/webp','image/png','image/jpeg')`),
    check('web_run_shots_size_check', sql`${table.sizeBytes} IS NULL OR ${table.sizeBytes} <= 2097152`)
  ]
);

// Lo que las personas dicen de cada habilidad (0128): aprobado, corregido o deshecho. Material para mejorarla; nunca la cambia solo.
export const webSkillNotes = pgTable(
  'web_skill_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id').references(() => webSites.id, { onDelete: 'set null' }),
    runId: uuid('run_id').references(() => webRuns.id, { onDelete: 'set null' }),
    skill: varchar('skill', { length: 60 }).notNull(),
    skillVersion: integer('skill_version').notNull().default(1),
    // aprobado | corregido | deshecho | quitado
    kind: varchar('kind', { length: 16 }).notNull(),
    url: text('url'),
    note: text('note'),
    before: text('before'),
    proposed: text('proposed'),
    byName: varchar('by_name', { length: 120 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [index('web_skill_notes_skill_idx').on(table.tenantId, table.skill, table.createdAt), index('web_skill_notes_site_idx').on(table.siteId, table.skill, table.createdAt)]
);
export type WebSkillNote = typeof webSkillNotes.$inferSelect;

// Solo prácticas sobre cuentas simuladas. El registro de cambios de Google Ads va por separado.
export const adsPilotExercises = pgTable('ads_pilot_exercises', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id').notNull().references(() => adsAccounts.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  operation: integer('operation').notNull(),
  revision: integer('revision').notNull(),
  fingerprint: varchar('fingerprint',{length:64}).notNull(),
  exercise: jsonb('exercise').$type<import('@/lib/core/ads-training-types').Run>().notNull(),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
}, t=>[
  unique('ads_pilot_exercises_revision').on(t.tenantId,t.accountId,t.userId,t.operation,t.revision),
  check('ads_pilot_exercises_operation_check',sql`${t.operation} BETWEEN 1 AND 65`)
]);

// =====================================================================================================================
// SEO v2 (26 dic 2026, migración 0124; docs/seo/SEO-V2-ESPECIFICACION.md): mapa de contenidos, artículos, tareas explicadas,
// novedades y ensayos.
// =====================================================================================================================
export type SeoEvidence = { text: string; confirmed: boolean };
export type SeoOverlapSignals = { queries?: string[]; sharedImpressions?: number; titleSim?: number; bodySim?: number | null; switches?: number };
export type SeoArticleLink = { url: string; anchor: string; reason: string; after?: string | null };
export type SeoArticleCheck = { key: string; label: string; ok: boolean; blocking: boolean; detail: string };

export const seoProjectSettings = pgTable(
  'seo_project_settings',
  {
    projectId: uuid('project_id').primaryKey().references(() => projects.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    seoAssigneeId: uuid('seo_assignee_id'),
    articlesAssigneeId: uuid('articles_assignee_id'),
    imageProvider: varchar('image_provider', { length: 20 }).notNull().default('ninguno'),
    imageBudgetUsd: decimal('image_budget_usd', { precision: 8, scale: 2 }).notNull().default('0'),
    autoDraft: boolean('auto_draft').notNull().default(false),
    // Piloto automático (0129): Brain encarga solo lo que sabe hacer y espera el visto bueno.
    pilotOn: boolean('pilot_on').notNull().default(false),
    pilotUserId: integer('pilot_user_id'),
    pilotBy: varchar('pilot_by', { length: 120 }),
    pilotAt: timestamp('pilot_at'),
    pilotNote: varchar('pilot_note', { length: 300 }),
    updatedBy: varchar('updated_by', { length: 120 }),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    check('seo_project_settings_budget_check', sql`${table.imageBudgetUsd} >= 0`),
    check('seo_project_settings_provider_check', sql`${table.imageProvider} IN ('ninguno','gemini','simulado')`)
  ]
);
export type SeoProjectSettings = typeof seoProjectSettings.$inferSelect;

export const seoContentPages = pgTable(
  'seo_content_pages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    urlHash: varchar('url_hash', { length: 40 }).notNull(),
    title: text('title'),
    h1: text('h1'),
    pageType: varchar('page_type', { length: 15 }).notNull().default('otra'),
    intent: varchar('intent', { length: 15 }),
    role: varchar('role', { length: 10 }).notNull().default('suelta'),
    parentId: uuid('parent_id').references((): AnyPgColumn => seoContentPages.id, { onDelete: 'set null' }),
    topic: varchar('topic', { length: 200 }),
    topicKey: varchar('topic_key', { length: 80 }),
    mainQuery: varchar('main_query', { length: 300 }),
    service: varchar('service', { length: 200 }),
    clicks: integer('clicks'),
    impressions: integer('impressions'),
    position: doublePrecision('position'),
    clicksPrev: integer('clicks_prev'),
    metricsTo: date('metrics_to', { mode: 'string' }),
    publishedOn: date('published_on', { mode: 'string' }),
    words: integer('words'),
    inlinks: integer('inlinks'),
    indexable: boolean('indexable').notNull().default(true),
    reasons: jsonb('reasons').$type<string[]>().notNull().default([]),
    classifiedBy: varchar('classified_by', { length: 10 }).notNull().default('reglas'),
    locked: text('locked').array().notNull().default(sql`'{}'::text[]`),
    active: boolean('active').notNull().default(true),
    seenAt: timestamp('seen_at').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('seo_content_pages_unique').on(table.projectId, table.urlHash),
    check('seo_content_pages_type_check', sql`${table.pageType} IN ('transaccional','articulo','otra')`),
    check('seo_content_pages_role_check', sql`${table.role} IN ('servicio','pilar','satelite','suelta')`),
    check('seo_content_pages_by_check', sql`${table.classifiedBy} IN ('reglas','ia','persona')`),
    index('seo_content_pages_project_idx').on(table.projectId, table.active, table.pageType),
    index('seo_content_pages_parent_idx').on(table.parentId)
  ]
);
export type SeoContentPage = typeof seoContentPages.$inferSelect;

export const seoContentOverlaps = pgTable(
  'seo_content_overlaps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    pageA: uuid('page_a').notNull().references(() => seoContentPages.id, { onDelete: 'cascade' }),
    pageB: uuid('page_b').notNull().references(() => seoContentPages.id, { onDelete: 'cascade' }),
    score: smallint('score').notNull(),
    signals: jsonb('signals').$type<SeoOverlapSignals>().notNull().default({}),
    suggestion: varchar('suggestion', { length: 12 }).notNull(),
    status: varchar('status', { length: 12 }).notNull().default('abierto'),
    decision: varchar('decision', { length: 12 }),
    decidedBy: varchar('decided_by', { length: 120 }),
    decidedAt: timestamp('decided_at'),
    note: text('note'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('seo_content_overlaps_unique').on(table.projectId, table.pageA, table.pageB),
    check('seo_content_overlaps_order_check', sql`${table.pageA} < ${table.pageB}`),
    check('seo_content_overlaps_suggestion_check', sql`${table.suggestion} IN ('unir','diferenciar','dejar')`),
    check('seo_content_overlaps_decision_check', sql`${table.decision} IS NULL OR ${table.decision} IN ('unir','diferenciar','dejar')`),
    check('seo_content_overlaps_status_check', sql`${table.status} IN ('abierto','decidido','resuelto')`)
  ]
);
export type SeoContentOverlap = typeof seoContentOverlaps.$inferSelect;

export const seoLinkSuggestions = pgTable(
  'seo_link_suggestions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    fromPage: uuid('from_page').notNull().references(() => seoContentPages.id, { onDelete: 'cascade' }),
    toPage: uuid('to_page').notNull().references(() => seoContentPages.id, { onDelete: 'cascade' }),
    anchor: varchar('anchor', { length: 200 }).notNull(),
    kind: varchar('kind', { length: 20 }).notNull(),
    reason: text('reason').notNull(),
    priority: smallint('priority').notNull().default(2),
    status: varchar('status', { length: 12 }).notNull().default('propuesto'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('seo_link_suggestions_unique').on(table.projectId, table.fromPage, table.toPage),
    check('seo_link_suggestions_kind_check', sql`${table.kind} IN ('a_pilar','a_satelite','a_servicio')`),
    check('seo_link_suggestions_status_check', sql`${table.status} IN ('propuesto','hecho','descartado')`)
  ]
);
export type SeoLinkSuggestion = typeof seoLinkSuggestions.$inferSelect;

export const seoArticles = pgTable(
  'seo_articles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    briefId: uuid('brief_id').references(() => seoBriefs.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 12 }).notNull().default('nuevo'),
    title: varchar('title', { length: 300 }).notNull(),
    keyword: varchar('keyword', { length: 200 }).notNull(),
    dedupeKey: varchar('dedupe_key', { length: 200 }).notNull(),
    topicKey: varchar('topic_key', { length: 80 }),
    intent: varchar('intent', { length: 15 }),
    role: varchar('role', { length: 10 }).notNull().default('satelite'),
    pillarPageId: uuid('pillar_page_id').references(() => seoContentPages.id, { onDelete: 'set null' }),
    servicePageId: uuid('service_page_id').references(() => seoContentPages.id, { onDelete: 'set null' }),
    targetPageId: uuid('target_page_id').references(() => seoContentPages.id, { onDelete: 'set null' }),
    mergePageId: uuid('merge_page_id').references(() => seoContentPages.id, { onDelete: 'set null' }),
    why: text('why').notNull(),
    evidence: jsonb('evidence').$type<SeoEvidence[]>().notNull().default([]),
    value: smallint('value').notNull().default(0),
    decision: varchar('decision', { length: 12 }).notNull().default('propuesta'),
    assigneeId: uuid('assignee_id'),
    plannedOn: date('planned_on', { mode: 'string' }),
    links: jsonb('links').$type<SeoArticleLink[]>().notNull().default([]),
    finalHtml: text('final_html'),
    checks: jsonb('checks').$type<SeoArticleCheck[]>().notNull().default([]),
    checkedAt: timestamp('checked_at'),
    decidedBy: varchar('decided_by', { length: 120 }),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('seo_articles_dedupe_unique').on(table.projectId, table.dedupeKey),
    unique('seo_articles_brief_unique').on(table.briefId),
    check('seo_articles_kind_check', sql`${table.kind} IN ('nuevo','actualizar','fusionar')`),
    check('seo_articles_decision_check', sql`${table.decision} IN ('propuesta','aprobada','descartada')`),
    index('seo_articles_tenant_idx').on(table.tenantId, table.decision, table.plannedOn)
  ]
);
export type SeoArticle = typeof seoArticles.$inferSelect;

export const seoArticleImages = pgTable(
  'seo_article_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    articleId: uuid('article_id').notNull().references(() => seoArticles.id, { onDelete: 'cascade' }),
    slot: varchar('slot', { length: 12 }).notNull(),
    position: smallint('position').notNull().default(0),
    afterHeading: varchar('after_heading', { length: 300 }),
    prompt: text('prompt').notNull(),
    alt: varchar('alt', { length: 200 }).notNull().default(''),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    provider: varchar('provider', { length: 20 }),
    mime: varchar('mime', { length: 20 }),
    width: integer('width'),
    height: integer('height'),
    sizeBytes: integer('size_bytes'),
    data: bytea('data'),
    costUsd: decimal('cost_usd', { precision: 8, scale: 4 }).notNull().default('0'),
    simulated: boolean('simulated').notNull().default(false),
    wpMediaId: integer('wp_media_id'),
    error: text('error'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('seo_article_images_slot_unique').on(table.articleId, table.slot, table.position),
    check('seo_article_images_slot_check', sql`${table.slot} IN ('portada','interior')`),
    check('seo_article_images_status_check', sql`${table.status} IN ('pendiente','generando','lista','fallida')`),
    check('seo_article_images_mime_check', sql`${table.mime} IS NULL OR ${table.mime} IN ('image/webp','image/png','image/jpeg')`),
    check('seo_article_images_size_check', sql`${table.sizeBytes} IS NULL OR ${table.sizeBytes} <= 5242880`)
  ]
);
export type SeoArticleImage = typeof seoArticleImages.$inferSelect;

export type SeoTaskPoint = { key: string; text: string; detail?: string | null; url?: string | null };
/** `falta`: Brain lo miró y no estaba bien; el punto cuenta como sin hacer. */
export type SeoTaskMark = { by: string; at: string; falta?: string; /** La puso Brain al ver que ya estaba arreglado. */ sola?: true };
export const seoTasks = pgTable(
  'seo_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    dedupeKey: varchar('dedupe_key', { length: 200 }).notNull(),
    origin: varchar('origin', { length: 12 }).notNull(),
    originRef: varchar('origin_ref', { length: 80 }),
    title: varchar('title', { length: 300 }).notNull(),
    why: text('why').notNull(),
    gain: text('gain').notNull(),
    steps: jsonb('steps').$type<string[]>().notNull().default([]),
    doneWhen: text('done_when').notNull(),
    evidence: jsonb('evidence').$type<SeoEvidence[]>().notNull().default([]),
    prepared: jsonb('prepared').$type<{ label: string; href?: string | null }[]>().notNull().default([]),
    confidence: varchar('confidence', { length: 14 }).notNull().default('probable'),
    level: varchar('level', { length: 12 }).notNull().default('tu'),
    priority: smallint('priority').notNull().default(2),
    minutes: integer('minutes').notNull().default(30),
    assigneeId: uuid('assignee_id'),
    assignedBy: varchar('assigned_by', { length: 120 }),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    dueOn: date('due_on', { mode: 'string' }),
    waitUntil: date('wait_until', { mode: 'string' }),
    waitReason: varchar('wait_reason', { length: 20 }),
    requestRef: varchar('request_ref', { length: 60 }),
    requestUrl: text('request_url'),
    verifyOn: date('verify_on', { mode: 'string' }),
    doneAt: timestamp('done_at'),
    returns: smallint('returns').notNull().default(0),
    // Estrategia SEO (0125): apuesta a la que sirve (null = Arreglos) y tiempo real que apunta la persona.
    cycleLineId: uuid('cycle_line_id'),
    actualMinutes: integer('actual_minutes'),
    // Checklist (0126): los puntos los recalcula Brain; lo marcado se guarda aparte, por clave estable.
    points: jsonb('points').$type<SeoTaskPoint[]>().notNull().default([]),
    marks: jsonb('marks').$type<Record<string, SeoTaskMark>>().notNull().default({}),
    // Ejecución de Brain (0127): la última y cómo va. La tarea se lee entera sin preguntar al módulo Web.
    execRef: uuid('exec_ref'),
    execState: varchar('exec_state', { length: 24 }),
    // Huellas de lo que ya se le pidió (0129): el piloto no lo repite.
    execTries: jsonb('exec_tries').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    unique('seo_tasks_dedupe_unique').on(table.projectId, table.dedupeKey),
    check('seo_tasks_origin_check', sql`${table.origin} IN ('plan','hallazgo','solape','enlaces','articulo','novedad','ensayo')`),
    check('seo_tasks_confidence_check', sql`${table.confidence} IN ('confirmado','probable','por_comprobar')`),
    check('seo_tasks_level_check', sql`${table.level} IN ('tu','revision','responsable')`),
    check('seo_tasks_status_check', sql`${table.status} IN ('pendiente','esperando','hecha','verificada','no_problema','cerrada')`),
    check('seo_tasks_wait_check', sql`${table.waitReason} IS NULL OR ${table.waitReason} IN ('hoy_no','cliente','atascado')`),
    index('seo_tasks_day_idx').on(table.tenantId, table.status, table.assigneeId, table.priority),
    index('seo_tasks_verify_idx').on(table.tenantId, table.status, table.verifyOn)
  ]
);
export type SeoTask = typeof seoTasks.$inferSelect;

export const seoTaskEvents = pgTable(
  'seo_task_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: uuid('task_id').notNull().references(() => seoTasks.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 20 }).notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    byName: varchar('by_name', { length: 120 }).notNull(),
    note: text('note'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    index('seo_task_events_task_idx').on(table.taskId, table.createdAt)
  ]
);
export type SeoTaskEvent = typeof seoTaskEvents.$inferSelect;

export const seoNewsReviews = pgTable(
  'seo_news_reviews',
  {
    feedItemId: uuid('feed_item_id').primaryKey().references(() => kbFeedItems.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 12 }).notNull().default('nueva'),
    note: text('note'),
    decidedBy: varchar('decided_by', { length: 120 }),
    decidedAt: timestamp('decided_at')
  },
  (table) => [
    check('seo_news_reviews_status_check', sql`${table.status} IN ('nueva','tratada','no_aplica')`)
  ]
);
export type SeoNewsReview = typeof seoNewsReviews.$inferSelect;

export const seoNewsImpacts = pgTable(
  'seo_news_impacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    feedItemId: uuid('feed_item_id').notNull().references(() => kbFeedItems.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    taskId: uuid('task_id').references(() => seoTasks.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    unique('seo_news_impacts_unique').on(table.feedItemId, table.projectId),
    index('seo_news_impacts_project_idx').on(table.projectId)
  ]
);
export type SeoNewsImpact = typeof seoNewsImpacts.$inferSelect;

export const seoExperiments = pgTable(
  'seo_experiments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    feedItemId: uuid('feed_item_id').references(() => kbFeedItems.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 200 }).notNull(),
    hypothesis: text('hypothesis').notNull(),
    change: text('change').notNull(),
    metric: varchar('metric', { length: 20 }).notNull().default('clics'),
    testUrls: text('test_urls').array().notNull().default(sql`'{}'::text[]`),
    controlUrls: text('control_urls').array().notNull().default(sql`'{}'::text[]`),
    startsOn: date('starts_on', { mode: 'string' }),
    endsOn: date('ends_on', { mode: 'string' }),
    status: varchar('status', { length: 12 }).notNull().default('propuesto'),
    result: jsonb('result').$type<Record<string, unknown>>(),
    conclusion: text('conclusion'),
    createdBy: varchar('created_by', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    check('seo_experiments_metric_check', sql`${table.metric} IN ('clics','impresiones','posicion')`),
    check('seo_experiments_status_check', sql`${table.status} IN ('propuesto','en_marcha','terminado','descartado')`),
    index('seo_experiments_project_idx').on(table.projectId, table.status)
  ]
);
export type SeoExperiment = typeof seoExperiments.$inferSelect;

// =====================================================================================================================
// Estrategia SEO (26 dic 2026, migración 0125; docs/seo/ESTRATEGIA-ESPECIFICACION.md): propuesta, versiones, seguimiento y
// programa de reseñas. Lo aprobado vive en seo_cycles / seo_cycle_lines / seo_cycle_slots, como siempre.
// =====================================================================================================================
/** Cifra del punto de partida. Sin valor se dice «sin dato»; nunca se inventa. */
export type StrategyFigure = { key: string; label: string; value: number | null; unit: 'clics' | 'impresiones' | 'posicion' | 'contactos' | 'resenas' | 'paginas' | 'numero'; asOf: string | null; note?: string | null };
export type StrategyGoal = { objectiveId: string | null; provisional: boolean; title: string; kpiKey: string | null; baseline: number | null; low: number | null; target: number | null; high: number | null; dueOn: string | null };
/** Previsión: el modo lo decide el tráfico sin marca de 28 días (≥200 clics, 30-199, <30). Rango siempre, nunca una cifra sola. */
export type StrategyForecast = { mode: 'clics' | 'posiciones' | 'propio' | 'sin_base'; metric: string; low: number | null; mid: number | null; high: number | null; unit: string; byDays: number | null; text: string; assumptions: string[] };
export type StrategyTopic = { key: string; title: string; keyword: string | null; topicKey: string | null; targetUrl: string | null; findingIds: string[]; why: string; week: string | null };
export type StrategyBet = {
  /** Estable dentro de la estrategia: la clave del catálogo (playbook). */
  key: string;
  playbook: string;
  params: Record<string, unknown>;
  title: string;
  why: string;
  evidence: { text: string; source: string }[];
  how: string[];
  brainDoes: string;
  personDoes: string;
  checkedBy: string;
  topics: StrategyTopic[];
  hours: number;
  expect: StrategyForecast;
  signals: { metric: string; what: string; byWeek: number; min: number | null }[];
  changeIf: string;
  masterItemId: string | null;
  carriedFrom: string | null;
};
export type StrategyArea = { key: string; label: string; state: 'bien' | 'flojo' | 'mal' | 'sin_dato'; decision: 'atacar' | 'mantener' | 'aplazar'; bet: string | null; reason: string; reopen: string };
export type StrategyNeed = { key: string; title: string; detail: string | null; bet: string | null; dueWeek: number; required: boolean };
/** Lo que se propone y, al aprobar, lo que se guarda tal cual. */
export type StrategyDoc = {
  schema: 1;
  name: string;
  startsOn: string;
  endsOn: string;
  months: number;
  caseKey: 'web_nueva' | 'estancada' | 'en_caida' | 'ficha_floja' | 'visitas_sin_contactos' | 'crecer' | 'sin_datos' | 'en_frio';
  caseWhy: string;
  summary: string;
  goal: StrategyGoal | null;
  baseline: StrategyFigure[];
  bets: StrategyBet[];
  /** Si sobran horas, en este orden. */
  spare: { title: string; hours: number }[];
  not: { title: string; reason: string }[];
  areas: StrategyArea[];
  needs: StrategyNeed[];
  risks: string[];
  changeIf: string[];
  recommendations: { key: 'resenas'; title: string; why: string; hours: number }[];
  /** `unassigned`: horas del contrato que ninguna apuesta puede usar con motivo, y por qué. Falta si no sobra nada (o en lo guardado antes). */
  hours: { monthly: number | null; total: number | null; bets: number; reserve: number; recommendations: number; unassigned?: { hours: number; why: string } };
  cost: { aiUsd: number | null; dataUsd: number | null; note: string };
  learning: { bet: string; text: string; cases: number; clients: number }[];
  generatedAt: string;
};
/** Propuesta de cambiar UNA apuesta. `to` nulo = se retira y sus horas pasan a la otra o a Arreglos. */
export type ChangeDoc = { reason: string; what: string; discarded: { cause: string; result: string }[]; from: StrategyBet; to: StrategyBet | null; costHours: number; tasksToFinish: { id: string; title: string }[]; tasksToCancel: { id: string; title: string }[] };

export const seoStrategyProposals = pgTable(
  'seo_strategy_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 12 }).notNull(),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    doc: jsonb('doc').$type<StrategyDoc>().notNull(),
    change: jsonb('change').$type<ChangeDoc>(),
    baseCycleId: uuid('base_cycle_id').references(() => seoCycles.id, { onDelete: 'cascade' }),
    lineId: uuid('line_id').references(() => seoCycleLines.id, { onDelete: 'cascade' }),
    objectiveId: uuid('objective_id').references(() => estObjectives.id, { onDelete: 'set null' }),
    cycleId: uuid('cycle_id').references(() => seoCycles.id, { onDelete: 'set null' }),
    decidedBy: varchar('decided_by', { length: 120 }),
    decisionReason: text('decision_reason'),
    decidedAt: timestamp('decided_at'),
    createdBy: varchar('created_by', { length: 120 }).notNull().default('Brain'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    // Una abierta de estrategia y, aparte, una abierta de cambio de apuesta.
    uniqueIndex('seo_strategy_proposals_open').on(table.projectId, sql`(kind = 'cambio')`).where(sql`status IN ('pendiente','cambios')`),
    index('seo_strategy_proposals_tenant_idx').on(table.tenantId, table.status, table.createdAt),
    check('seo_strategy_proposals_kind_check', sql`${table.kind} IN ('inicial','siguiente','cambio')`),
    check('seo_strategy_proposals_status_check', sql`${table.status} IN ('pendiente','cambios','aprobada','rechazada','caducada')`),
    check('seo_strategy_proposals_change_check', sql`${table.kind} <> 'cambio' OR (${table.change} IS NOT NULL AND ${table.baseCycleId} IS NOT NULL)`)
  ]
);
export type SeoStrategyProposal = typeof seoStrategyProposals.$inferSelect;

export const seoStrategyVersions = pgTable(
  'seo_strategy_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    cycleId: uuid('cycle_id').notNull().references(() => seoCycles.id, { onDelete: 'cascade' }),
    n: smallint('n').notNull(),
    kind: varchar('kind', { length: 12 }).notNull(),
    doc: jsonb('doc').$type<StrategyDoc>().notNull(),
    summary: varchar('summary', { length: 400 }).notNull(),
    reason: text('reason'),
    byName: varchar('by_name', { length: 120 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    unique('seo_strategy_versions_unique').on(table.cycleId, table.n),
    index('seo_strategy_versions_project_idx').on(table.projectId, table.createdAt),
    check('seo_strategy_versions_kind_check', sql`${table.kind} IN ('aprobada','cambio','tema','orden','prorroga','cierre','lectura')`)
  ]
);
export type SeoStrategyVersion = typeof seoStrategyVersions.$inferSelect;

export const seoStrategyNotes = pgTable(
  'seo_strategy_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    cycleId: uuid('cycle_id').references(() => seoCycles.id, { onDelete: 'cascade' }),
    proposalId: uuid('proposal_id').references(() => seoStrategyProposals.id, { onDelete: 'cascade' }),
    bet: varchar('bet', { length: 40 }),
    body: text('body').notNull(),
    byName: varchar('by_name', { length: 120 }).notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    answer: text('answer'),
    answeredBy: varchar('answered_by', { length: 120 }),
    answeredAt: timestamp('answered_at'),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [index('seo_strategy_notes_project_idx').on(table.projectId, table.createdAt)]
);
export type SeoStrategyNote = typeof seoStrategyNotes.$inferSelect;

export const seoClientNeeds = pgTable(
  'seo_client_needs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    cycleId: uuid('cycle_id').references(() => seoCycles.id, { onDelete: 'cascade' }),
    needKey: varchar('need_key', { length: 80 }).notNull(),
    bet: varchar('bet', { length: 40 }),
    title: varchar('title', { length: 200 }).notNull(),
    detail: text('detail'),
    required: boolean('required').notNull().default(true),
    dueOn: date('due_on', { mode: 'string' }),
    status: varchar('status', { length: 12 }).notNull().default('pendiente'),
    note: text('note'),
    byName: varchar('by_name', { length: 120 }).notNull(),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('seo_client_needs_unique').on(table.projectId, sql`(coalesce(cycle_id, '00000000-0000-0000-0000-000000000000'::uuid))`, table.needKey),
    check('seo_client_needs_status_check', sql`${table.status} IN ('pendiente','recibido','descartado')`)
  ]
);
export type SeoClientNeed = typeof seoClientNeeds.$inferSelect;

export const seoStrategyAlerts = pgTable(
  'seo_strategy_alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    cycleId: uuid('cycle_id').references(() => seoCycles.id, { onDelete: 'cascade' }),
    lineId: uuid('line_id').references(() => seoCycleLines.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 24 }).notNull(),
    dedupeKey: varchar('dedupe_key', { length: 160 }).notNull(),
    severity: varchar('severity', { length: 8 }).notNull().default('aviso'),
    title: varchar('title', { length: 200 }).notNull(),
    detail: text('detail').notNull(),
    status: varchar('status', { length: 10 }).notNull().default('abierta'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at')
  },
  (table) => [
    unique('seo_strategy_alerts_unique').on(table.projectId, table.dedupeKey),
    index('seo_strategy_alerts_tenant_idx').on(table.tenantId, table.status, table.createdAt),
    check('seo_strategy_alerts_kind_check', sql`${table.kind} IN ('datos','ejecucion','resultado','caida','relevo','cliente','resenas')`),
    check('seo_strategy_alerts_severity_check', sql`${table.severity} IN ('info','aviso','grave')`),
    check('seo_strategy_alerts_status_check', sql`${table.status} IN ('abierta','resuelta')`)
  ]
);
export type SeoStrategyAlert = typeof seoStrategyAlerts.$inferSelect;

export const seoReviewPrograms = pgTable(
  'seo_review_programs',
  {
    projectId: uuid('project_id').primaryKey().references(() => projects.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 10 }).notNull().default('activo'),
    startedOn: date('started_on', { mode: 'string' }).notNull(),
    baselineVotes: integer('baseline_votes'),
    baselineRating: real('baseline_rating'),
    baselineMonthly: real('baseline_monthly'),
    reviewUrl: text('review_url'),
    kit: jsonb('kit').$type<Record<string, unknown>>().notNull().default({}),
    deliveredOn: date('delivered_on', { mode: 'string' }),
    lastReminderOn: date('last_reminder_on', { mode: 'string' }),
    updatedBy: varchar('updated_by', { length: 120 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
  },
  (table) => [check('seo_review_programs_status_check', sql`${table.status} IN ('activo','pausado','terminado')`)]
);
export type SeoReviewProgram = typeof seoReviewPrograms.$inferSelect;

export const seoReviewReadings = pgTable(
  'seo_review_readings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    takenOn: date('taken_on', { mode: 'string' }).notNull(),
    votes: integer('votes').notNull(),
    rating: real('rating'),
    byName: varchar('by_name', { length: 120 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow()
  },
  (table) => [
    unique('seo_review_readings_unique').on(table.projectId, table.takenOn),
    check('seo_review_readings_votes_check', sql`${table.votes} >= 0`),
    check('seo_review_readings_rating_check', sql`${table.rating} IS NULL OR ${table.rating} BETWEEN 1 AND 5`)
  ]
);
export type SeoReviewReading = typeof seoReviewReadings.$inferSelect;
