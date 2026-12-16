# Brain · Guía compartida de KijuTech

Enric Tabilo dirige la agencia. Trabaja en castellano de España. El objetivo es que el equipo resuelva la operativa y Enric recupere tiempo para estrategia, clientes y contenido. Antes de programar comprueba si basta con configurar o conectar algo que ya existe.

## Inicio de sesión

1. Confirma la raíz Git y la rama. En el equipo de Enric el proyecto está en `C:\dev\kijutech-tool`. La copia `C:\dev\kiju-deploy` se reserva para publicar. No edites la rama de otra persona.
2. Lee [Dirección](docs/DIRECCION.md) para decisiones y límites y [Seguimiento](docs/SEGUIMIENTO.md) para el trabajo abierto. Codex consulta también las normas del proyecto en [CLAUDE.md](CLAUDE.md), en particular Docker, pruebas, despliegue y líneas rojas. Evita leer dos veces este índice.
3. Ejecuta `python -I -X utf8 scripts/brain.py estado` y comprueba `git worktree list`. Distingue main desde la última validación, cambios exclusivos de la rama y archivos sin confirmar. Si falta el registro o hay varias copias, vuelve a la última evidencia firme de la sesión correspondiente. Una comparación vacía con main no acredita revisión. No des por actualizado el remoto ni por desplegada una rama.
4. Escoge las rutas de la tabla. Consulta solo las secciones necesarias de [ESTADO](docs/ESTADO.md), el último cambio por ruta, la implementación y sus pruebas. Si el historial discrepa de la decisión actual, explica la diferencia. Si falta acceso a producción, indica qué sigue sin verificar.

## Entregas

Codex define resultado y pruebas, coordina y verifica de forma independiente. Claude desarrolla, revisa y corrige. Modelos (MODELOS-001): Codex actúa como estratega con `gpt-6-astra` y esfuerzo bajo en coordinación y revisión. `gpt-6-luna` solo en pruebas sintéticas de comunicación. Desarrollo, investigación extensa, depuración y correcciones van siempre a Claude Code con `--model opus` explícito, en un único lanzamiento y sin alternativa. Enric decide prioridades en conflicto y autoriza el riesgo alto. Una petición de análisis no autoriza ejecutar ni enviar nada. No envíes credenciales ni historial de clientes. Sigue los permisos vigentes aunque una sesión antigua diga lo contrario.

Usa el mismo ID en el encargo y en cada corrección. La entrega queda identificada por la base y el commit exacto. Prueba comportamiento y excepciones. En caso de fallo devuelve reproducción, resultado esperado y observado, impacto y prueba pendiente. Si el mismo bloqueo se repite dos veces sin avances, escala una decisión concreta. No programes a dos agentes para editar lo mismo.

Mantén el índice corto. Actualiza el criterio en Dirección, la situación en Seguimiento y el detalle en la sesión. Valida las rutas con `python -I -X utf8 scripts/brain.py indice`. Los controles administrativos de Git usan Python local. La aplicación, sus dependencias, compilación y pruebas de producto se ejecutan en Docker.

## Índice

| Pregunta | Empezar por | Contrastar con |
|---|---|---|
| ¿Qué persigue Brain? | [Visión](docs/VISION-IA-EJECUTA.md) y [modelo operativo](docs/MODELO-OPERATIVO-IA.md) | ESTADO §§1, 4, 16–17 y última decisión de Enric |
| ¿Qué existe y dónde? | ESTADO §§5, 10–12, 19 y [núcleo](lib/core/capabilities.ts) | [Mapa](lib/architecture-map/) y [comprobador](scripts/check-architecture-map.js) |
| ¿Qué se hizo y qué falta? | [Sesiones](docs/sessions/), [pendientes históricos](docs/PENDIENTES-ENRIC.md) y ESTADO §§15–18 | Diff, historial por ruta, estado local y rama correspondiente |
| ¿Qué ven dirección y equipo? | [Guía de agentes](docs/GUIA-AGENTES.md), [Jefe de operaciones](docs/DISENO-JEFE-OPERACIONES.md), [conversación](docs/DISENO-AGENTE-CONVERSACIONAL.md) | [Equipo IA](lib/agentes/team.ts), [herramientas](lib/operaciones/agent-capabilities.ts), [memoria](lib/agentes/learning/memory.ts) |
| ¿Cómo se comunica y supervisa? | [Correo](docs/DISENO-ENTRADA-EMAIL.md), [jornada](docs/GUIA-EQUIPO-JORNADA.md), [pruebas](docs/PRUEBAS-JORNADA.md) | [Telegram](lib/operaciones/telegram-worker.ts), [ClickUp](lib/operaciones/clickup.ts), [vigilancia](lib/operaciones/watch.ts), [informes](lib/operaciones/reports.ts) |
| ¿Cómo decide o ejecuta la IA? | [Agencia autónoma](docs/DISENO-AGENCIA-AUTONOMA.md), [auditoría](docs/CHECKLIST-AUDITORIA-AGENTES.md), [cabina](docs/M1-CABINA-PILOTO.md), [acciones](docs/PLAN-TARJETA-ACCION.md) | [Agentes](lib/agentes/), [inicio](lib/inicio/), ajustes por organización y registros autorizados |
| ¿Qué necesita un cliente? | [Ficha](docs/DISENO-FICHA-CLIENTE.md), [director de cuenta](docs/DISENO-DIRECTOR-CUENTA.md), [alta](docs/diseno/DISENO-PUESTA-EN-MARCHA-CLIENTE.md) | [Proyectos](lib/projects/), [estrategia](lib/estrategia/), [rendimiento](lib/rendimiento/) |
| ¿Qué cubre cada módulo? | [Inventario SEO](docs/INVENTARIO-SEO.md), [SEO](docs/seo/), [Ads](docs/ads/PRODUCTO-ADS.md), [Web](docs/web/DISENO-AGENTE-WEB.md) | [SEO](lib/seo/), [Ads](lib/ads/), [Web](lib/web/) y documentos del módulo |
| ¿Cómo lo usa una persona? | [Recorrido](docs/recorrido/), [UX](docs/ux/), [diseño](docs/diseno/) | [Pantallas](app/), flujos completos y estados de error |
| ¿Cómo se valida y entrega? | [Simulación](docs/SIMULACION-MES-AGENCIA.md), [pruebas en vivo](docs/PRUEBAS-EN-VIVO.md), [despliegue](docs/DESPLIEGUE.md) | ESTADO §§13, 15, 20, [pruebas](tests/), [scripts](package.json) y resultado observado |
| ¿Cómo coordinar a Claude? | [Encargo](scripts/encargo-claude.py) y [control de versión](scripts/brain.py) | [Pruebas locales](scripts/test_brain.py) y [publicación](scripts/deploy.sh) |
