# Arreglos de la revisión global de la noche (11 dic)
**Fecha:** 2026-12-11  
**Rama:** fix/revision-global-noche (desde feature/agencia-autonoma)  
**Commit:** d29c96c

Arregla los seis hallazgos de la revisión global (Sonnet) de la rama de la noche. Cada arreglo lleva una prueba que
falla con el código anterior (comprobado volviendo a poner los archivos de `feature/agencia-autonoma`).

## Qué se construyó
- `lib/operaciones/kb-videos.ts`: el tope duro de gasto de IA se comprueba antes de reclamar el trabajo y de descargar
  el vídeo. Si salta a mitad (al transcribir u ordenar), el trabajo vuelve a «pendiente» sin gastar el intento,
  devuelve `sin_presupuesto` con `hardCap` y la tanda se para en el primero. Antes, a las 3 tandas todos los vídeos
  quedaban «agotados» sin ningún fallo real.
- `lib/web/register.ts`: `web_wp_esquema`, `web_wp_proponer_parche`, `web_wp_copias` y `web_wp_restaurar` pasan a
  `external: true` (M7). Tras usarlas, una herramienta «interno» en autónomo se propone en el mismo turno.
- `lib/agentes/engine.ts`: `assertBudget` al inicio de cada vuelta del bucle (desde la segunda; la primera ya se
  comprobaba). Si salta, mismo texto de siempre y sale del bucle para anotar en `ai_jobs` lo ya gastado.
- `lib/operaciones/approvals.ts` y `lib/operaciones/agent-capabilities.ts`: si no se puede avisar al delegado,
  `assignItem` escala (el escalado ya avisa al dueño) y devuelve «ya enrutado» (`escalated`); `proposeOrRun` ya no
  manda un segundo aviso. Tipo nuevo `RoutedItem`.
- `lib/web/actions.ts`: crear, registrar, aplicar, restaurar y la clave del conector se niegan con un mensaje claro si
  el módulo Web está apagado (después del guard de permiso). Ajustes y tokens siguen funcionando.
- `lib/web/register.ts`, `lib/web/rules.ts`, `lib/web/process-map.ts` y `docs/ESTADO.md`: ya no dicen que en webs
  propias manda el ajuste de autonomía. Las herramientas de cambio son de clase «enviar» y `clampAutonomy` las deja
  siempre en aprobación.
- Pruebas: `tests/kb-videos.test.ts` (2 nuevas), `tests/revision-global-noche.test.ts` (nuevo, hallazgos 2, 3 y 4),
  `tests/seguridad.test.ts` (módulo Web apagado) y `tests/agencia-fase1.test.ts` (se ajusta lo que devuelve
  `routeNewItem` al escalar).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Vídeos: el tope se comprueba también antes de `claimJob` (no solo antes de descargar): así, con el tope ya alcanzado,
  ni se toca la fila. Se añade `hardCap` a `ConvertOutcome` para distinguir el tope duro (la tanda se para) del tope de
  la tanda (se prueba el siguiente, más barato).
- Motor: se sale con `break` y no con `return` para que `logRun` anote el coste de las vueltas ya hechas.
- Aprobaciones: la sincronización cuenta como «creada» una asignación que se escala al crearla (la fila existe).
- Web apagada: se bloquean solo las cinco acciones que pedía la revisión. Leer, simular y probar el conector siguen
  funcionando con el módulo apagado.

## Qué verificar manualmente
- Con «Agencia: presupuesto» encendido y el tope alcanzado, la tanda de vídeos deja los vídeos en «pendiente» con los
  mismos intentos.
- Con el módulo Web apagado, los botones de crear, aplicar, restaurar y generar clave muestran «El módulo Web está
  apagado…».

## Revisor de código (Sonnet)
Veredicto: aprobar con cambios, sin hallazgos graves. Arreglado el medio: si el escalado acaba en el dueño y no hay
dueño con Telegram, `assignItem` vuelve a devolver null y el agente dice «No hay dueño con Telegram vinculado» en vez
de dar la propuesta por enviada (prueba nueva). Bajos: comentario de `web_wp_restaurar` corregido; los otros dos
quedan como pendientes.

## Pendientes detectados
- Vídeos: una conversión a mano cortada por el tope duro termina sin mensaje visible para quien pulsó (el motivo solo
  queda en el resultado del trabajo); y con el tope activo, un vídeo ya convertido dice «sin presupuesto» en vez de «Ya
  se convirtió» (cosmético).
- `tests/agentes.test.ts` › «fichas de cliente…» falla también en `feature/agencia-autonoma` sin estos cambios
  (objetivo «30 leads al mes.»): fallo previo, no de esta rama.
