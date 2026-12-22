# Protocolo de revisión: un solo reparto y un despliegue que lo exige
**Fecha:** 2026-12-22  
**Rama:** fix/protocolo-revision (desde `main` af9886ae)  
**Commit:** 1a9666c6

**ID:** PROTOCOLO-REVISION. Riesgo alto (instrucciones de autoridad y `scripts/deploy.sh`): publicar exige la autorización de Enric.

## Qué pidió Enric
Construye siempre Opus 5.6; el código lo revisa Sonnet 5.6; Fable 5.2 se queda donde estaba. Las reglas, en un solo sitio y sin
que se puedan saltar. `auditor-ux` en cualquier cambio de diseño de cualquier área, y que active la skill `/design`.

## Qué se construyó
- `CLAUDE.md`: tabla «Quién construye y quién revisa», único sitio del reparto, y lo que lo hace cumplir.
- `scripts/brain.py`: el control que ya usaba `deploy.sh` pide `validado` (`revisor-codigo`) y, si cambia interfaz, el evento
  nuevo `auditado-ux` (`auditor-ux`). Exige `--veredicto`, rechaza BLOQUEAR y anota el modelo del agente en ese commit.
- `scripts/deploy.sh`: prueba el control antes de fiarse de él.
- `scripts/test_brain.py`: siete pruebas nuevas. `tests/protocolo-revision.test.ts`: la tabla y los agentes coinciden.
- `.claude/agents/revisor-codigo.md`: Sonnet 5.6 fijado, rango exacto y ningún visto bueno a un diff vacío.
- `.claude/agents/auditor-ux.md`, `.claude/skills/auditoria-ux`, `.claude/skills/contenido-interfaz`: valen para toda la plataforma.
- `.claude/rules/interfaz.md`: recuerda la auditoría al tocar cualquier pantalla.
- `AGENTS.md`, `docs/DIRECCION.md`, `docs/DESPLIEGUE.md`, `docs/SEGUIMIENTO.md`, `docs/ESTADO.md`: Codex deja de ser el validador.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
**Puntos de vista:** arquitectura (una sola puerta, sin registros paralelos), seguridad (qué demuestra de verdad el registro) y
uso diario (que revisar no obligue a repetir todo tras cada fusión).

**Alternativas:** A, solo instrucciones: es lo que ya fallaba. B, marcas nuevas en la carpeta personal: duplica el registro
existente. **C, ampliar `brain.py`: elegida.** D, un hook que bloquee `git merge`: frágil, y `settings.json` solo lo cambia Enric.

**Auditoría (Fable 5.2): vale con cambios.** Aplicado: rango exacto y diff vacío sin veredicto; modelo leído del agente y no
tecleado; filas antiguas legibles pero sin valor de aceptación; interfaz también en `.ts` de navegación, etiquetas y glosarios; la
revisión se conserva tras fusionar solo si el producto es idéntico; auditoría válida fuera de Ads.
No aplicado: un recibo escrito por un hook (toca `settings.json`) y fijar la versión de Fable (Enric pidió dejarlo como está).

**Revisión de código (Sonnet 5.6), primera vuelta sobre c6d44438: BLOQUEAR.** El patrón por nombre dejaba fuera pestañas y
títulos de `lib/` (`lib/ads/vistas.ts`, `lib/operaciones/automations.ts`). Los tres medios, arreglados: los cambios menores de Ads también se auditan,
`auditor-ux` recibe el diff en un archivo y `corregir` vale con y sin migración. 

**Segunda vuelta sobre 2b2cc5a2: BLOQUEAR.** Seguir las importaciones dejaba fuera los índices de varias líneas y los textos que
pasan por otro módulo. Se abandona adivinar: todo `lib/` cuenta como interfaz salvo `lib/db/`, y `app/` salvo `app/api/`. Coste
aceptado: una tanda sin cambios visibles también pasa por `auditor-ux`, que lo dice y aprueba.

**Tercera vuelta sobre 1a9666c6: APROBAR, sin hallazgos** (Sonnet 5.6). Construyó Opus 5.6. Batería completa y Mapa Visual
correctos sobre ese mismo commit.

**`/design`:** existe, dibuja maquetas y Claude Code impide que la active un modelo. El auditor propone la línea lista para pegar
y Enric la lanza.

**Límite conocido:** el registro es una declaración local. Evita olvidos, no demuestra que el agente se ejecutó.

## Qué verificar manualmente
- Antes de publicar, `python -I -X utf8 scripts/brain.py control <producción> <main>` debe decir PENDIENTE sin las revisiones.
- En la siguiente rama que toque una pantalla fuera de Ads, que se lance `auditor-ux`.

## Pendientes detectados
- Opcional, de Enric: que `settings.json` pregunte siempre ante `brain.py registrar … autorizado`.
- Las ramas antiguas llevan un `brain.py` que no conoce `auditado-ux`: hay que ponerlas al día con `main` antes de usar el control.
- `arquitecto-producto` sigue siendo solo de Google Ads.
- Mapa Visual: sin cambios, porque no cambia ningún proceso, tabla, tarea ni prompt de la aplicación.
