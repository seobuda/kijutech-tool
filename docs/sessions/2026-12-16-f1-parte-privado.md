# F1 · Parte privado de cierres

16 de diciembre de 2026. Cierre del encargo F1 en `codex/f1-parte-privado`, a partir del [lector puro](2026-12-16-f1-lector-cierres.md) de `266d4ba`. El commit que contiene esta sesión identifica la entrega. F1 requiere autorización para operar sobre hilos reales. El estado inicial por cuenta es apagado.

## Recorrido

En Operaciones → Informes → Parte de hoy, una persona administradora puede vincular hasta tres fichas activas a sus tareas privadas de ClickUp. Guardar la configuración y marcar la casilla crea o reanuda el horario de esa cuenta. Al desmarcarla, el guardado pausa el horario y oculta sus partes. Solo se leen tareas de la conexión de ClickUp de la cuenta. El parte existente mantiene su cálculo.

La persona escribe un comentario raíz que empiece por «Cierre:». Cuando lo registra después del día local de la jornada, indica «Cierre AAAA-MM-DD:». Puede añadir «Decisión:» o «Bloqueo:» en otra línea. El parte muestra el último comentario válido por persona, el día de trabajo y la primera línea que requiere atención. Una ausencia planificada se distingue de un hilo con fallo y de una lectura correcta sin cierre.

El trabajador de la cola arranca la lectura a las 07:00 de Madrid de lunes a viernes, sujeto al siguiente ciclo del trabajador. Para cada persona busca la última jornada programada ya terminada al corte, usando su huso y su calendario. El sábado y domingo no se genera parte. Los comentarios del fin de semana entran el lunes cuando indican la fecha de la jornada de referencia y se escribieron antes del corte. El historial de ediciones de ClickUp no permite reconstruir de forma comprobada la primera versión de un comentario. La lectura confirmada se conserva aunque el texto cambie después y la aplicación recupere otro hilo.

Los fallos de fuente se vuelven a intentar en tandas de cinco minutos, con tres intentos máximos en total. El identificador de cuenta y el día forman una clave única. Las escrituras comparan la versión anterior y la configuración antes de reemplazar filas. Un cambio de vínculos oculta inmediatamente el parte de los hilos anteriores y permite regenerarlo para la configuración nueva. El programa guarda los extractos de los últimos 14 días mientras el flujo siga habilitado. Al pausarlo, la retención deja de ejecutarse hasta reanudarlo.

## Decisión y revisión

Operativa necesita un parte privado que no dependa de Telegram. Arquitectura favorece reutilizar la cola, el horario de las fichas y la pantalla de Informes. Seguridad limita la lectura a la cuenta, el permiso de administración y el texto profesional necesario. El bucle Telegram depende de su configuración por cuenta. Un temporizador nuevo necesitaría su propio liderazgo y recuperación. La cola existente permite el horario local y la deduplicación, con una clave atómica adicional para el parte.

La hipótesis es que configurar el horario y los vínculos juntos permite operar sin cambiar Docker. Se contrastó que el despliegue no propaga variables arbitrarias, que el usuario conserva una sola presentación diaria y que un fallo no obliga a releer cierres ya confirmados. La revisión independiente detectó el problema inicial de Docker y la reutilización de partes tras cambiar hilos. Claude Code señaló la pérdida de comentarios tardíos. El diseño final usa un ajuste transaccional por cuenta, liga cada parte a sus vínculos y admite cierres fechados.

## Verificación y reversión

```powershell
python -I -B -X utf8 scripts/test-private-brief.py HEAD
```

La prueba crea un PostgreSQL temporal con solo el esquema. Con tres fichas ficticias recorre el ajuste de administración, la cola de trabajos, la lectura paginada, el guardado y el HTML del parte. Cubre cambio horario, fin de semana, ausencia, lectura vacía, HTTP 403, recuperación parcial, comentario tardío, repetición, cambio de fuentes, permiso de lectura, separación de cuentas y pausa. ClickUp está simulado y el permiso usa sesiones firmadas. El Mapa Visual incorpora el parte. No se aplica migración.

Para parar el circuito, desmarcar su casilla en Informes y guardar. Para retirar el código, revertir el cambio en la rama que lo incorpore. Esta validación no conecta hilos reales, reactiva organizaciones ni envía avisos.
