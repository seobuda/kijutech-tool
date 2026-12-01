> **Foto fechada, no documento vivo.** Copia del informe R4 de la fase 1 del Product Architect (Claude Fable 5.2, 1 dic 2026,
> código de `main` en `2c3d0aca`), versionada el 1 dic 2026 en la fase A. No se actualiza: lo vigente está en
> `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`, `docs/ads/PATRONES-UI-ADS.md` y `docs/ads/PRODUCTO-ADS.md`. Las rutas a
> `C:\dev\kiju-deploy` y a `/tmp` que cita son de la sesión de auditoría (solo lectura) y no forman parte del repositorio.

# R4 · Análisis de la plataforma y auditoría UX / arquitectura de información del módulo Google Ads

**Autor:** Claude Fable 5.2 (arquitecto principal) · **Fecha:** 1 dic 2026 · **Fase 1, solo lectura**
**Código evaluado:** `C:\dev\kiju-deploy` (worktree en `main`), commit `2c3d0aca` (1 dic 2026, 01:16).
**Apartados del encargo cubiertos:** 7 (análisis de la plataforma) y 8 (auditoría UX y AI de Google Ads).

## 0. Método y límites

- **Leído entero:** `ads/page.tsx` (Hoy), `finding-card.tsx`, `ads-tabs.tsx`, `layout.tsx`, `error.tsx`, `loading.tsx`,
  `explain.tsx`, `cartera/*` (3 archivos), `cuentas/[accountId]/page.tsx` y `layout.tsx`, `hallazgos/[findingId]/page.tsx`,
  `ajustes/page.tsx`, `components/ui/page.tsx`, `kpi.tsx`, `severity.tsx`, `flash.tsx`, `app/globals.css`,
  `.claude/agents/revisor-codigo.md`, `.claude/settings.json`, `docs/ads/VEREDICTO-FABLE-FINAL.md`.
- **Leído a trozos:** `hallazgos/page.tsx` (1-109), `datos/page.tsx` (60-245), cabeceras de Términos, Planificación, Mes,
  Acuerdo, Leads y Aprendizaje, `components/app-shell/nav.ts` (menú, migas), `lib/ads/glossary.ts` (1-60), `lib/ads/views.ts`
  (tipos), `docs/ESTADO.md` (cabecera, §6.35, §6.86-6.90, §16), `docs/ads/REVISION-FABLE-29NOV.md` §3 y §6,
  `REVISION-FABLE-TANDA4.md` (índice y tabla F), `docs/PLAN-UX-SEO.md` §3.
- **Solo por esqueleto** (búsqueda de `<Section`, `<table`, `<th`, `<summary`, `<EmptyState`, `<StatCard` con su línea en los 62
  archivos del módulo, 12.328 líneas): el resto de vistas de cliente (`term-batch.tsx`, `client-leads.tsx`, `revision-ui.tsx`,
  `avisos-tareas-view.tsx`, `previa-view.tsx`, etc.). **No he leído su lógica de interacción**: lo que digo de ellas es
  estructura, no comportamiento.
- **No leídos:** `lib/ads/*-views.ts` salvo tipos y cabeceras, `finding-rules.ts` salvo el catálogo `KIND_INFO`,
  `DISENO-AVISOS-TAREAS.md`, `PLAN-HASTA-CUENTA-REAL.md`, las revisiones de las tandas 2, 3 y 5.
- **Sin navegador.** No se ha abierto la aplicación ni se han ejecutado pruebas. Todo sale del código. Lo que depende de
  ver la pantalla (densidad real, contraste, saltos de línea, desbordes, foco, tiempos) va marcado como **hipótesis** y
  listado en §7.
- **Nota de higiene:** creé un archivo temporal `/tmp/ads-struct.txt` (fuera del repositorio) con el esqueleto de las
  pantallas. No toqué nada en `C:\dev\kijutech-tool` ni en `C:\dev\kiju-deploy`.

**Convención:** HECHO = leído en el código, con archivo:línea. INFERENCIA = deducido. RECOMENDACIÓN = propuesta.
Las rutas abreviadas `ADS/` son `app/(dashboard)/dashboard/ads/`.

**Contexto que condiciona toda la auditoría (HECHO):** el módulo ya ha pasado seis tandas de revisión en tres días (29-30
nov), una de ellas una auditoría UX de 32 puntos (U1-U32, `docs/ads/REVISION-FABLE-29NOV.md:524-648`) y otra «con los ojos de
Eury» (`REVISION-FABLE-TANDA4.md`). La mayoría de esos puntos están resueltos y tienen prueba. Esta auditoría no repite lo
resuelto: busca lo que queda y, sobre todo, lo que ninguna tanda miró porque se revisó pantalla a pantalla y no el conjunto.

---

## 1. Mapa real del módulo

### 1.1 Dónde vive

- Entrada en el menú lateral: **Clientes → Google Ads** (`components/app-shell/nav.ts:189`), visible para quien puede editar
  (`show: canEdit` del espacio Clientes, `nav.ts:182`). Una sola entrada; el resto es navegación propia del módulo.
- Navegación propia en dos niveles (`ADS/ads-tabs.tsx`): pestañas del módulo (`:41-50`) y sub-pestañas de la cuenta (`:53-64`),
  pintadas por `ADS/layout.tsx` y `ADS/cuentas/[accountId]/layout.tsx`.
- Tamaño: 62 archivos y 12.328 líneas de pantalla; unas 150 piezas en `lib/ads/`; 77 tablas `ads_*`; 70 nodos en
  `lib/ads/process-map.ts`; 34 archivos de prueba `tests/ads-*.test.ts`.

### 1.2 Diagrama de navegación (profundidad)

Nivel 0 = menú lateral. Nivel 1 = pestaña del módulo. Nivel 2 = pantalla o sub-pestaña. Nivel 3 = vista dentro de la pantalla.

```
Clientes → Google Ads                                              (N0, nav.ts:189)
├─ Hoy            /ads                                             (N1) bandeja por urgencia
│  ├─ Hallazgo    /ads/hallazgos/[id]                              (N2) sin pestaña propia; marca «Hoy»
│  └─ Diagnóstico /ads/hallazgos                                   (N2) «Diagnóstico de caídas: en pruebas»; marca «Hoy»
├─ Cartera        /ads/cartera                                     (N1) tabla de cuentas + resumen de la semana
│  └─ Cuenta      /ads/cuentas/[id]                                (N2) 6 sub-pestañas
│     ├─ Resumen            /ads/cuentas/[id]                      11 secciones + índice de 11 anclas
│     ├─ Datos              …/datos                                (N3) 4 vistas: días · campaña · conversión · horas
│     ├─ Términos           …/terminos                             lote de términos (+ «Aplicar en Google Ads»)
│     ├─ Planificación      …/planificacion                        revisión, semáforo, escenarios, experimentos
│     ├─ Mes e informe      …/mes?mes=                             cierre, previsión, informe, ficha de reunión
│     └─ Acuerdo            …/acuerdo                              formulario con borrador y versiones
│  (/ads/cuentas redirige a Cartera: cuentas/page.tsx:7)
├─ Leads          /ads/leads                                       (N1) por CLIENTE, no por cuenta
│  ├─ Cliente     /ads/leads/[clientId]                            (N2)
│  └─ Guía        /ads/leads/guia                                  (N2)
├─ Aprendizaje    /ads/aprendizaje                                 (N1) avisos útiles, memoria, sector, experimentos
└─ Ajustes (admin) /ads/ajustes                                    (N1) 6 bloques con índice de anclas
   ├─ Conexión con Google   …/conexion   (super_admin)             (N2) se llega por un botón, no por pestaña
   ├─ Avisos y tareas       …/avisos                               (N2) ídem
   ├─ Vista previa          …/previa                               (N2) ídem
   └─ Día de la cuenta real …/dia-cero                             (N2) ídem
```

**Profundidad máxima (HECHO):** en la pestaña Datos conviven cinco capas de navegación apiladas: menú lateral, migas,
pestañas del módulo, sub-pestañas de la cuenta y pestañas de vista (`datos/page.tsx:165-176`), más los botones de periodo
(`:114-122`). En Resumen son cuatro más el índice fijo de anclas (`cuentas/[accountId]/page.tsx:195-201`).

### 1.3 Qué pregunta operativa responde cada pantalla

| Pantalla | Pregunta | Quién | Acciones que tiene |
|---|---|---|---|
| Hoy | ¿Qué pide atención ahora, en qué orden, y de cuándo son los datos? | gestora, dueño | Responder al hallazgo (8 respuestas), aprobar tareas, «Solo lo mío» |
| Hallazgo | ¿Por qué pasa, qué se descartó, qué no se pudo mirar? | gestora | Responder, puntuar el diagnóstico, apuntar un hecho del cliente |
| Diagnóstico (`/hallazgos`) | ¿El diagnóstico de caídas acierta lo bastante para encenderlo? | dueño | Puntuar, encender, calendario |
| Cartera | ¿Cómo va cada cuenta de un vistazo y cuál abro primero? | gestora, dueño | Buscar, filtrar, ordenar (en la URL) |
| Cuenta · Resumen | ¿Qué toca en la revisión de esta cuenta? (guion de 7 puntos) | gestora | Responder hallazgos, auditoría, marcar revisada, cierres, pendientes |
| Cuenta · Datos | ¿Es verdad lo que dice el hallazgo? ¿Qué pasó tal día? | gestora | Periodo, campaña, comparar, CSV. Solo lectura |
| Cuenta · Términos | ¿Qué búsquedas excluyo esta semana? | gestora | Aprobar grupos, pegar a mano, aplicar con confirmación |
| Cuenta · Planificación | ¿Dónde hay margen y qué le argumento al cliente? | gestora, dueño | Responder propuestas, experimentos, ajustes de la cuenta |
| Cuenta · Mes e informe | ¿Cómo cerró el mes y qué le cuento al cliente? | gestora | Cerrar mes, editar informe, pasar a aprobación |
| Cuenta · Acuerdo | ¿Cuál es el CPL máximo y el presupuesto pactados? | dueño, gestora | Borrador, pactar versión |
| Leads | ¿Qué contactos acaban siendo clientes? ¿Se pierde el identificador de clic? | gestora, admin | Marcar leads, lista semanal, interruptores |
| Aprendizaje | ¿Qué avisos sirven y qué acciones funcionaron? | dueño | Aprobar un umbral más callado |
| Ajustes y sus 4 subpáginas | Conexión, descarga, cuentas, umbrales, reparto de avisos, escrituras | admin / super_admin | Todo lo de configuración |

### 1.4 Entidades y relaciones (lo que existe de verdad)

| Entidad | En datos | En pantalla | Observación |
|---|---|---|---|
| Cliente | núcleo (`clients`) + `ads_clients`, `ads_lead_clients` | Leads va por cliente; Cartera enseña cliente y nivel | El acuerdo es del cliente, no de la cuenta (`cuentas/[accountId]/page.tsx:268`) |
| Cuenta | `ads_accounts` | Cartera, ficha con 6 sub-pestañas | Es la unidad de navegación |
| Campaña | `ads_campaigns`, `ads_daily_campaign`, `ads_hourly_campaign`, `ads_campaign_share`, `ads_campaign_status_daily` | Dos tablas distintas: Resumen → «Campañas» y Datos → «Por campaña»; filtro en Datos | **No tiene pantalla propia** |
| Presupuesto | `ads_budgets`; acordado en `ads_goals` | Ritmo en Cartera, cierre de mes, escenarios | — |
| Conversión | `ads_conversion_actions`, `ads_daily_conversion`, `ads_conversion_lag` | Datos → «Acciones de conversión» | — |
| Término de búsqueda | `ads_terms`, `ads_term_daily`, `ads_term_proposals`, `ads_term_batches` | Pestaña Términos | — |
| Landing | `ads_landing_urls` (`lib/ads/landing.ts`) | Solo dentro de Resumen → «Después del clic» → «Formularios de las páginas con gasto» (`signals-section.tsx:75`) y como hallazgos 3, 5 y 12 | **Sin superficie propia** |
| Grupo de anuncios | `ads_ad_group_policy_daily` (solo políticas) | No aparece | No hay vista |
| Anuncio | sin tabla propia (rechazos por consulta) | Hallazgo 2; sección «Anuncios y recursos» de Planificación | No hay vista |
| Palabra clave | sin tabla propia (fotos en `ads_audit_data`, `ads_quality_daily`) | Solo dentro de auditoría y planificación | No hay vista |
| Hallazgo | `ads_findings`, `ads_finding_responses` | Hoy, ficha, pantalla propia | 15 tipos (`finding-rules.ts:36-50`) |
| Lead | `ads_lead_links`, `ads_lead_lists`, `ads_lead_uploads` | Leads | Por cliente |

**INFERENCIA:** el modelo de navegación es **cuenta → (todo lo demás como secciones)**. Por debajo de la cuenta no hay
jerarquía navegable. Es coherente con el producto (no replica Google Ads, `ESTADO.md:985-986`), pero significa que cualquier
funcionalidad nueva sobre landings, anuncios o palabras clave no tiene hoy un sitio donde colgar.

### 1.5 Qué existe de monitorización, auditoría, avisos, recomendaciones, tareas y automatización

| Capacidad | Existe | Dónde |
|---|---|---|
| Monitorización | 15 tipos de hallazgo con ciclo de vida (abierto, silenciado, vencido, resuelto, descartado, reabierto); salud de las fuentes propias; cobertura «comprobado / no comprobado» | `finding-rules.ts:36-50`; `ADS/page.tsx:120-156` |
| Landings | Disponibilidad (dos fallos seguidos con 10 min), 403/429 = «no comprobable», lectura del formulario sin enviar, etiquetas de medición, enlaces de sitio rotos (auditoría) | `lib/ads/landing.ts:3-11`; `ESTADO.md:1057` |
| Auditoría de higiene | 19 controles en 4 bloques, con vigilancia de «reapareció» | `lib/ads/audit-labels.ts:47-55`; ficha, punto 4 |
| Diagnóstico de causa | Árbol con evidencia, descartado y no comprobado; en modo sombra | `hallazgos/[findingId]/page.tsx:89-246` |
| Avisos | Telegram y correo por persona, reparto por tipo, modo sombra, vista previa, encendido seguro | `ajustes/avisos`, `ajustes/previa`, `lib/ads/encender.ts` |
| Recomendaciones | Profesor de subasta (acción, coste, confianza); propuestas de planificación con predicción; lote de términos | `visibility-section.tsx`; `plan-section.tsx`; `term-batch.tsx` |
| Tareas | Tareas propuestas con aprobación, o automáticas por tipo; a ClickUp | `task-proposals.tsx`; `avisos-tareas-view.tsx:296-307` |
| Automatización que escribe | Solo negativas y pausa de emergencia, apagadas por defecto, con «Preparar» y «Confirmar» por la misma persona; la pausa solo se propone | `ESTADO.md:952-963` |
| Aprendizaje | Tasa de avisos útiles por regla, resultado de lo aplicado, experimentos, referencia de sector, casos de oro | `aprendizaje/page.tsx:58-180` |
| Verificación del resultado | «Lo aplicado y su resultado» (Aprendizaje y Planificación), «Qué hicimos y qué efecto tuvo» (Mes) | `aprendizaje/page.tsx:130`; `planificacion/page.tsx:174`; `mes/page.tsx:161` |

**Consecuencia para el criterio de éxito del encargo (§26):** la petición de ejemplo («detectar problemas en las landings
y priorizarlos por impacto») **ya está cubierta en un 60-70 % por piezas existentes y dispersas**. Un Product Architect que
no lea `lib/ads/landing.ts`, el hallazgo 3 y «Después del clic» propondría un módulo duplicado. Es el mejor caso de prueba
para la fase B.

---

## 2. Sistema de diseño de facto

### 2.1 Tokens (HECHO, `app/globals.css`)

- Sistema declarado el 11 nov 2026 (`:4-10`). Colores en OKLCH como variables en `:root` (`:14-66`) y `.dark` (`:68-112`),
  expuestos a Tailwind con `@theme inline` (`:114-171`).
- Marca naranja (`--brand`, `:33`); neutros zinc; cuatro estados con variante suave (`success`, `warning`, `info`,
  `destructive`, `:37-46`) y un `--warning-strong` para texto (`:41`).
- Radio base 0,75 rem (`:15`), cuatro sombras (`:165-168`), cinco colores de gráfico (`:52-56`), tipografía Geist (`:115-116`).
- Accesibilidad de base: foco visible global (`:212-215`) y `prefers-reduced-motion` (`:216-223`).
- Existe una clase `.data-table` para tablas (`:228-243`).

### 2.2 Componentes compartidos

`components/ui/` tiene 16 piezas: `button`, `card`, `dialog`, `dropdown-menu`, `input`, `label`, `radio-group`, `switch`,
`tooltip`, `avatar`, `auto-refresh`, `flash`, `kpi`, `markdown-lite`, `severity` y `page`. **No hay** `select`, `table`,
`tabs`, `textarea`, `checkbox` ni `badge` como archivo propio (Badge vive en `page.tsx:66-79`).

`components/ui/page.tsx` es el núcleo real: `PageContainer` (`:8`), `PageHeader` (`:12`), `Badge` con 7 tonos (`:48-64`),
`StatCard` (`:81`), `EmptyState` (`:120`), `Skeleton` (`:152`), `Section` (`:156`). Su cabecera dice «Úsalas en toda pantalla
nueva para que la herramienta se vea como un único producto» (`:1-2`). Lo importan 164 archivos de `app/`.

### 2.3 Uso en el módulo Ads (HECHO, recuentos por búsqueda en `ADS/`)

| Pieza | Usos en Ads | Lectura |
|---|---|---|
| `<Section` | 110 | Patrón dominante: todo es una tarjeta con título y descripción |
| `<Badge` | 159 | Estado siempre con texto, no solo color |
| `<EmptyState` | 37 | Estados vacíos cubiertos de forma sistemática |
| `<StatCard` | 23 | Cifras de cabecera |
| `<PageHeader` | 19 | Una por pantalla |
| `<details>` | 37 | Divulgación progresiva con HTML nativo |
| `role="status"` | 49 | Mensajes anunciables |
| `<table` | 26 | Todas a mano |
| `<select>` nativo | 40 | Con clases repetidas a mano |
| `window.confirm` / `confirm` | 33 | Única forma de confirmar |
| `components/ui/dialog` | **0** | — |
| `components/ui/tooltip` | **0** | Sustituido por `explain.tsx` (`<details>`) |
| `components/ui/dropdown-menu` | **0** | — |
| `.data-table` | **0** (20 usos en el resto de `app/`) | Ads no usa la tabla del sistema |
| `KpiCard`, `SeverityBadge` | **0** (solo SEO los usa) | Ads tiene su propio semáforo |
| `useFlash` / `FlashScope` | **0** | Ads tiene 14 copias locales de `Flash` |

### 2.4 Patrones propios del módulo que funcionan

1. **Pestañas como enlaces** con `aria-current` (`ads-tabs.tsx:15-38`). Sin estado: sirven en servidor.
2. **`Explain`**: explicación plegable accesible con teclado y táctil (`explain.tsx`).
3. **Banda de aviso** «SIMULADO» (`rounded-xl border bg-warning-soft`, 13 usos).
4. **Estado en la URL**: filtros y orden de Cartera (`cartera-table.tsx:64-84`), todo el estado de Datos (`datos/page.tsx:88-97`),
   «Solo lo mío» (`ADS/page.tsx:39`).
5. **Formato y vocabulario centralizados**: `lib/ads/format.ts` y `lib/ads/glossary.ts`, con pruebas (`tests/ads-idioma.test.ts`).
6. **«Cero frente a sin dato»** llevado a la interfaz: `cplCell`, `checkedCount`, filas en gris (`cartera-table.tsx:171-183`).
7. **Respuesta junto al botón pulsado** (`finding-card.tsx:265-280`).
8. **`loading.tsx` y `error.tsx`** del módulo, con «Reintentar» y registro central (`error.tsx:13-19`).

### 2.5 Divergencias (HECHO)

| # | Divergencia | Evidencia |
|---|---|---|
| V1 | Dos estilos de cabecera de tabla dentro del propio módulo: `py-1` (27 celdas `th`) y `px-3/px-5 py-2 font-medium` (35) | `aprendizaje/page.tsx:70`, `visibility-section.tsx:169` frente a `hallazgos/page.tsx:88`, `ajustes-view.tsx:88` |
| V2 | Ninguna tabla usa `.data-table`; el resto de la aplicación sí | `globals.css:228`; 0 usos en `ADS/` |
| V3 | 14 copias locales de `function Flash` | `ajustes-view.tsx:31`, `alertas-view.tsx:21`, `audit-section.tsx:24`, `term-batch.tsx:33`, `golden-cases.tsx:17`, y 9 más |
| V4 | Formateadores locales que esquivan `lib/ads/format.ts` | `cuentas/[accountId]/page.tsx:36-45`; `planificacion/page.tsx:13-17`; `plan-section.tsx:19-21`; `aprendizaje/page.tsx:13-14`; `calibracion-view.tsx:26`, `:73` |
| V5 | Pestañas reimplementadas a mano en Datos en vez de reutilizar `Tabs` | `datos/page.tsx:165-176` frente a `ads-tabs.tsx:15-38` |
| V6 | Tres piezas de plegado distintas: `Fold` local, `<details>` sueltos con clases propias y `Explain` | `cuentas/[accountId]/page.tsx:58-71`, `ADS/page.tsx:296`, `:341`, `:370` |
| V7 | Semáforo de gravedad propio (`SEVERITY_TONE` → Badge) en vez de `SeverityBadge`, que `PLAN-UX-SEO.md:80` fijó como «un solo lenguaje visual en toda la app» | `finding-card.tsx:25`, `:97`; `components/ui/severity.tsx:1-2` |
| V8 | `<select>` y `<input type="date">` nativos con la cadena de clases copiada (40 y 17 veces) | `finding-card.tsx:245`; `datos/page.tsx:130`, `:134` |

**INFERENCIA:** la divergencia no es de criterio visual (los tokens se respetan en todo el módulo: no he visto un solo color
fijo) sino de **falta de primitivas**. Faltan `Table`, `Tabs`, `Select`, `Fold`, `Callout` y un `Confirm`; cada lote los
resolvió en local. Es el síntoma exacto que describe el encargo §1.

---

## 3. Auditoría

Gravedad: **Alta** = produce error de operación o pérdida de contexto en un flujo diario. **Media** = fricción repetida o
incoherencia visible. **Baja** = pulido. Clase: **D** demostrado · **H** hipótesis · **E** preferencia estética ·
**O** oportunidad · **L** limitación técnica.

### 3.0 Lo que funciona y hay que conservar

No es cortesía: son decisiones que un rediseño genérico rompería.

1. **Hoy como bandeja por urgencia con tope** (5 decisiones + 3 «para que lo sepas», resto plegado): `ADS/page.tsx:231-253`.
   Responde a «qué hago ahora» antes que a «qué cifras hay».
2. **Honestidad del dato**: «no comprobado» no es «bien», la cabecera nunca sale en verde con reglas ciegas
   (`ADS/page.tsx:47-51`), y «en riesgo» en vez de «perdido» para la exposición (`finding-card.tsx:124`). Cumple el §16 del
   encargo («no presentes estimaciones como pérdidas confirmadas»).
3. **Frescura visible** en Hoy, Cartera y ficha con la misma fuente (`dataFreshness`).
4. **Permisos coherentes**: los botones se esconden con el mismo criterio que el guard del servidor (comprobado en la
   revisión del 29 nov, `REVISION-FABLE-29NOV.md:531-533`).
5. **Deshacer y reabrir** con rastro (`finding-card.tsx:73-83`, `:182-193`).
6. **Enlace a Google Ads prudente**: mientras no esté verificado, número copiable y «comprueba arriba» (`lib/ads/links.ts:34`).
7. **El diagnóstico** separa lo que cree, lo descartado y lo que no pudo mirar con cómo comprobarlo
   (`hallazgos/[findingId]/page.tsx:212-235`). Es el mejor ejemplo del módulo de «observación / hipótesis / verificado».
8. **«Ver estos datos»** desde el hallazgo, con las fechas de su evidencia (`finding-card.tsx:130-134`).
9. **Estado en la URL** (Cartera y Datos): se puede compartir y sobrevive a «atrás».
10. **Texto de interfaz** en lenguaje de la gestora, sin códigos de catálogo, con prueba que lo vigila
    (`tests/ads-idioma.test.ts:153-158`).

### 3.1 Arquitectura funcional

**P1 · La cuenta no tiene cabecera persistente: el contexto se pierde al cambiar de sub-pestaña.** Alta · **D**
- Evidencia: `cuentas/[accountId]/layout.tsx:5-17` pinta solo las pestañas («Sin consultas», `:3`). El nombre, el número,
  el cliente, el nivel, la frescura, «Abrir Google Ads», «Leads del cliente» y las cuatro cifras existen solo en Resumen
  (`cuentas/[accountId]/page.tsx:132-192`). Cada sub-pantalla titula a su manera: «Datos · {cuenta}» (`datos/page.tsx:103`),
  «Lote de términos · {cuenta}» (`terminos/page.tsx:33`), «Planificación · {cuenta}» (`planificacion/page.tsx:39`),
  «Mes e informe · {mes}» con la cuenta en la descripción (`mes/page.tsx:46-47`), «Acuerdo de objetivos» sin la cuenta en
  el título (`acuerdo/page.tsx:30-31`).
- Impacto: con 25 cuentas, la gestora cambia de pestaña y pierde el número de cuenta y el enlace a Google Ads justo donde
  más los necesita (Términos, donde se pega en Google Ads). Obliga a «memorizar información entre pantallas» (encargo §16).
- Causa probable: las sub-pestañas se añadieron después (U16) sobre páginas que ya tenían su propia cabecera.
- Solución posible: una cabecera de cuenta en el layout (nombre, número copiable, cliente y nivel, frescura, «Abrir Google
  Ads», próxima revisión) y que cada sub-pantalla baje su título a `h2`. Cuesta una consulta ligera en el layout.

**P2 · Las migas de las pantallas de cuenta y de hallazgo salen rotas.** Media · **D**
- Evidencia: `breadcrumbs()` pinta «Detalle» para cualquier identificador y el tramo en crudo si no está en la tabla
  (`nav.ts:379`). `CrumbLabel` solo sustituye la **última** miga y solo en la ruta que lo pintó (`app-shell.tsx:340-341`), y
  en Ads solo lo usa Resumen (`cuentas/[accountId]/page.tsx:130`). `SEGMENT_LABELS` no tiene `datos`, `hallazgos`, `avisos`,
  `conexion`, `dia-cero`, `previa` ni `guia` (`nav.ts:291-345`).
- Resultado: en Datos, «Google Ads › Cuentas › **Detalle** › **datos**»; en un hallazgo, «Google Ads › **hallazgos** ›
  **Detalle**»; en Ajustes, «… › Ajustes › **dia-cero**».
- Impacto: la miga es la única pista de en qué cuenta se está fuera de Resumen (ver P1) y dice «Detalle».
- Causa probable: F8 de la tanda 4 se arregló con una lista fija de tramos; las pantallas posteriores (Datos, OAuth, día 0)
  no se añadieron. `tests/ayuda.test.ts:60` solo vigila las rutas del menú, no las subrutas.
- Solución posible: **toca un compartido** (`components/app-shell/nav.ts`). Es exactamente el caso del encargo §2: la
  alternativa aislada (un `CrumbLabel` por sub-pantalla) solo arregla la última miga, no «Detalle». Requiere autorización
  para añadir 7 claves a `SEGMENT_LABELS`, o para que `CrumbLabel` admita nombrar un tramo intermedio. **L** en lo segundo.

**P3 · «Poner a punto los avisos» está repartido en siete sitios de tres pestañas.** Alta para el dueño · **D**
- Evidencia:
  1. Interruptor y umbrales: Ajustes → «Avisos» y «Umbrales de las reglas» (`alertas-view.tsx:111`, `:168`).
  2. Quién recibe qué y tareas: Ajustes → Avisos y tareas (`ajustes/avisos/page.tsx:21`).
  3. «Vista previa de la última semana», dentro de la anterior (`avisos-tareas-view.tsx:327`).
  4. «Vista previa de los avisos», otra pantalla (`ajustes/previa/page.tsx:21`).
  5. «Calibración: repetición de 90 días» (`calibracion-view.tsx:64`).
  6. «Avisos útiles» y decisiones de umbral: **Aprendizaje** (`aprendizaje/page.tsx:58-63`; `usefulness-view.tsx:215`).
  7. Encender el diagnóstico, con su propia «Calibración con 90 días de histórico» y sus propios umbrales: bajo **Hoy**
     (`hallazgos/page.tsx:55-78`, `:80`).
  Más «Casos de oro», que examina al motor, en Ajustes (`ajustes/page.tsx:106-114`).
- Impacto: hay dos cosas llamadas «Calibración» y dos llamadas «Vista previa» que hacen cosas distintas. El recorrido para
  encender un tipo de aviso con seguridad cruza Ajustes, Aprendizaje y Hoy. El veredicto de Fable ya lo rozó («No falta
  dato, falta juntarlo», `VEREDICTO-FABLE-FINAL.md:88-90`).
- Causa probable: cada tanda añadió su pieza donde había hueco; nadie tenía el encargo de mirar el conjunto.
- Solución posible: un espacio único «Avisos» dentro de Ajustes con pestañas (Estado y encendido · Reparto · Umbrales ·
  Calibración · Utilidad), y que Aprendizaje enlace en vez de alojar la decisión de umbral. Es reorganización sin cambio de
  lógica, pero toca el camino crítico de encender avisos justo antes de la primera cuenta real: **riesgo alto de calendario**.

**P4 · La ruta `/ads/hallazgos` no es la lista de hallazgos.** Media · **D**
- Evidencia: la pantalla se titula «Diagnóstico de caídas: en pruebas» (`hallazgos/page.tsx:36`) y trata solo del hallazgo
  13. Se llega solo desde una franja al final de Hoy (`ADS/page.tsx:316-318`). La pestaña marcada es «Hoy» (`ads-tabs.tsx:43`).
- Impacto: no existe una lista completa de hallazgos (todos los tipos, abiertos y cerrados, con filtro por cuenta, tipo o
  fecha). Los cerrados solo se ven en la ficha y solo 30 días (`cuentas/[accountId]/page.tsx:237`). La pregunta «¿cuántas
  veces ha pasado esto en esta cuenta?» no tiene pantalla.
- Causa probable: la ruta se creó para el diagnóstico en sombra del paso 6 y heredó el nombre.
- Solución posible: decidir si hace falta el histórico de hallazgos (**O**) y, en todo caso, dar al diagnóstico su nombre
  y su sitio (encaja en el espacio «Avisos» de P3 o en Aprendizaje).

**P5 · Las subpáginas de Ajustes son botones en la cabecera, no navegación.** Media · **D**
- Evidencia: cuatro botones de enlace y un «Volver a Google Ads» en `actions` (`ajustes/page.tsx:42-72`), más un índice de
  anclas aparte para los bloques de la propia página (`:76-90`). Cada subpágina lleva su «Volver a Ajustes»
  (`avisos/page.tsx:26`, `conexion/page.tsx:32`, `dia-cero/page.tsx:26`, `previa/page.tsx:32`).
- Impacto: dos sistemas de orientación distintos en la misma pantalla (botones que salen de ella y anclas que no), y un
  patrón distinto del de la cuenta, que sí usa sub-pestañas.
- Solución posible: sub-pestañas de Ajustes con el mismo componente `Tabs`.

**P6 · Dos tablas de campañas distintas en la misma cuenta.** Media · **D**
- Evidencia: Resumen → «Campañas» con ventanas fijas de 7 y 30 días (`cuentas/[accountId]/page.tsx:252-254`;
  `visibility-section.tsx:166-178`) y Datos → «Por campaña», ordenable y con periodo (`datos/page.tsx:328`).
- Impacto: duplicidad de métricas con columnas distintas (encargo §16). La de Resumen no ordena ni enlaza a Datos.
- Causa probable: F3 (tanda 5A) y la pestaña Datos (un día después) resolvieron la misma necesidad por separado.
- Solución posible: una sola tabla de campañas (la de Datos) y en Resumen solo las campañas con algo que decir, enlazando.

**P7 · Leads va por cliente y todo lo demás por cuenta.** Baja · **D** (el hecho) / **H** (que moleste)
- Evidencia: `leads/[clientId]`; desde la ficha, «Leads del cliente» saca de las sub-pestañas y cambia la pestaña activa de
  Cartera a Leads (`cuentas/[accountId]/page.tsx:156-162`; `ads-tabs.tsx:44-45`).
- Es correcto en el modelo (el CRM es del cliente). El coste es un salto de contexto sin camino de vuelta a la cuenta.
- Solución posible: en la página de leads del cliente, enlaces a sus cuentas. A verificar si ya existen (no leí `client-leads.tsx`).

**P8 · Landings, anuncios y palabras clave no tienen sitio.** Media · **O**
- Evidencia: §1.4. Las landings se vigilan (`lib/ads/landing.ts`) pero su estado solo se ve en un bloque dentro de «Después
  del clic» (`signals-section.tsx:75`).
- Impacto: no hay vista «todas las páginas con gasto de la cartera y su estado». La próxima petición sobre landings no
  tiene dónde encajar sin una decisión de arquitectura de información.
- No es un defecto de hoy. Es la primera decisión que tendrá que tomar el Product Architect.

### 3.2 Experiencia de usuario

**P9 · La pantalla del hallazgo enlaza a sí misma y siempre vuelve a Hoy.** Media · **D**
- Evidencia: `FindingCard` pinta «Abrir el hallazgo» sin condición (`finding-card.tsx:126-128`) y la pantalla del hallazgo
  usa esa tarjeta (`hallazgos/[findingId]/page.tsx:87`). El botón de vuelta es «Volver a Hoy» aunque se llegue desde la
  ficha de la cuenta (`:52-56`).
- Impacto: para un hallazgo sin diagnóstico (14 de los 15 tipos), la pantalla «Hallazgo» es la misma tarjeta más unos
  enlaces a Google Ads (`:273-292`): un clic que no añade nada. Y al volver se pierde la cuenta de origen.
- Causa probable: la pantalla se diseñó para el hallazgo 13 y se generalizó.
- Solución posible: `showOpenLink={false}` en la pantalla propia; volver con el historial o con un parámetro de origen; y
  decidir qué aporta la pantalla a los otros 14 tipos (línea de tiempo del hallazgo, reglas que lo evalúan, ocurrencias
  anteriores) o no ofrecer el enlace cuando no hay nada más que ver.

**P10 · El hallazgo no dice con qué confianza se afirma ni de quién es.** Media · **D**
- Evidencia: `FindingView` trae `confidence` (`lib/ads/views.ts:47`) y las reglas la calculan (`finding-rules.ts:699`,
  `:766`, `:1403`), pero ninguna pantalla de hallazgo la pinta (búsqueda de `.confidence` en `ADS/`: solo términos,
  visibilidad y diagnóstico). La tarjeta tampoco enseña el cliente, el nivel ni el gestor; solo «Responsable técnico» como
  insignia (`finding-card.tsx:99`).
- Impacto: el encargo §16 pide distinguir observación, hipótesis y conclusión verificada, y responder «¿quién debe
  hacerlo?». Un hecho (cuenta suspendida) y una deducción estadística (parada por horas) se ven igual.
- Solución posible: una insignia «hecho / probable / posible» en la tarjeta, y cliente con nivel junto a la cuenta.

**P11 · Tres maneras de volver, y una contradicción escrita en el propio código.** Baja · **D**
- Evidencia: `mes/page.tsx:27` dice que se quitó «Volver a la cuenta» porque lo hacen las sub-pestañas (F9), pero sigue en
  `acuerdo/page.tsx:35`, `planificacion/page.tsx:45` y `terminos/page.tsx:38`. Datos no lo tiene. Aprendizaje repite «Hoy» y
  «Cartera» como botones (`aprendizaje/page.tsx:37-48`), y Leads y Ajustes llevan «Volver a Google Ads»
  (`leads/page.tsx:38-40`, `ajustes/page.tsx:67-71`), mientras Hoy dice expresamente que no se repiten
  (`ADS/page.tsx:66`).
- Impacto: menús redundantes (encargo §16) y cabeceras con hasta cinco botones.
- Solución posible: regla única: la navegación va en las pestañas; `actions` solo para acciones de la pantalla.

**P12 · Textos de conexión anteriores a OAuth.** Media · **D**
- Evidencia: el estado vacío de Hoy para un administrador dice «Pega la clave de la cuenta de servicio (o «SIM»…), el id
  de la MCC» y lleva a `/ajustes` (`ADS/page.tsx:84-85`). Desde el 30 nov la conexión es «Conectar con Google» y la clave
  JSON está en «Avanzado» (`ESTADO.md:937-950`; `ajustes-view.tsx:248`, `:283`). También «Cuentas de la MCC»
  (`ADS/page.tsx:181`, `:348`; `cartera/page.tsx:49`) y la pista «Cuenta de servicio» siempre que no sea simulado (`:347`).
- Impacto: es **lo primero que verá Enric el día de la primera cuenta real**, y le manda al método que pidió quitar.
- Solución posible: cambiar los cuatro textos y enlazar a `/ajustes/conexion`.

**P13 · «La herramienta no cambia nada en Google Ads» ya no es cierto tal cual.** Media · **D**
- Evidencia: lo afirman la cabecera de Hoy (`ADS/page.tsx:72`), la pantalla del hallazgo (`hallazgos/[findingId]/page.tsx:274`)
  y Planificación (`planificacion/page.tsx:40`). Pero Términos tiene «Aplicar en Google Ads» (`terminos/apply-section.tsx:28`).
  Ajustes lo dice bien: «Nunca cambia nada sin que una persona lo confirme» (`ajustes-view.tsx:248`).
- Impacto: una promesa de seguridad dicha de dos formas. La gestora que lea la primera y luego vea «Aplicar» dudará de las dos.
- Solución posible: una sola frase en `glossary.ts` y usarla en todas.

**P14 · Vocabulario: quedan flecos del glosario único.** Baja · **D**
- «Expediente de la cuenta» (`hallazgos/[findingId]/page.tsx:59`) frente a «ficha de la cuenta» (`datos/page.tsx:69`, `:223`)
  y «Resumen» (pestaña).
- «Sin evaluar» como tercera carencia en la ficha (`cuentas/[accountId]/page.tsx:190`), cuando el glosario fija dos y manda
  `sin_evaluar` a «no comprobado» (`glossary.ts:52`).
- Clave en crudo: `p.health` sin pasar por `HEALTH_LABEL` (`cuentas/[accountId]/page.tsx:181`); Hoy sí lo traduce (`ADS/page.tsx:134`).
- Cambios en crudo en la ficha: `c.resourceType` y `c.operation.toLowerCase()` (`cuentas/[accountId]/page.tsx:387-388`); Hoy
  usa `changeLabel` (`ADS/page.tsx:328`).
- Causa probable: la ficha conserva formateadores locales (V4) y quedó fuera de la pasada del lote 5C.

**P15 · Numeración del guion a medias y en orden distinto según la pantalla.** Baja · **D**
- Evidencia: el índice de Resumen mezcla secciones numeradas y sin numerar («1-3 · Guion», «4 · …», «5 · …», «Después del
  clic», «6-7 · …», `cuentas/[accountId]/page.tsx:113-126`). Planificación ordena «5 · ¿Dónde hay margen?» antes que «4 ·
  ¿Dónde se va el dinero…?» (`lib/ads/plan-labels.ts:22-23`).
- Impacto: el número promete un orden que la pantalla no respeta.

**P16 · Confirmaciones solo con `window.confirm`, también en lo irreversible.** Media · **D** (el hecho) / **H** (el riesgo)
- Evidencia: 33 usos. Incluye «Borrar todos los enlaces lead ↔ clic… No se puede deshacer» (`client-leads.tsx:264`),
  «Suprimir este lead» (`:456`), congelar el mes (`revision-ui.tsx:430`) y desconectar Google (`conexion-view.tsx:64`).
  `components/ui/dialog.tsx` existe y Ads no lo usa.
- Impacto: el diálogo del navegador no permite jerarquía (qué se borra, cuánto), ni un botón destructivo distinto del
  de por defecto, y se acepta con Intro. Para escrituras en Google Ads sí hay un flujo propio de «Preparar» y «Confirmar»
  (`write-plan.tsx`): el patrón bueno existe, no se usa en el resto.
- Solución posible: un `Confirm` del módulo sobre `dialog` para lo destructivo; `confirm()` puede quedarse en lo trivial.

**P17 · Explicaciones que siguen solo al pasar el ratón.** Baja · **D**
- Evidencia: `title=` en cabeceras y celdas de Datos (`datos/page.tsx:59`, `:64`, `:256`, `:260`, `:357`, `:362`, `:400`) y en
  `Check3` (`hallazgos/[findingId]/page.tsx:27`). U26 se cerró para Cartera y tarjeta; Datos se construyó después.
- Impacto: no llegan a teclado ni a táctil. En Datos explican justo las cifras difíciles (cuota, perdida por ranking).

**P18 · «Esperando al cliente» admite una fecha pasada.** Baja · **D**
- Evidencia: `<Input type="date">` sin `min` (`finding-card.tsx:239`). T5 de la tanda 4 pedía `min` y tres atajos.
- **H:** no he leído si el servidor la rechaza (`respondAdsFindingAction`).

### 3.3 Diseño de interfaz

**P19 · Resumen de la cuenta: once secciones seguidas.** Media · **D** (el recuento) / **H** (la carga)
- Evidencia: 4 cifras, índice, Hallazgos, Campañas, Visibilidad, Acuerdo, Guion 1-3, punto 4, punto 5, Después del clic,
  Guion 6-7, y dos plegadas (`cuentas/[accountId]/page.tsx:185-402`). El índice de 11 anclas se desplaza en horizontal (`:195`).
- U7 ya mejoró el orden. Lo que queda: la pantalla sirve a dos tareas distintas, **mirar la cuenta** (cifras, hallazgos,
  campañas) y **hacer la revisión periódica** (guion de 7 puntos), y las presenta como una sola tira.
- Solución posible: separar «Resumen» (estado) de «Revisión» (guion) como sub-pestañas. A validar con Eury antes: puede que
  prefiera todo junto. **Preferencia de quien usa la pantalla, no del auditor.**

**P20 · Datos: once tarjetas de cifra antes del gráfico.** Media · **H**
- Evidencia: `cards` tiene 11 métricas en rejilla de 4 columnas (`datos/page.tsx:201`, `:226-230`), tras la sección «Periodo»
  y tres barras de pestañas.
- Hipótesis: en un portátil el gráfico y la tabla quedan bajo el pliegue. El plan de UX del SEO fijó «como mucho 4 cifras
  y una acción principal por pantalla» (`PLAN-UX-SEO.md:78`). **Hay que verlo en pantalla.**

**P21 · Cartera: 13 columnas y 1.320 px de ancho mínimo.** Baja · **H**
- Evidencia: `min-w-[1320px]` (`cartera-table.tsx:151`); primera columna fija (`:106`).
- Está bien resuelta para lo que es. Dos mejoras de experto: «Sale en» no se ordena (`:160`, sin `th()`), y faltan los
  filtros F5 («Medición rota», «Gasta sin leads», «Sin cliente»), cuyos datos ya están en la fila. **O**.

**P22 · El esqueleto de carga es el de Hoy para todas las pantallas.** Baja · **D**
- Evidencia: `ADS/loading.tsx:10-16` (4 tarjetas y 2 bloques) sirve a Cartera, Leads, Aprendizaje y Ajustes. F10 de la tanda 4.
- Impacto: salto de maquetación al llegar el contenido. **E** en buena parte.

**P23 · Sin gráficas fuera de Datos.** Baja · **O**
- Evidencia: el único gráfico es `DailyChart` (`datos/page.tsx:239`). Cartera da la tendencia en texto («▲ 12 frente a 9»,
  `cartera-table.tsx:227-231`), con criterio: «con pocos leads, el porcentaje engaña».
- No es un defecto. Una minigráfica de 14 días por fila ayudaría a ver forma además de dirección. Solo si se valida.

### 3.4 Utilidad operativa (encargo §8, último bloque)

| Capacidad | Juicio | Evidencia y hueco |
|---|---|---|
| Detectar problemas rápido | **Buena** | Cabecera de Hoy con el tono de lo peor (`ADS/page.tsx:91-104`) |
| Priorizar | **Buena dentro de Hoy; floja entre cuentas** | Orden por gravedad y dinero en riesgo. Hueco: Hoy no agrupa ni filtra por cuenta, cliente o tipo; solo «Solo lo mío» (`:61-65`). Urgente, Vencido y Esperando no tienen tope (`:215`, `:225`, `:288`). **O** |
| Identificar causas | **Buena para el tipo 13, básica en el resto** | Ver P9 y P10 |
| Actuar | **Buena** | 8 respuestas, tareas, lote de términos. Sin acciones en bloque sobre varios hallazgos. **O** |
| Comprobar resultados | **Existe pero dispersa** | Tres sitios (§1.5). La tarjeta de un hallazgo resuelto no enlaza a su efecto medido. **O** |
| Impacto económico | **Parcial** | «€ al día en riesgo» solo si la regla lo calcula (`exposure: null` en varias, `finding-rules.ts:633`, `:698`, `:765`). Hoy no suma el riesgo abierto. **O** |
| Muchas cuentas | **Buena** | Cartera con búsqueda, filtros y URL. Prueba de carga con 25 cuentas (`ESTADO.md:1058`) |
| Reducir trabajo manual | **Buena en diseño; sin medir** | Ninguna cuenta real conectada todavía (`VEREDICTO-FABLE-FINAL.md:246-249`). **L** |

**Eficiencia de experto (O, no defecto):** no hay atajos de teclado en la bandeja, ni selección múltiple, ni un salto
«siguiente cuenta» dentro de la ficha (hay que volver a Cartera). La paleta de comandos global existe (`⌘K`,
`components/app-shell/command-palette.tsx`) pero sus palabras clave llevan solo a la entrada del módulo (`nav.ts:189`), no a
una cuenta por nombre. Cambiar eso toca un compartido.

### 3.5 Accesibilidad (desde el código)

- **Bien (D):** `aria-current` en pestañas, `aria-sort` en cabeceras ordenables, `aria-pressed` en filtros, `role="status"`
  en 49 mensajes, foco visible global, `sr-only` en el buscador, iconos con `aria-hidden`, color siempre con texto.
- **A revisar (D):** `scope` en `th` solo en Datos (16 usos para 26 tablas); `<caption>` en 4. P17 (`title`).
- **Sin poder comprobar (H):** contraste real de `text-warning-strong` sobre `bg-warning-soft` y de `text-muted-foreground`
  a 12 px; orden de foco con la primera columna fija; tamaño táctil de botones `h-7` (`cartera-table.tsx:114`).

### 3.6 Recuento

| Clase | Problemas |
|---|---|
| Demostrado | P1, P2, P3, P4, P5, P6, P9, P10, P11, P12, P13, P14, P15, P17, P18, P22 y el hecho de P7, P16, P19 |
| Hipótesis | P20, P21, el riesgo de P16, la carga de P19, la molestia de P7 |
| Oportunidad | P8, P23 y los huecos de §3.4 |
| Limitación técnica | P2 (necesita un compartido); validar con cuenta real |
| Preferencia estética | parte de P22; ninguna otra propuesta de este informe es estética |

**Lectura de conjunto (INFERENCIA):** los fallos de pantalla ya se cazaron en las seis tandas. **Lo que queda es casi todo
de arquitectura de información**: contexto que no persiste (P1, P2), funciones repartidas (P3, P6), nombres que no
corresponden a lo que hay (P4, P13, P14) y patrones de navegación distintos para lo mismo (P5, P11). Es justo lo que no ve
una revisión de diff, y lo que el encargo dice echar en falta.

---

## 4. Contradicciones entre documentos y código

| # | Dice una cosa | Dice otra | Vigente |
|---|---|---|---|
| C1 | `docs/ESTADO.md:27` «Rama `main`: último despliegue `79eab5d2` (23 nov)… 61 migraciones» | `main` está en `2c3d0aca` (1 dic) y la última migración es la 0098 (`ESTADO.md:972`) | El código. La línea 27 de la cabecera está sin actualizar desde el 23 nov; la línea 6 sí está al día |
| C2 | `DISENO-TECNICO-ADS.md` §1 (línea 30): autenticación con cuenta de servicio | `ESTADO.md` §6.90: OAuth con el correo de Enric; la cuenta de servicio pasa a «Avanzado» | §6.90 y el código. El §1 del diseño es historia; los textos de Hoy siguen en la versión vieja (P12) |
| C3 | Hoy, Hallazgo y Planificación: «la herramienta no cambia nada en Google Ads» | `apply-section.tsx:28`; `ESTADO.md:952-963`: escribe negativas con «Preparar» y «Confirmar» | Escribe, apagado por defecto y con confirmación humana (P13) |
| C4 | `VEREDICTO-FABLE-FINAL.md:258-266`: E1, E2, E3, E4, E5, E8 y E9 abiertos | `ESTADO.md:1061-1071`: hechos en el lote final | ESTADO (posterior). El veredicto es una foto del commit `0800bcfd`. **No he verificado cada E en el código** |
| C5 | `ESTADO.md:1147` y el título de `tests/ads-ficha.test.ts:83`: cinco sub-pestañas | `ads-tabs.tsx:56-61`: seis, con Datos | El código y §6.89 |
| C6 | `mes/page.tsx:27`: «sin "Volver a la cuenta" (lo hacen las sub-pestañas)» | Acuerdo, Planificación y Términos lo conservan | Sin decidir: es una regla aplicada en una de cuatro pantallas (P11) |
| C7 | `CLAUDE.md` (Seguridad): el arnés **prohíbe** `curl\|wget … \| sh` y **pregunta** al editar esquema y migraciones | En `main` es así (`.claude/settings.json`). En la copia de trabajo `C:\dev\kijutech-tool` hay un cambio **sin confirmar** que quita esas líneas de `deny` y las dos de esquema y migraciones, y añade preguntas para `sh` y `bash -c` | `main`. El cambio local es de Enric (CLAUDE.md: «ampliar permisos lo hace siempre Enric»). Lo anoto porque el Product Architect no debe tocar ese archivo y porque la frase de CLAUDE.md dejará de ser cierta si se confirma |
| C8 | `CLAUDE.md`: tras cada despliegue, iniciar sesión en `http://127.0.0.1:3000` | Memoria del proyecto: no arrancar la aplicación local, porque comparte el bot de Telegram con producción | Afecta a la validación en navegador del piloto: hace falta el entorno de pruebas aislado (`ESTADO.md` §6.27) |
| C9 | Glosario global de Ayuda: 36 términos, «un nombre por concepto» (`ESTADO.md:718`) | `lib/ads/glossary.ts`: glosario propio; el global no tiene ningún término de Ads (búsqueda vacía en `dashboard/ayuda/`) | Los dos, cada uno en su ámbito. No se contradicen, pero «Ayuda» no explica Ads |
| C10 | `PLAN-UX-SEO.md:80`: «Un solo lenguaje visual en toda la app. Las piezas van a `components/ui`» | Ads: 0 usos de `KpiCard`, `SeverityBadge`, `.data-table`, `dialog` (§2.3) | El principio está aprobado para SEO; nunca se declaró transversal en `CLAUDE.md`. Es un hueco de gobierno, no un incumplimiento |
| C11 | `REVISION-FABLE-29NOV.md:684-685`: «la sección 4 (robustez) no llegó a escribirse» | — | Sigue sin existir en ese documento; las tandas 3 y 6 cubrieron parte |

**Estado real de la auditoría U1-U32** (verificado donde cito línea; el resto, según `ESTADO.md` §6.82-6.88):
resueltos U1-U17 y la mayoría de U18-U32. **Flecos comprobados:** U18 (`cuentas/[accountId]/page.tsx:181`), U19 (P14),
U25 (V3 y V4), U26 (P17), F5, F6 (la próxima revisión sigue al final, `review-script.tsx:226`), F8 (P2), F9 (P11), F10 (P22),
T5 (P18).

---

## 5. Infraestructura existente y encaje del Product Architect

### 5.1 Lo que hay (HECHO)

| Pieza | Dónde | Qué cubre | Qué no cubre |
|---|---|---|---|
| Regla de UX mínima | `CLAUDE.md` | Lista de comprobación por entidad, lista y formulario | No dice dónde va una función ni cómo se relaciona con lo existente |
| Protocolo de decisión | `CLAUDE.md` | Tres puntos de vista, tres alternativas, hipótesis cuestionada, auditoría Opus alta, constancia | Es genérico: no obliga a inventariar pantallas ni componentes antes de decidir |
| `revisor-codigo` | `.claude/agents/revisor-codigo.md` | Fallos, seguridad, arquitectura, migraciones, coste de IA. Solo lectura. `model: sonnet` | **Excluye expresamente** el estilo («No informes de gustos de estilo», línea 33). La UX no la revisa nadie por diseño |
| Mapa Visual | `lib/ads/process-map.ts` (70 nodos) + `scripts/check-architecture-map.js` | Procesos, tablas, prompts, automatizaciones; falla el cierre si falta un nodo | **No es un mapa de navegación.** Las pantallas son un nodo de texto (`ads-pantallas`, `:414`) |
| `docs/ESTADO.md` | 3.072 líneas | Estado vivo; un apartado por tanda con lo que cambió en pantalla | Es cronológico: no hay una vista «así es hoy la navegación de Ads» |
| Documentos de sesión | `docs/sessions/` | Decisiones tomadas en auto | — |
| Glosario y formato | `lib/ads/glossary.ts`, `format.ts` + `tests/ads-idioma.test.ts` | Vocabulario vigilado por pruebas | Solo las etiquetas centralizadas; los textos sueltos de las pantallas se escapan (P14) |
| Pruebas de pantalla | `tests/ads-ficha.test.ts` (lee el código fuente y afirma estructura), `tests/pantallas.test.ts`, pruebas `pantallas-*` del despliegue (abren cada pantalla fija con tres roles por HTTP) | Que la pantalla responde y que cierta estructura existe | No hay navegador: ni maquetación, ni foco, ni desbordes. `package.json` no tiene Playwright ni librería de DOM |
| Arnés | `.claude/settings.json` | Solo `permissions` (`ask` y `deny`) | **No hay `hooks`**, ni `.claude/skills`, ni `.claude/commands` |
| Precedente de auditoría UX | `REVISION-FABLE-29NOV.md` §3, `REVISION-FABLE-TANDA4.md` | Formato probado: identificador (U, F, T), evidencia con línea, cambio exacto, esfuerzo; después, prueba con el identificador en el nombre | Se hizo a mano, a posteriori y pantalla a pantalla |
| Principios de UX escritos | `docs/PLAN-UX-SEO.md` §3 (7 principios), `docs/DISENO-UX-REORGANIZACION.md` §3.4 | Aprobados por Enric para SEO y para la navegación global | No están declarados transversales |

### 5.2 Encaje sin duplicar (RECOMENDACIÓN)

1. **El Product Architect es la especialización del protocolo de decisión para todo lo que tiene interfaz, no un protocolo
   paralelo.** Mismos pasos; lo que añade es un paso 0 obligatorio, el inventario: qué pantallas, entidades y componentes
   existen ya para esa necesidad (lo que este informe hace en §1). La constancia va donde ya va: documento de sesión y
   apartado en `docs/ads/`.
2. **La regla de UX mínima se queda como está** y pasa a ser la lista de salida del Quality Gate. No reescribirla.
3. **El auditor de UX llena un hueco, no pisa al revisor.** `revisor-codigo` no mira UX a propósito. El auditor debe
   copiar su disciplina, que es lo que lo hace fiable: solo lectura, filtro de confianza, archivo y línea, «cero hallazgos
   es válido», veredicto de tres valores. Y añadir la clasificación del encargo (demostrado, hipótesis, estética,
   oportunidad, limitación), que evita que una preferencia bloquee una fusión.
4. **El mapa de navegación debe salir del código, no de un documento a mano.** Las fuentes de verdad ya existen:
   `ads-tabs.tsx`, `nav.ts` y el manifiesto de `next build` que ya usan las pruebas `pantallas-*`. Un
   `NAVIGATION-MAP.md` escrito a mano se quedaría viejo en una tanda (ver C1 y C5, que son eso mismo). Mejor una
   comprobación al estilo de `check-architecture-map.js`: toda ruta de `ADS/` aparece en una pestaña o está declarada como
   pantalla hija, y todo tramo tiene etiqueta de miga. Habría cazado P2 y P4.
5. **No crear un segundo glosario.** `lib/ads/glossary.ts` es la fuente; el documento de conocimiento lo cita.
6. **Conocimiento persistente mínimo, dentro de `docs/ads/`**, no trece archivos: (a) contexto de producto y de quién usa
   cada pantalla; (b) arquitectura de información vigente con sus decisiones y lo retirado; (c) patrones aprobados y
   antipatrones del módulo (§2.4 y §2.5 de este informe son el borrador). Lo transversal (principios) ya está en
   `PLAN-UX-SEO.md` §3: proponer a Enric declararlo común en vez de reescribirlo.
7. **El formato de hallazgo ya está inventado**: el de las revisiones de Fable. Reutilizarlo tal cual, con su prueba.
8. **Lo objetivo, a pruebas del mismo estilo que `ads-ficha.test.ts`** (leen el código y afirman): ninguna pantalla define
   su propio `money`; todo `PageHeader` de una sub-pantalla de cuenta nombra la cuenta; ningún `title=` como única
   explicación; todo tramo de ruta con miga. Son baratas y no añaden dependencias.
9. **Validación en navegador: tres obstáculos reales** que la propuesta final debe resolver, no dar por hechos:
   no hay Playwright (dependencia nueva = línea roja 5 de `CLAUDE.md`, se pregunta); todo corre en Docker, nunca en el
   host; y la aplicación local no debe arrancarse con el bot (C8). El entorno de pruebas aislado de §6.27 y el modo «SIM»
   de Ads son la base natural.
10. **Activación:** hoy no existe ningún mecanismo que imponga nada salvo `permissions`. Todo lo demás depende de que el
    modelo siga `CLAUDE.md`. La propuesta debe decirlo así y no llamar «obligatorio» a una instrucción. (Los mecanismos
    oficiales los cubre otro informe de esta fase; aquí solo consta que el repositorio parte de cero en `hooks` y `skills`.)
11. **Gobierno:** el agente no edita `.claude/settings.json`, `CLAUDE.md` ni sus propias reglas (C7). Y los compartidos
    (`components/ui`, `components/app-shell`, `globals.css`) quedan fuera del piloto salvo autorización: P2 es el primer
    caso real y conviene presentarlo a Enric como tal.

---

## 6. Candidatos a sección piloto

Criterios del encargo §20, fase C: representativa, útil de verdad, problemas identificables, alcance acotado, riesgo
controlable, resultado medible.

### A · La cuenta: contexto persistente y Resumen

- **Qué:** cabecera de cuenta en el layout, títulos de las seis sub-pantallas, una sola tabla de campañas, navegación de
  vuelta, vocabulario y formato de la ficha, próxima revisión arriba. Problemas P1, P6, P11, P14, P15, F6 y, con permiso, P2.
- **A favor:** es donde se trabaja una cuenta; problemas demostrados y de arquitectura de información (lo que el encargo
  quiere evaluar); todo dentro de `ADS/cuentas/[accountId]/`; sin esquema ni acciones nuevas; medible sin opinión (capas
  de navegación, sub-pantallas que nombran la cuenta, formateadores locales, bloques duplicados, pasos hasta «Abrir
  Google Ads» desde Términos). Ya hay prueba del mismo estilo (`ads-ficha.test.ts`). Obliga a tomar la decisión sobre un
  compartido (P2), que es parte de lo que el piloto debe ejercitar.
- **En contra:** la ficha es la pantalla más grande (405 líneas más 8 componentes); la cabecera en el layout añade una
  consulta por navegación; P19 (separar Resumen y Revisión) necesita la opinión de Eury y debe quedar fuera del primer corte.

### B · El hallazgo de punta a punta

- **Qué:** Hoy → tarjeta → pantalla del hallazgo → Datos → vuelta. Problemas P4, P9, P10, P17, P18 y la lista de hallazgos.
- **A favor:** es el bucle central del producto (detectar, diagnosticar, actuar, comprobar) y responde a las preguntas
  operativas del encargo §16 una por una; alcance pequeño (3-4 archivos).
- **En contra:** Hoy y la tarjeta ya se han rehecho tres veces en dos días: mejora marginal menor y más riesgo de tocar lo
  que acaba de estabilizarse. Decidir qué aporta la pantalla del hallazgo a los otros 14 tipos es diseño nuevo, no
  reorganización: más difícil de comparar antes y después. La lista de hallazgos probablemente pida consulta nueva.

### C · «Avisos» como un solo espacio

- **Qué:** juntar los siete sitios de P3 y ordenar las subpáginas de Ajustes (P5).
- **A favor:** es el problema de arquitectura de información más grave y más claro; medible en pasos y en pantallas visitadas.
- **En contra:** solo lo usa el dueño; toca el camino de encender avisos días antes de la primera cuenta real, con el
  veredicto pendiente de la sombra; mueve piezas entre Ajustes, Aprendizaje y Hoy (alcance ancho); un error aquí puede
  acabar en un aviso mal enviado. Mal candidato para estrenar un proceso.

### Preferencia: A

Es la única que cumple los seis criterios a la vez. Recomiendo acotarla en un primer corte a **«contexto de cuenta»**:
P1, P11, P14, P15, F6 y la decisión sobre P2. La tabla de campañas (P6) y la separación Resumen y Revisión (P19) quedan
como segundo corte, tras ver el primero. B sería el segundo piloto. C debe esperar a que pasen las dos semanas de sombra
con cuenta real.

**Aparte del piloto:** P12 y P13 (textos de conexión y la frase de seguridad) son correcciones de una línea que conviene
hacer antes del día de la cuenta real, con o sin Product Architect. No las metería en el piloto: no evalúan nada.

---

## 7. Lo que hay que verificar en un navegador

1. Altura real de las capas de navegación en Datos y en Resumen a 1366 × 768: cuánto contenido queda sobre el pliegue (P1, P20).
2. Que el índice fijo de la ficha (`sticky top-14`) no tape los títulos al saltar a un ancla (`scroll-mt-32`).
3. Migas reales en Datos, Hallazgo y subpáginas de Ajustes (P2). Se deduce del código con seguridad alta, pero no lo he visto.
4. Cartera con 25 cuentas: desplazamiento horizontal con la primera columna fija, y orden de foco.
5. Contraste de `text-warning-strong` sobre `bg-warning-soft` y de los textos a 12 px en claro y oscuro.
6. `Explain` dentro de celdas alineadas a la derecha: que el desplegable no descoloque la fila.
7. Salto de maquetación entre `loading.tsx` y Cartera, Leads y Ajustes (P22).
8. Tarjeta de hallazgo con «Otra respuesta» abierta y formulario de motivo en móvil.
9. Flujo «Preparar» y «Confirmar» de Términos en modo simulado (no lo he leído).
10. Tiempos de carga de la ficha con la cabecera en el layout, si se hace.
