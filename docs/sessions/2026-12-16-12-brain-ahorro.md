# Consumo de Codex en Brain

**Fecha** 2026-12-16

**Rama** `codex/ahorro-brain`

**Commit** `23d933707ff7cc6ae75b002c31f245d98139c4e0`

## Qué se construyó

El canal de texto y la sala nativa fijan el modelo al abrir el cliente. Las pruebas de comunicación y la suma simulada usan GPT-6 Luna bajo, las consultas GPT-6.2 Sol bajo y la verificación de propuestas en el ciclo de texto GPT-6.2 Sol medio. Las pruebas deterministas no necesitan llamadas. La decisión depende del tipo de operación local. No se envía el texto a otro modelo para clasificarlo. El taller y las restricciones de los agentes se conservan.

## Migraciones aplicadas

Ninguna.

## Decisiones técnicas tomadas en auto mode

Los clientes efímeros mantienen `--ignore-user-config`. La preferencia personal de Codex se guardó aparte con copia previa, Sol bajo y dos perfiles opcionales de terminal. Para análisis se usa `codex -p brain-analisis` con Sol medio. Para revisión excepcional se usa `codex -p brain-revision` con Astra 6.2 bajo. Los perfiles no viajan en Git y una sesión abierta puede mantener su selección. No se modificaron los permisos, Claude ni los servidores MCP.

## Qué verificar manualmente

Sin acciones pendientes para la prueba local. Pasaron 21 casos de control, 13 de ciclo, 20 de terminales y 13 de taller. Se corrigió la prueba que localizaba una función por su línea fija. Se validó la carga de perfiles en la CLI sin pedir inferencias.

## Pendientes detectados

Base `e3cefc039d6491a49816dcaeb5bb07331dffc217`. Rama aislada, sin fusión ni publicación. Validar disponibilidad efectiva, uso de herramientas y créditos en el próximo encargo autorizado. No hay escalada automática de coste si un modelo falla. F1 queda en pausa en su propia rama.
