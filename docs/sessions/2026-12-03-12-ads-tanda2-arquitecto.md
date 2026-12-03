# Google Ads: tanda 2 del piloto Product Architect (Términos, Mes y Planificación en vistas)
**Fecha:** 2026-12-03
**Rama:** feature/ads-rediseno
**Commit:** 6ede52bf (más los arreglos del revisor del mismo cierre)

## Qué se construyó
- **Diseño:** propuesta del arquitecto de producto (Fable 5.2) a partir de PATRONES-UI-ADS §5 (PA-PRES-01, «una vista, una pregunta»). **Construcción:** un agente con Fable 5.2. **Revisión:** revisor de código con Fable 5.2. Por petición de Enric, los subagentes van con Fable.
- **`lib/ads/vistas.ts`:** `TERMINOS_VISTAS`, `MES_VISTAS`, `PLAN_VISTAS`, `PLAN_VISTA_SECTIONS` y `frenaPorSinGuardar` (regla pura de la guarda).
- **Términos** (`terminos/term-batch.tsx` y `page.tsx`), de 7 bloques a 4 · 1 · 2:
  - Lote: propuestas, pegar, aplicar y sin propuesta;
  - Explorar: fragmentos y enlace a Rendimiento → Términos de búsqueda;
  - Listas y estado: listas de la cuenta y estado del lote.

  Encima, una línea de estado («Lote del… · próximo el…»). Un error de descarga sale en rojo y como aviso en su pestaña.
- **Mes e informe** (nuevo `mes/mes-view.tsx`), de 7 a 3 · 4:
  - Cierre: cifras, cierre y previsión;
  - Informe al cliente: informe, ficha de reunión, qué hicimos y de dónde vienen los leads.

  El mes viaja con la vista.
- **Planificación** (nuevo `planificacion/plan-view.tsx` y `plan-section.tsx`), de 14 a 5 · 2 · 2 · 2 · 2: Margen, Dinero y anuncios, Para el cliente, Resultados, y Ajustes y datos. La revisión pasa a ser una barra común (`PlanBar`).
- **Guarda de cambios sin guardar:** `ReportEditor` y `CloseMonthForm` marcan `data-sin-guardar`. `ViewTabs` no cambia de vista al primer clic y avisa en la página, sin ventana del navegador. Al guardar, el aviso se va solo (revisor).
- **Confirmaciones en la página:** «Rehacer el lote» y «Rehacer» la planificación pasan de `confirm()` del navegador a confirmación en la página (trinquete AP-08 de 33 a 31).
- **`lib/ads/smoke.ts`:** el despliegue abre 15 direcciones de la ficha (las vistas que no son la de por defecto también).
- **Pruebas:** `tests/ads-ux-vistas.test.ts` pinta las diez vistas con administración, edición y lectura. El lector no ve botones; quien edita conserva todas las acciones.
- **Documentos:** `PATRONES-UI-ADS.md` §5, `ARQUITECTURA-INFORMACION-ADS.md`, `PRODUCTO-ADS.md` y `docs/ESTADO.md` §6.101.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Nada se quita por Rendimiento.** Términos no tenía tabla de términos en crudo: se enlaza a Rendimiento → Términos de búsqueda en vez de duplicarla.
- **«Decidir» y «pegar y aplicar» siguen en la misma vista**, para no alejar el «Deshacer 10 s» del flujo diario.
- **`PlanBar key={vista}`** (revisor): los mensajes de la barra («Marcada como leída») no se arrastran de una vista a otra.

## Qué verificar manualmente
- **Términos:**
  - la línea de estado cabe en una línea;
  - el flujo aprobar → Deshacer → copiar → Preparar/Confirmar funciona en «Lote»;
  - «Rehacer el lote…» funciona en «Listas y estado».
- **Mes:**
  - cambiar de mes conserva la vista;
  - con el informe editado, el primer clic en «Cierre» avisa y el segundo sale; al guardar, el aviso desaparece.
- **Planificación:**
  - en «Margen», si las propuestas empiezan antes de 450 px de altura;
  - a 390 px, las cinco pestañas y la barra.
- **Con Eury:** si «Sin propuesta» se queda en «Lote» o pasa a «Explorar».

## Pendientes detectados
- La barra de meses y las sub-pestañas de la cuenta son enlaces normales: un informe sin guardar se pierde al cambiar de mes sin avisar. Ya pasaba antes.
- Los formularios de Planificación (motivo de «Descartar», ajustes) no marcan `data-sin-guardar`: al cambiar de vista se pierde una línea escrita.
- El escenario de pantallas tras el despliegue recorre 7 direcciones más: vigilar su duración (tope de 170 s).
- **Pruebas de `ads-hallazgos` hacia el mediodía:** fallan también con el código anterior (ventana horaria del simulado y trabajador local en paralelo) y pararon tres despliegues. El arreglo es fijar la hora en la prueba.

## Añadido el 3 dic por la tarde: pruebas frágiles al mediodía
- **Causa:** el planificador de Ads lanza las pasadas de métricas por reloj (06:30, 13:00 y 19:00) para todas las empresas con la descarga encendida, también las que crean las pruebas. El trabajador de la app local las corría en paralelo con la prueba: descargas, evaluaciones y avisos, con deadlocks y claves ajenas rotas al borrar la empresa de pruebas.
- **Arreglo** (`tests/mocks/ads-quiet.ts`, `quietAdsTenant`): marca como hechas las pasadas del día y pausa las programaciones de la empresa de pruebas. Se usa en `ads`, `ads-hallazgos`, `ads-compat` y `ads-cupo`. Solo usa datos que el trabajador ya respeta, así que vale aunque la app local sea de una versión anterior.
- **Comprobado en producción:** «Dispositivos y redes» de CentrosDym tras la pasada de mediodía. El total (19 conversiones, 8,54 € de CPL) cuadra con el Resumen.

## Añadido el 3 dic, 16:00: prueba de restauración
- La lanzó Enric (`scripts/run-restore-test.sh`). El primer intento restauró bien, pero marcó «fallo» por 271 tablas frente a 273: la copia es de las 03:00 y la 0101 llegó a las 11:27.
- `scripts/restore-test.sh` ya no cuenta como fallo las tablas de migraciones posteriores a la copia (`c9fe741c`, desplegado).
- Segundo intento: **ok**. `backup_daily_20261203_0300`: 271 tablas; encargos/clientes/jornada 967/42/1; «2 tablas nuevas de 1 migraciones posteriores».
- **Pendiente:** averiguar qué segunda tabla apareció en producción después de las 03:00 sin migración (la 0101 crea solo `ads_daily_segment`).
- **Resuelto (3 dic, tarde):** las tablas «de más» de producción son particiones mensuales de Search Console (`gsc_daily_yAAAAmMM`), que crea la app al llegar el primer dato de cada mes (`lib/core/gsc.ts`). Producción tiene 17 (de julio de 2025 a diciembre de 2026); en local no hay datos de Search Console. La que apareció tras la copia de las 03:00 es casi seguro `gsc_daily_y2026m12` (los datos del 1 dic llegan con unos dos días de retraso). `restore-test.sh` ahora las cuenta aparte, y `server-status.sh --tablas` lista las tablas en solo lectura.

## Añadido el 3 dic, tarde: despliegues más rápidos (aprobado por Enric: 1, 2 y 5)
- `scripts/test-commit.sh`: pasa la batería completa y el Mapa Visual sobre un commit exacto y deja una marca en `~/.kiju-tested/<commit>`. `deploy.sh` no repite las pruebas de un commit con marca (~4 min menos; `--repetir-pruebas` las fuerza). Al pasar las pruebas, el propio `deploy.sh` también deja la marca.
- `lib/operaciones/sim/scenarios-pantallas.ts`: las pruebas de pantallas abren las páginas de 3 en 3 (el servidor tiene 1 CPU) (`mapLimit`), en el mismo orden.
- Norma: desplegar por tandas, no tras cada arreglo pequeño (cada despliegue tarda 12-15 min).
- **Pendiente de Enric:** la caché de compilación de Next.js entre despliegues (~2-3 min menos). Toca el `Dockerfile`, que es línea roja.
