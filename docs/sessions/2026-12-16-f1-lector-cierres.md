# F1 · Primer lector de cierres privados

16 de diciembre de 2026. Intento 1, rama `codex/f1-parte-privado`. Base inicial `e3cefc039d6491a49816dcaeb5bb07331dffc217`. Claude Code propuso los casos y el clasificador puro. Codex adaptó el código y ejecutó las pruebas en Docker.

El [lector](../../lib/operaciones/private-closures.ts) recibe ventanas calculadas por persona y distingue cierre, falta de comentario, ausencia justificada y fuente no disponible. Valida el autor por ID estable, selecciona el último comentario válido y aplica un desempate reproducible. Una fuente sin lectura confirmada nunca se convierte en ausencia.

Las [pruebas](../../tests/private-closures.test.ts) pasaron en Docker. Los datos son ficticios. Cubren tres personas, medianoche Madrid para un cierre dominicano, comentario duplicado, fuente inaccesible, lectura vacía, ausencia justificada y filtrado por autor y ventana. El resultado puro se conserva al repetir la misma entrada.

Queda pendiente enlazar el calendario laboral, el lector paginado por ID y el planificador de las 07:00 con el parte privado. La idempotencia de la persistencia, la edición tardía, el fin de semana y el aislamiento de permisos se comprueban en esa integración. Sin lecturas de ClickUp, envíos, programación ni despliegue. Para deshacer este paso en la rama, revertir el commit que contiene esta ficha.
