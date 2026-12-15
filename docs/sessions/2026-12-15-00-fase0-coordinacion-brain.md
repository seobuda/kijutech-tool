# F0 · Coordinación de entregas y contexto entre sesiones

**Fecha** 15 de diciembre de 2026, Europe/Madrid

**Rama** ops/fase0-coordinacion-brain

**Primer commit técnico** 5866990c5ad16ca06faa9748c41a61d71c9fd959

**Base** b75f412f2a4a90a1991abfee82a93669900076fa

**Estado** Candidato de riesgo alto. Falta revisión independiente del control de publicación en el proyecto principal. No publicado.

## Qué se construyó

- Entrada en [AGENTS.md](../../AGENTS.md) e importación explícita desde [CLAUDE.md](../../CLAUDE.md). El índice dirige a documentación y código sin duplicar todo el historial.
- [Dirección](../DIRECCION.md) para criterios y responsabilidades y [Seguimiento](../SEGUIMIENTO.md) para encargos, revisión y pruebas. Se corrigieron referencias operativas contradictorias. El reparto de plugins sigue abierto.
- Herramientas locales de Python sin dependencias externas. El estado separa versión integrada, rama y cambios locales. La bandeja guarda encargos y respuestas con ID e intento entre worktrees de un mismo repositorio. No hay envío automático.
- El control de publicación se ejecuta en el script local, antes de las pruebas y antes de subir. Comprueba el rango desde el marcador de versión del servidor, el SHA final y si se solicita migración. No sustituye a la protección de ramas ni autentica a personas.

## Migraciones aplicadas

Ninguna. No hay cambios en las tablas, rutas, pantallas, agentes de Brain, cuentas de clientes ni configuración de producción. El mapa de producto no tiene elementos funcionales nuevos.

## Decisiones técnicas y comprobaciones

| Criterio | Evidencia y límite |
|---|---|
| F0.1 · Recuperar contexto | Validación de enlaces locales y directiva de importación con `python -I -X utf8 scripts/brain.py indice`. Comprobar la carga real en una sesión nueva tras la integración. |
| F0.2 · Cambios fusionados | La comparación desde 0c70986 hasta b75f412 recuperó diez archivos. La comparación de la rama incorporada con main estaba vacía. |
| F0.3 · Control de publicación | Casos aislados de riesgo, migración, aprobación incompleta, cambio de versión, devolución, nueva base y registro ilegible. Comprobación estática del contrato del script. |
| F0.4 · Intercambio | Ensayo local con repositorios sintéticos. Encargo, entrega y devolución con el mismo ID. Un mensaje no valida una entrega. |
| F0.5 · Continuidad | Informes por entrega, diario, semanal y mensual disponibles bajo demanda. Sin calendario activo. |

En la revisión de la rama se reprodujeron tres fallos y se añadieron pruebas de regresión. Una observación de publicación no levanta una devolución. La evidencia de uso exige el mismo rango y modo de migración. Una respuesta de solo lectura solo se admite para el commit consultado. El identificador de la entrega completa se comprueba con Git en la rama candidata.

Pruebas reproducibles con `python -I -B -X utf8 scripts/test_brain.py`. Se usaron repositorios temporales, sin abrir conexiones a producción ni enviar mensajes del equipo. No se firmó ninguna aprobación de la versión candidata.

Una consulta mínima de terminal recibió respuesta de Claude. El intento posterior de revisión por el canal externo quedó bloqueado por la revisión automática debido a una conexión de telemetría no autorizada. Se retiró el envío de la herramienta de entrega. No volver a intentarlo sin aclarar el destino y el permiso. Ninguna conclusión equivale a una revisión de Claude del cambio completo.

## Qué verificar en el entorno de integración

- Revisar la diferencia completa entre la base y el candidato, verificar la rama activa y repetir las pruebas administrativas. El registro compartido de esta copia es local y no se distribuye con el código.
- Antes de publicar, probar la sintaxis de Bash y el script con un entorno simulado sin credenciales ni servidores reales. El entorno de esta sesión no permitió iniciar Git Bash ni acceder a Docker. Quedan pendientes el mapa y la batería del producto en contenedor. No lanzar el despliegue como prueba.
- Verificar la política del repositorio y las aprobaciones para la versión final. Confirmar la carga del índice con una sesión limpia de cada herramienta autorizada. Comprobar por separado si la conexión de Claude se puede utilizar sin transmitir datos a destinos no autorizados.
- Reversión antes de integrar. Conservar main intacta y dejar sin fusionar la rama. Si ya se integró, revertir los cambios mediante una entrega revisada, sin borrar evidencia. La recuperación de producción existente sigue disponible.

## Consolas de consulta

El 15 de diciembre Enric autorizó conectar las dos terminales. Cambios locales sobre 240b7aa. Abrir [Brain-F0.cmd](../../Brain-F0.cmd) una sola vez en Windows. Requiere Python, Claude Code y Codex con sesión iniciada. Son consolas propias que invocan los clientes por turno en directorios temporales. No se conectan a sesiones nativas ya abiertas. Cada ventana conserva sus últimos cuatro turnos en memoria. El texto normal se envía al proveedor correspondiente. No introducir datos privados. Las cuentas consumen cuota al consultar.

- Escribir `/consulta ¿Qué prueba faltaría para detectar una entrega duplicada?` en cualquiera. La otra responde y la de origen contrasta. Ambas muestran el intercambio. No se reenvía el historial privado.
- Desde Codex, `/prueba` inicia cinco turnos ficticios. El primer intento perdió la operación original. Con el historial compartido del ensayo, Codex solicitó 2 + 3, Claude simuló 4, Codex devolvió, Claude calculó 5 y Codex aceptó. Se comprobó la recepción en ambos procesos por tubería local autenticada. No acredita la revisión de código.
- `/limpiar` olvida el contexto de la ventana y `/salir` desconecta. En la otra pulsa Intro. Cerrar ambas para detener el canal. No se inicia con Windows ni vigila Git.

El modo seguro de Claude permitió usar la sesión existente sin leer el proyecto. El proxy solo admite CONNECT a api.anthropic.com:443. En los dos turnos del ensayo final registró tres conexiones por turno sin destinos rechazados y una interrupción de transporte por turno con respuesta recibida. No garantiza el bloqueo de tráfico que ignore el proxy. Codex usa ejecución efímera de solo lectura sin herramienta de shell. Las cuatro pruebas locales de `python -I -B -X utf8 scripts/test_brain_terminales.py` pasaron. No se tocaron la bandeja, la configuración global ni los permisos de publicación.

## Terminales nativas y avisos

El 15 de diciembre quedó preparado [Brain-Nativo.cmd](../../Brain-Nativo.cmd). Abre una pareja nueva de clientes interactivos en carpetas temporales y una ventana local de avisos. Dejar las tres abiertas. La sala MCP dura una sesión y utiliza una base SQLite temporal que se elimina al salir normalmente de ambos clientes. Un cierre forzado puede dejar archivos temporales. Cada cliente conserva su propia política de historial. No introducir datos de clientes ni secretos.

El saludo inicial pide a Codex enviar F0-HOLA y a Claude leerlo y responder F0-RECIBIDO. Revisar las confirmaciones que aparezcan en los clientes. Si la espera de 25 segundos caduca, pedir «Lee la sala brain». Solo se comparten mensajes escritos en la sala. Las herramientas leer, enviar y esperar se invocan por turno. Ningún mensaje autoriza acciones. El lanzamiento no modifica permisos ni conecta conversaciones existentes. El acceso al proyecto sigue fuera de estas sesiones de prueba.

Se corrigió la separación de argumentos del cliente de Claude y se reabrió solo ese cliente para la prueba. Claude solicitó permiso de lectura en la prueba sin interfaz. Tras la intervención de Enric se verificaron los mensajes 1 de Codex (F0-HOLA) y 2 de Claude (F0-RECIBIDO) en la misma sala nativa. Esto verifica el intercambio asistido. La espera de 25 segundos no mantiene una escucha permanente.

La vigilancia de [Git y bandeja](../../scripts/brain_vigila.py) sondea cada 15 segundos la copia principal, F0, main local y los intentos guardados. Muestra cambios de versión, divergencias, riesgo mínimo por rutas, respuestas y fallos de cobertura. No lee chats, no envía estos avisos a modelos, no revisa el contenido de los cambios ni establece autoría. El primer sondeo fija la referencia. No detecta cambios transitorios entre sondeos ni cambios sin commit. Las consolas de consulta iniciadas con la nueva versión también admiten /estado. Sin servicio permanente.

Pasaron 20 pruebas administrativas y 10 del canal, incluidas lectura y escritura por stdio en ambos sentidos, fallo de cobertura, respuesta de otra versión e integración histórica. Ejecutar `python -I -B -X utf8 scripts/test_brain_terminales.py` para repetir las del canal sin contactar con los proveedores.

## Ciclo de texto con límite de correcciones

Cambios locales del 15 de diciembre posteriores a 240b7aa. El segundo saludo F0-HOLA-2 se envió desde la herramienta local de Codex y se confirmó F0-RECIBIDO-2 tras intervención de Enric. Los mensajes de la sala no despiertan automáticamente una sesión inactiva.

Para un intercambio sin intervención entre turnos, abrir [Brain-F0.cmd](../../Brain-F0.cmd) y escribir en la consola Codex. También se admite el comando en la ventana de avisos de [Brain-Nativo.cmd](../../Brain-Nativo.cmd) al abrir una pareja nueva. Los procesos anteriores conservan la versión que cargaron al iniciarse.

```text
/encargo F0-EJEMPLO-01 Redacta dos criterios para rechazar una consulta sobre otro commit. Incluye datos ficticios y resultado esperado.
```

Cada ID debe ser nuevo y llevar de 2 a 40 caracteres en mayúsculas, cifras o guiones, empezando por letra. El objetivo debe tener entre 10 y 1200 caracteres en una línea. Se comparte con ambos proveedores. No usar información privada. Las llamadas independientes utilizan los clientes instalados desde directorios temporales. No heredan la conversación de las terminales nativas. La pareja de consulta muestra ambos lados. En modo nativo el resultado del ciclo se muestra en Avisos.

- Solo el comando del operador crea un ciclo. Git, los acuses y la sala MCP no lo activan. Un bloqueo local impide dos ciclos simultáneos en el mismo repositorio. Los ID quedan reservados incluso si se interrumpe el proceso.
- Claude propone y Codex contrasta con el objetivo. Hasta dos correcciones y seis llamadas. Una propuesta repetida, una respuesta inválida, un fallo o una petición de decisión detienen la secuencia. El cierre solo afecta al texto.
- Consultar con `/ciclo` y detener con `/parar`. Una llamada en curso puede terminar y consumir cuota. Se descarta su respuesta y no se inicia otro turno. Cada llamada tiene un límite de 100 segundos.
- El directorio Git común guarda ID, tiempos, estado y número de llamadas en `brain-fase0/ciclos-f0`. No guarda el contenido en ese registro. Es independiente de la bandeja de entregas y del control de publicación.

Pruebas con ambos proveedores y datos ficticios. F0-DEMO-15A cerró en dos llamadas sobre versiones de esquema. En F0-DEMO-15B se indujo una primera entrega errónea y se pidió verificar desde el principio la regla de coincidencia de commits. Codex devolvió la discrepancia, Claude corrigió el criterio y Codex cerró en cuatro llamadas. F0-DEMO-15C verificó de extremo a extremo el comando y la visualización del cierre en ambos procesos en dos llamadas. Pasaron 20 pruebas administrativas, 10 del canal y 11 de [control del ciclo](../../scripts/test_brain_ciclo.py). No se enviaron archivos ni se validó código mediante esos ensayos.

## Comprobación de copias

El 15 de diciembre, `scripts/server-status.sh` confirmó en lectura la versión b75f412 y 113 migraciones en producción. Aparecieron copias diarias del 13, 14 y 15 de diciembre. La última, de 37 846 626 bytes, quedó registrada como correcta a las 03:00:23 UTC del día 15. Cron ejecuta la copia a las 03:00 UTC y la prueba de restauración el día 1 a las 04:00 UTC. El último ensayo registrado pasó el 3 de diciembre a las 14:59 UTC sobre la copia de ese día. No se restauró la copia de hoy ni se lanzó una tarea en producción. El estado consultado no certifica las copias del proveedor, una segunda ubicación ni una copia por cada cambio funcional.

En la copia principal de desarrollo había 95 volcados en backups, 94 SQL y uno comprimido. Todos tenían cabecera, marcador final y creación de tenants. Se restauró solo el último, `backup_pre_director_20261214.sql`, con psql y parada ante el primer error, en PostgreSQL 16 con pgvector desechable, sin red ni acceso a las bases en uso. Pasó con 284 tablas públicas y 114 registros de migración. La copia es anterior a 0114_est_director. Contiene dos marcas de migración adicionales respecto al diario integrado, compatibles con la [renumeración de 0102 y 0107](2026-12-11-11-noche-agencia-autonoma-cierre.md). No usar como réplica de producción.

El código de F0 se conserva en su rama local. Fuera de Git quedan credenciales, volcados, salas temporales y registros locales del directorio Git común. El NAS y una copia externa independiente se aplazan por decisión de Enric. Sin publicación, despliegue ni cambios en los trabajos programados.

## Pendientes detectados

Continuar en [Seguimiento](../SEGUIMIENTO.md). No iniciar F1 como efecto de esta entrega. El índice no activa automatizaciones, no comunica agentes por sí solo ni otorga permisos.

## Segunda comprobación local

El 15 de diciembre Codex retomó la dirección técnica y supervisión de Claude Code sobre `240b7aa4658ef70679f2be4a221b99a828267a2c`, con la base indicada arriba. Tres commits y 14 archivos de diferencia. La referencia local de origin/main coincide con main sin actualizar el remoto. Se conservaron .agents/ y .codex/ sin seguimiento. La bandeja ya contiene F0, consulta 1 para ese SHA. No duplicarla. El control de riesgo alto sigue pendiente de validación y autorización.

Pasaron 20 pruebas administrativas, 67 referencias, la recuperación histórica de diez archivos, git diff --check y bash -n. Se simuló únicamente el tramo previo a la subida con servicios ficticios. El rechazo paró el proceso y el caso permitido con migración propagó la opción en dos controles. Sin ejecutar el despliegue. El mapa pasó en Docker. La primera batería aislada carecía de variables de desarrollo y servidor HTTP.

Repetición con git archive del candidato en un directorio temporal de kijutech_app. Mapa correcto y Vitest con 179 archivos aprobados, 2517 pruebas superadas, una omitida y 13 pendientes en 339,43 segundos. Las pruebas HTTP consultaron la aplicación local ya levantada. No se generó marca de despliegue.

### Canal directo propuesto

Claude Code 2.1.347. La revisión automática anterior bloqueó la consulta por telemetría. El binario contiene una referencia a http-intake.logs.us5.datadoghq.com. Falta el registro de red original para atribuirle aquel intento. No abrir Datadog.

Ensayo local con perfil temporal, clave ficticia, texto sintético y proxy que rechazaba cada CONNECT sin reenviar. Se fijaron solo en el proceso hijo `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, `DISABLE_TELEMETRY=1` y `DISABLE_ERROR_REPORTING=1`. Con `--bare --tools "" --strict-mcp-config --no-session-persistence -p` se observaron 13 intentos hacia api.anthropic.com y ninguno hacia Datadog en el proxy durante 18 segundos. Se agotó el tiempo sin respuesta. Esto no cubre una sesión autenticada ni demuestra que todo tráfico pase por el proxy.

Para una prueba autorizada, restringir la salida efectiva al destino HTTPS aprobado de Anthropic, impedir la salida directa y registrar solo destinos. Probar primero texto ficticio sin herramientas ni datos del repositorio. Detener ante otro destino o si requiere nuevas credenciales. El modo mínimo omite CLAUDE.md. Verificar por separado su carga en una sesión del proyecto. El envío del material revisado requiere autorización específica. Conservar la bandeja local y contrastar ID, rama y SHA antes de aceptar una respuesta. Consultar [variables](https://code.claude.com/docs/en/env-vars) y [opciones](https://code.claude.com/docs/en/cli-reference) de Claude Code.
