# Dos encargos Claude en paralelo

Objetivo CLAUDE-PARALELO. Base d58f174d67dce06e45204c02031775e39a3a38d4, rama codex/ads-v2. Enric autoriza adaptar el coordinador para otro agente Claude Opus 5.6 simultáneo y continuar Ads v2 con archivos disjuntos. Riesgo alto por coordinación y límites; desarrollo local autorizado, sin publicación ni ampliación de permisos de herramientas.

## Decisión y alternativas

Desde arquitectura: reservar antes de lanzar, separar sesiones por repositorio, objetivo y subtarea y comprobar solapamientos por rutas. Desde coordinación: máximo dos encargos y aplicación secuencial por Codex, conservando el contrato de entrega del objetivo. Desde seguridad y coste: mantener proxy, herramientas vacías, restricciones MCP, cuota y límite de dos; sin acceso nuevo a datos ni cambios en campañas.

Se compararon mantener una instancia (no cumple la aceleración solicitada), subir a dos sin reservas (no evita colisiones ni reutilización de sesión) y reservas globales con ámbitos explícitos (elegida). Worktrees independientes sin árbitro tampoco controlan sesiones ni cuota global. Hipótesis: las reservas permiten solapar razonamiento sin conflictos. Se cuestiona comprobando carreras reales entre procesos, alias de rutas y fallos intermedios. El transporte ya existente se conserva; no se crea un servicio residente.

Revisión independiente de diseño: recomienda máximo dos, identidad de repositorio común entre worktrees, exclusión para llamadas sin ámbito y compatibilidad conservadora con el candado antiguo. Señala que el taller tiene 360 segundos de límite, frente a los 100 del canal: se conservan ambos. Un proceso ya enviado puede terminar después de que otra llamada active el relevo por cuota; el cambio impide nuevos envíos, no cancela retrospectivamente el anterior.

La reserva coordina propuestas de texto, no convierte a Claude en editor: Codex comprueba que cada parche esté dentro de sus archivos asignados antes de aplicarlo. Un cierre anómalo queda bloqueado para inspección, sin borrado automático de candados por PID.

## Reparto previsto de Ads

- Agente A: `lib/ads/perf-views.ts`, página de Rendimiento y prueba nueva `ads-v2-perf-period.test.ts`.
- Agente B: selector `period-picker.tsx`, nuevo helper `period-labels.ts` y pruebas nuevas del selector y etiquetas.
- Contrato compartido ya validado e inmutable: `maturePeriod` en `periodo.ts`. Interfaz acordada: prop opcional `maturity` del selector.
- Codex aplica, integra, valida y revisa. Estos encargos migran fechas; no dan por terminado el rediseño completo de Campañas ni D2.

## Implementación validada

Opus 5.6 implementó `brain_reservas.py`, integración del canal y CLI, y las pruebas. SQLite serializa reserva, comprobación de conflictos y registro; `activo` protege frente a versiones antiguas durante toda la ocupación. El modelo se selecciona explícitamente y el registro conserva el modelo informado por el cliente. La sesión se distingue por repositorio, objetivo y subtarea. No cambian herramientas, proxy ni los límites temporales.

Uso desde la raíz de la copia: `python -I -B -X utf8 scripts/brain_apoyo.py ID --subtarea NOMBRE --archivo ruta/uno --archivo ruta/dos`, con el encargo por entrada estándar. Reutilizar ID y subtarea al corregir. Los corchetes de rutas Next.js son literales. No se admiten rutas que salgan del repositorio ni aliases por enlaces. Sin subtarea y archivos se mantiene exclusión global.

Codex verificó 120 pruebas administrativas, todas aprobadas sin omisiones, incluidos dos procesos reales, carrera por un mismo archivo, tercer rechazo, worktrees, aliases Windows, cierre anómalo, sesiones, cuota y modo. El ensayo usa repositorios temporales y transporte simulado, sin proveedores. Se corrigieron el ensayo de caída (debía retener el contexto hasta terminar el proceso) y la dependencia del módulo nuevo en el paquete aislado del taller. Las pruebas no ampliaron ni relajaron sus barreras.

Revisor independiente: aprobado producto, integración y pruebas. Mapa de la aplicación aprobado (136 pasos, sin procesos de producto nuevos); índice 106 referencias y diff sin errores de formato. Los 17 ensayos del registro de objetivos también pasaron, incluidos en la batería administrativa. No se acredita la terminación de descendientes de una CLI real ante timeout; el canal mantiene su ejecución síncrona y el comportamiento anterior de cancelación.

## Ensayo real y reparto comprobados

Coordinador implementado en c293212d6b2ff3659ea6d1e105508ed97739522b. Se ejecutaron las subtareas `perf` y `picker` del objetivo ADS-V2-D2-FECHAS con reservas disjuntas, sesiones independientes y aplicación secuencial de los parches por Codex. Ambas devolvieron `modelUsage: claude-opus-5-6`.

El registro local acredita un par de entregas reales concurrentes: `perf` desde 23:12:41.685927 hasta 23:12:46.777096 UTC; `picker` desde 23:12:41.692230 hasta 23:12:46.777132 UTC del 21 de diciembre. El intervalo común supera cinco segundos. No se afirma una mejora porcentual del tiempo total a partir de esta muestra. Un encargo más grande del selector agotó el límite de 100 segundos; se dividió en entregas pequeñas, manteniendo el límite y la misma subtarea.

Resultado útil: consultas maduras en Rendimiento, conservación del periodo solicitado, estado pendiente sin cifras inventadas y selector con rótulos maduros/provisionales. Los parches se revisaron contra su ámbito antes de aplicarlos. Las dos entregas suman 168 pruebas aprobadas (153 de fechas, selector y regresiones; 15 contra la base aislada), TypeScript y mapa aprobados. Ocho archivos de producto/pruebas/mapa coinciden por SHA-256 entre el repositorio y Docker. Revisor independiente aprueba la integración técnica.

También pasaron 89 pruebas de seguridad y permisos de escritura en Docker. Total de esta integración: 257 pruebas de producto, además de las 120 administrativas del coordinador; no equivale a una suite global de Brain.

Se cierra el objetivo de coordinación: dos agentes efectivos, máximo dos, sin archivos compartidos. Esto NO cierra D2 ni la fase 1 del rediseño. La revisión visual de Ads está pendiente: el único navegador conectado rechazó `file://` de la fixture local por política de URL. No se intentó eludir el bloqueo con otro navegador o transporte. El HTML estático de las pruebas no acredita interacción ni apariencia real; las comprobaciones visuales quedan abiertas.
