# FICHAS-A: buscador de Clientes y lote «Completar fichas desde internet»
**Fecha:** 2026-12-16  
**Rama:** codex/fichas-multifuente  
**Commit:** pendiente (este encargo no usa Git; Codex valida, hace el commit y rellena el hash)

Encargo FICHAS-A, intento 1, riesgo alto. Base: `03bab4b9`. Sin migraciones, sin dependencias, sin llamadas reales ni
credenciales ni datos de clientes. No se ha ejecutado nada (ni pruebas ni comprobación del mapa): solo edición de archivos.

## Qué se construyó
- `lib/core/client-search.ts` (nuevo): reglas puras del buscador (sin tildes, mayúsculas ni espacios repetidos; todas las
  palabras en nombre o alias; `?q=` cambia sin tocar los demás parámetros; tope de 100 caracteres).
- `app/(dashboard)/dashboard/clientes/clientes-view.tsx`: la búsqueda vive en `?q=` (filtra al entrar, se escribe con
  `history.replaceState` tras 250 ms sin pedir la página, sigue a atrás/adelante sin pisar lo que se teclea), botón y
  Escape para limpiar, estado sin resultados con «Ver en todos los estados y niveles (n)» y «Limpiar la búsqueda».
- `lib/agentes/ficha-research.ts`: el código anota lo que devolvió cada consulta de la ficha de Google (`googleEvidence`:
  título, dominio, cid…); la IA entrega además `identidad` y `procedencia` (`EVIDENCE_RULES`, en código); `sanitizeResearch`
  las limpia (solo `confirmada: true` literal, URLs web por clave de la ficha). Separa «lo que vende» de lo contratado.
- `lib/operaciones/client-research.ts`: `onlyEmpty` con modo `strict` (ni añade a notas ni alias) y filtro SSRF de URLs
  (`isPublicUrl`, sin credenciales) también para la investigación manual; `enqueueResearch` acepta el id del lote.
- `lib/operaciones/client-batch-rules.ts` (nuevo): identidad fiable, procedencia por dato, plan de cada vuelta del lote,
  gasto y fichas reintentables (puras).
- `lib/operaciones/client-batch.ts` (nuevo): trabajo `ops.fichas_lote` (cadena), pasar cada investigación a la ficha,
  lanzar (candado de PostgreSQL, un lote por cuenta), cancelar, reintentar, vista del lote y fichas candidatas.
- `lib/operaciones/client-batch-actions.ts` (nuevo): cuatro acciones, todas `requirePermission('admin')`.
- `lib/operaciones/agent-capabilities.ts`: registra el trabajo del lote.
- `app/(dashboard)/dashboard/clientes/fichas-batch.tsx` (nuevo) y `page.tsx`: panel para administración (elegir, tope,
  confirmar, seguimiento cada 10 s solo de la base, cancelar, reintentar, procedencia y dudas).
- `lib/core/clients-process-map.ts`: paso nuevo `cli-completar-lote` y `cli-investigar` al día (Mapa Visual).
- Pruebas: `tests/clientes-buscador.test.ts`, `tests/fichas-lote.test.ts` (nuevas) y las cuatro acciones en
  `tests/seguridad.test.ts`.
- Documentos: `docs/DISENO-INVESTIGAR-FICHA.md` §Lote, `docs/ESTADO.md` (cabecera, §6.128 y cronología) y este documento.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Sin tabla de lotes:** el lote es una cadena de trabajos en `jobs` (clave por vuelta) y cada investigación lleva
  `lote` en su carga; el resultado se marca con `lote_estado`/`lote_detalle`. La cancelación, en `ops_settings`
  (`fichas_lote_cancelado`). Motivo: el encargo pide evitar migraciones.
- **Identidad por fuentes que no son la IA:** la confirmación de la IA no basta; hace falta la web que ya tenía la ficha
  o una ficha de Google (anotada por el código desde DataForSEO) que enlace a esa web y se llame como el cliente. Un
  homónimo con otra web o dudas sobre la identidad → «Revisar en la ficha» (vista previa de siempre, sin marcar vista).
- **Datos legales solo de la web oficial;** de la ficha de Google, solo sector, zona, tipo de negocio y locales, y solo
  si el enlace lleva el cid exacto de una ficha comprobada.
- **Modo estricto** en el lote: no se añade a unas notas con texto ni se proponen alias (en la investigación manual se
  sigue haciendo, con revisión humana). La procedencia queda en la memoria del cliente («contexto», aceptada).
- **Cancelar no aplica lo que termine después:** queda para revisar en la ficha.
- **SSRF:** el filtro de URLs públicas se aplica también a la investigación manual (mejora de seguridad compatible).
- **Panel solo para administración** (también la lectura), porque enseña costes y lanza gasto.
- **Prioridad 6** para las investigaciones del lote: las que pide una persona desde la ficha van antes.

## Qué verificar manualmente
- Clientes con `?q=café` (y `?q=cafe`): filtra al entrar; escribir cambia la dirección sin recargar; abrir una ficha y
  volver atrás conserva la búsqueda; `?nuevo=1&q=x` conserva los dos; limpiar con la X y con Escape; sin resultados por
  filtro de estado ofrece «Ver en todos los estados y niveles».
- Como administrador: «Preparar lote» lista candidatas con «Contratado con la agencia» y lo que falta; lanzar 1-2 fichas
  de la cuenta de pruebas con tope de 1 $ (gasta IA real: solo con autorización); seguimiento, procedencia y dudas;
  cancelar y reintentar. Como editor: el panel no aparece y las acciones se deniegan.
- Que abrir Clientes no crea trabajos (`jobs` sin filas nuevas de `ops.fichas_lote` ni `agt.ficha_investigar`).

## Pendientes detectados
- **FICHAS-A, intento 1.** Base `03bab4b9`. Criterios: los dos apartados del encargo. Estado: implementado, **sin
  ejecutar** pruebas (`pnpm test` en Docker), `node scripts/check-architecture-map.js`, compilación de tipos, revisión
  visual, revisor de código ni auditoría independiente con otro modelo (este encargo prohíbe shell, Git y subagentes).
  Próxima acción: Codex valida, revisa y publica; riesgo alto → autorización expresa de Enric antes de `main`.
- Sin verificar: coste real por ficha (estimado 0,20-0,60 $; el lote cuenta 0,60 $ prudentes) y que la IA entregue
  `identidad`/`procedencia` en la práctica (si no, todo va a «Revisar en la ficha», que es el lado seguro).
- Ventana mínima entre releer la ficha y guardarla en la que una persona podría escribir el mismo campo (el núcleo no
  tiene escritura condicional; no se ha tocado).
- `docs/SEGUIMIENTO.md` no tiene fila para FICHAS-A: la añade Codex con el SHA final.
