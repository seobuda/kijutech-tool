# F0 · Revisión y cierre del piloto local

**Fecha** 2026-12-16

**Rama** `codex/f0-sala`

**Base de la sesión** `269ff6adb06de50929f6c8fba5424112a43f51e8`

**Pruebas de Ads** `7babd134a8967df3d4f113ab286d4b75013a41d7`

**Commit técnico final** `296958bd208b899d64e52534cde08693c32960e7`

## Qué se construyó

- [Compatibilidad de Ads](../../tests/ads-compat.test.ts). La suite prepara una cuenta simulada de nombre único dentro de una transacción de PostgreSQL. Las operaciones de Drizzle de ese archivo comparten la transacción. Otra conexión comprueba que la cola de la cuenta es invisible desde fuera, mientras dentro sigue habiendo una sonda pendiente. Al terminar se revierte la transacción. Se propagan los errores distintos de la señal de reversión propia.
- [Ayudante de Ads](../../tests/mocks/ads-quiet.ts). Se retiró el aplazamiento posterior al encolado, que ya no tenía consumidores. Se mantiene la pausa de programaciones usada por otras pruebas. Sin cambios en la aplicación, la lógica de cupos, la cola real ni la configuración de los trabajadores.
- [Control previo](../../scripts/deploy.sh) y [contrato](../../scripts/test_brain.py). La comprobación de la base y del dictamen se repite al terminar la copia cuando hay migración. No se ejecutó el despliegue.

## Migraciones aplicadas

Ninguna. La transacción solo se usa en las pruebas de desarrollo.

## Decisiones técnicas tomadas en auto mode

Codex dirigió la revisión y realizó los cambios locales. El conector de desarrollo de Claude permanece limitado a ciclo y sala. Claude Code revisó un escenario sintético de los controles, sin archivos, nombres, clientes, credenciales ni herramientas. Sus observaciones orientaron la simulación del intervalo entre revisión y subida. No se le atribuye la inspección de la implementación.

### Intermitencia de Ads

La medida del 14 de diciembre aplazaba los trabajos después de crearlos. Seguían existiendo ventanas de ejecución, incluidas las programaciones que se crean al descubrir cuentas. En la base de esta sesión una lectura externa vio 11 trabajos. En tres de cuatro pasadas instrumentadas se observaron trabajos de la cuenta ya ejecutados por otro proceso. En una de ellas fallaron redescubrimiento y aislamiento. La sonda puede retomar resultados parciales, por lo que la prueba de cupo tampoco podía dar por hecho que empezaba desde cero. No se ha atribuido cada fallo histórico a un trabajo individual.

Con la corrección pasaron las 13 pruebas de la suite y después otras diez ejecuciones agrupadas en cinco parejas simultáneas. En todas, la comprobación externa vio cero trabajos de la cuenta. La consulta de residuos del prefijo de pruebas dio cero. La prueba conservó las aserciones de cupo, cola y variantes de respaldo.

### Revisión de F0

Se contrastó la referencia histórica `b75f412f2a4a90a1991abfee82a93669900076fa` con `240b7aa4658ef70679f2be4a221b99a828267a2c`. Se revisaron las reglas de autoridad, los cambios de documentación operativa y el control local de entregas. En una carpeta temporal con los archivos exactos de `240b7aa` volvieron a pasar sus 20 pruebas administrativas. El rango hasta el commit técnico de esta ficha abarca 31 archivos respecto a main local.

| Criterio | Resultado observado |
|---|---|
| F0.1 · Contexto | [AGENTS.md](../../AGENTS.md) y [CLAUDE.md](../../CLAUDE.md) remiten a [Dirección](../DIRECCION.md) y [Seguimiento](../SEGUIMIENTO.md). El índice verifica rutas e importación declarada. Comprobar la carga en sesiones nuevas tras integrar. |
| F0.2 · Historial | El informe desde `0c70986` recuperó diez archivos integrados en main. La prueba cubre la diferencia vacía tras una fusión. |
| F0.3 · Control | Las devoluciones invalidan la aceptación del mismo rango. Otra base, otro destino o cambiar el modo de migración exige evidencia propia. El registro de uso requiere el despliegue correspondiente. La autorización de alto riesgo sigue separada. |
| F0.4 · Comunicación | [F0-SALA](2026-12-16-01-f0-sala.md) y [F0-VIGILA](2026-12-16-01-f0-vigila.md) documentan la entrega, la devolución y la recuperación de avisos. Una consulta no puede contestarse sobre otra versión. |
| F0.5 y F0.6 · Continuidad y desarrollo | [F0-UNICODE](2026-12-16-02-f0-taller.md) conserva el procedimiento, los intentos y los límites. El conector requiere un supervisor activo. No hay escucha permanente ni ejecución general de tareas de producto. |

**Hallazgo en el control previo.** En el tramo de Bash aislado, el marcador podía cambiar durante la copia previa a una migración sin que se detectara antes de subir. Se reprodujo el paso con la versión anterior hasta el final simulado. Tras el cambio, se verificaron ocho escenarios sin SSH real, envío de archivos ni base remota. Solo continuaron el caso estable con migración y el estable sin migración. Pararon cambio previo de origen, revisión desfavorable, error de copia, cambio durante la copia, retirada de la aprobación durante la copia y error al leer el marcador. La sintaxis de Bash y el contrato estático pasaron.

El control sigue siendo local. No autentica al firmante ni establece un bloqueo de despliegues concurrentes en el servidor. No lanzar dos publicaciones en paralelo. Las comprobaciones reducen la ventana entre revisión y envío, sin garantizar atomicidad en el remoto.

### Comprobaciones finales

- Python local con `-I -B -X utf8`. Pasaron las 56 pruebas de coordinación, repartidas en 20 de control, 13 de ciclo, 15 de terminales y 8 del conector.
- Docker local. TypeScript pasó para los dos archivos de pruebas afectados y para el proyecto completo en `296958b`. La primera ejecución global agotó la memoria predeterminada. Se repitió con 2688 MB de límite de V8 exclusivamente en ese proceso. No se modificó la configuración.
- En `7babd13` pasaron el mapa y los 179 archivos de Vitest. Hubo 2517 pruebas superadas, una omitida y 13 pendientes de implementar. Se repitió la batería completa y el mapa sobre `296958b`, con idéntico resultado. Las dos ejecuciones duraron 355,78 y 321,56 segundos respectivamente.
- Las pruebas HTTP consultaron la aplicación de desarrollo local. No se generó marca de despliegue, ni se consultó producción. No se presupone que el remoto esté actualizado.

## Qué verificar manualmente

Sin acciones de Enric para el piloto. La revisión local de Codex y la comprobación de la política con Claude quedan aquí vinculadas a sus versiones. La consulta histórica F0-001 sigue figurando como pendiente en la bandeja. La rama original avanzó a `726dab7` y la consulta exige responder sobre `240b7aa`. Se conservó su registro sin simular una respuesta de Claude a ese commit ni modificar la rama original.

## Pendientes detectados

El cierre se limita al piloto local descrito en Dirección. Antes de integrar queda la revisión de código sobre el rango final, incluida la comprobación de las instrucciones en una sesión nueva. Si cambia la versión se deben repetir los controles afectados. No hay aprobación de publicación, fusión ni inicio de F1. La reversión previa a integración consiste en conservar la rama de origen. Las entregas del piloto y el arreglo del control se mantienen separados en Git.
