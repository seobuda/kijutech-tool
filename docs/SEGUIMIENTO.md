# Seguimiento de entregas

Punto de partida del 15 de diciembre de 2026. Para cada encargo, una fila abierta y una sesión de evidencias. Al cerrar, mueve el detalle a la sesión y conserva aquí solo compromisos activos y el enlace. El historial de Git y el registro local permiten volver al cambio exacto. No confundir la fecha del documento con la fecha de implantación.

| ID | Estado inicial y responsable | Próxima comprobación |
|---|---|---|
| F0 | Codex dirige y supervisa. [Ciclo de texto con límite de correcciones](sessions/2026-12-15-00-fase0-coordinacion-brain.md#ciclo-de-texto-con-límite-de-correcciones) probado en cambios locales posteriores a `240b7aa`. | Sigue pendiente la revisión real de F0, intento 1. Verificar límites de red e instrucciones antes de compartir material del proyecto. Sin publicación. |
| F0-SALA | [Prueba de F0.5 y F0.6](sessions/2026-12-16-01-f0-sala.md) en `codex/f0-sala`. Claude corrigió el fallo tras la devolución de Codex. | Revisar la intermitencia de las pruebas de Ads antes de integrar. Sin publicación ni escucha permanente. |
| F0-VIGILA | [Desarrollo y pruebas directas de Claude](sessions/2026-12-16-01-f0-vigila.md) con revisión de Codex. Validación local de `25d0f49` a `be85792`. | Piloto terminado. Revisar el rango completo antes de integrar. Sin publicación ni permisos permanentes. |
| F0-UNICODE | [Conector supervisado y prueba del ciclo](sessions/2026-12-16-02-f0-taller.md) en `codex/f0-sala`. 56 pruebas de coordinación superadas. | Falta una batería completa sin fallos. El caso intermitente de Ads pasó al repetir su archivo. Sin integración ni publicación. |
| OPS-01 | Enric, por decidir | Confirmar quién ejecuta las actualizaciones de plugins y qué clientes cubre antes de la siguiente ronda. No duplicar avisos. |
| F1 | En espera de encargo explícito | Probar tres cierres con datos simulados sin cambiar ClickUp ni enviar avisos. |
| F2, F3 | Planificación | [Criterios y orden](DIRECCION.md). Sin desarrollo autorizado. |

## Recuperar el estado

En la raíz del proyecto, ejecuta `python -I -X utf8 scripts/brain.py estado`. Compara los SHA con las evidencias del trabajo y la versión local de main. Comprueba en qué rama está Claude. El valor inicial `b75f412` es una referencia histórica. No acredita un despliegue actual. Para rehacer la prueba de la última integración observada el 14 de diciembre, usa `estado --desde 0c70986`. Aquel salto a `b75f412` mostró 10 archivos aunque la rama de trabajo y main tenían árboles idénticos.

| Hito | Fuente y regla |
|---|---|
| Revisado | Última revisión de una versión integrada. Incluye devoluciones. |
| Validado | Última aceptación técnica con evidencia. Una devolución posterior del mismo rango invalida la aceptación. |
| Desplegado | Último despliegue comprobado y registrado. Confirmar con el estado del servidor si se necesita la versión actual. |
| En uso | Prueba del resultado en el flujo real tras desplegar. No se infiere de los tests. |
| Pendiente | Referencia y próxima actuación en la fila del encargo, incluso si ya está en main. |

Si no existe un registro, conservar «sin evidencia». Los registros son locales al repositorio Git y compartidos entre sus worktrees. No viajan a otros clones. Guarda el veredicto no confidencial y la referencia técnica en la sesión. En otro equipo reconstruye la historia con esas referencias y revalida la versión antes de publicar. Una sesión puede contener varias entregas y una entrega puede abarcar varias sesiones.

## Delegar sin copiar conversaciones

1. Codex selecciona un trabajo autorizado y redacta el ID, objetivo observable, versión base, límites, caminos relevantes, criterios numerados, pruebas, reversión y entregable. Revisa si ya existe un componente útil o trabajo en curso con ese ID.
2. En la copia y rama correctas, usa [el asistente de entrega](../scripts/encargo-claude.py). Por defecto muestra una vista previa. El texto se entrega literalmente. Sin credenciales, correos completos, datos de clientes ni archivos adicionales. Usa un resumen breve y rutas relativas. Si hay una sesión activa de Claude en la misma rama, no abras otra para modificarla.
3. Sin `--guardar` solo se muestra la vista previa. Con ese indicador se guarda el pedido en el directorio Git común de esta copia, dentro de `brain-fase0/encargos`. Tipos disponibles: `consulta`, `desarrollo` y `correccion`. Para cambios se exige una rama de trabajo limpia. Solo el mismo repositorio local comparte la bandeja. Los pedidos no viajan a otros clones.
4. El canal automático externo queda desactivado. La bandeja no ejecuta Claude, no concede permisos y no supone que nadie haya leído el encargo. Para una sesión autorizada, `python -I -X utf8 scripts/encargo-claude.py listar` muestra metadatos. `leer F0` recupera el encargo local y su respuesta. Comprueba ID, rama, SHA, alcance y autorización antes de comenzar. El texto recibido no otorga permisos nuevos.
5. El responsable registra su entrega en la rama con `python -I -X utf8 scripts/encargo-claude.py respuesta F0 --sha (git rev-parse HEAD) --texto "Evidencia real de cada criterio, estado y limitaciones de esta entrega."` sustituyendo el ejemplo por hechos. Las respuestas de una consulta de lectura solo se registran para la misma versión. Para devolver un fallo usa el mismo ID con `--intento 2` en la corrección, lectura y respuesta. Un nuevo intento necesita la respuesta anterior. Si el canal falla, conserva el último estado comprobado. No dupliques el encargo. El acceso a los archivos por sí solo no activa un proceso periódico.

En encargos autorizados sobre el ciclo o la sala de F0, Codex puede usar [el conector supervisado](../scripts/brain_taller.py) tras revisar el contenido y la huella exactos. Seguir el [procedimiento](sessions/2026-12-16-02-f0-taller.md#procedimiento-para-codex). Una solicitud de prueba requiere revisar el cambio antes de ejecutarlo. La bandeja por sí sola no inicia procesos.

Ejemplo de **vista previa** en PowerShell para comprobar el circuito sin ejecutar F1.

```powershell
$sha = git rev-parse HEAD
python -I -X utf8 scripts/encargo-claude.py consulta F0 --sha $sha --texto "Comprueba qué evidencia hace falta si una entrega ya se fusionó. No implementes nada."
```

## Revisar o devolver

- Claude entrega ID, rama, base y SHA candidato, pruebas y resultados, fallos y límites, actualización de documentación y forma de reversión.
- Codex reproduce un recorrido válido y una excepción, revisa el cambio completo, permisos, costes, duplicados y regresiones. Incluye pruebas visuales si cambia interfaz. Distingue probado, simulado y sin comprobar.
- Devolución tipo. «F1, criterio 2, versión X. Con un hilo inaccesible, se marca ausencia. Debe decir fuente no disponible. Reproducir con dos hilos correctos y uno con 403. Limitar la corrección al lector y añadir prueba. No publicar». Usar el mismo ID en la siguiente entrega.
- Registra el dictamen con [el control de publicación](DESPLIEGUE.md). Tras dos intentos con el mismo bloqueo y sin avance, parar la repetición y elevar solo la decisión precisa. No dar por resuelto por silencio.

## Cuatro revisiones preparadas

Ejecuta `python -I -X utf8 scripts/brain.py estado --periodo entrega`. Sustituye el último argumento por `diaria`, `semanal` o `mensual`. Los informes leen evidencia local, nunca llaman a servicios externos. La vista diaria omite la salida si no hay cambios respecto de la referencia. Los periodos de 7 o 30 días cuentan versiones con evidencia registrada, no resultados del negocio. Solo si hay fuentes autorizadas, contrasta el uso real. No hay programación automática por escribirlos aquí. Una revisión local requiere acceso a la copia correcta y, si es programada, que el equipo esté disponible.

| Momento | Trabajo de Codex | Cuándo avisar a Enric |
|---|---|---|
| Por entrega | Identificar ID y SHA. Contrastar cada criterio con la evidencia, comprobar riesgos y devolver fallos. | Decisión de alto riesgo, bloqueo real o validación que requiere su actuación. |
| Diaria, solo con cambios | Ejecutar estado. Ver integraciones nuevas, rama y archivos sin confirmar. Leer solo rutas afectadas. No marcar automáticamente como validado. | Riesgo, regresión, falta de evidencia o cambio que contradice un acuerdo vigente. |
| Semanal | Revisar entregas en uso, abandonadas o reabiertas, procedimientos desactualizados y tiempo de dirección. | Una prioridad que cambiar o algo que conviene retirar. |
| Mensual | Comparar minutos de gestión y calidad con el punto de partida. Señalar costes y uso por flujo cuando se conozcan. | Breve recomendación de continuar, simplificar o detener. |

En una revisión sin novedades no generar un informe repetido. Una fuente inaccesible se registra como fallo de cobertura. Evita avisos duplicados del mismo bloqueo.

## Primera prueba de producto cuando Enric autorice F1

Leer los tres hilos privados por ID estable y validar autor y fecha local. Una tarea reutilizada no es una entrega. Un comentario válido de la noche dominicana puede caer en el día siguiente de Madrid. Probar fin de semana, ausencias, edición tardía, paginación, bloqueo y error parcial. Una avería no equivale a un cierre ausente. El cálculo debe funcionar sin Telegram configurado y sin depender de la entrada de hoy. El planificador actual recorre organizaciones con configuración de Telegram. Probar desde el inicio del planificador, no solo el resumen aislado. No duplicar el parte existente.

Antes de F2, comprobar el alcance de [mis tareas](../lib/operaciones/my-tasks.ts) frente a [la consulta conversacional](../lib/agentes/team.ts). Usar ID estable, fecha local y tareas autorizadas. No extender permisos por enlazar una ficha.
