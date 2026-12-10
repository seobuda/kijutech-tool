# Estudio de sistemas de agentes de IA, guardado en docs
**Fecha:** 2026-12-09  
**Rama:** docs/investigacion-agentes-mercado  
**Commit:** 983a4d9d

## Qué se construyó
- `docs/INVESTIGACION-AGENTES-MERCADO.md` (nuevo): el estudio que se hizo esta madrugada (9 dic, 00:37-05:51) en otra
  conversación, comparando nuestro sistema con Hermes, OpenClaw, Letta, Claude Managed Agents, Relevance, Paperclip, Devin
  y otros. Esa conversación terminó ofreciendo guardarlo y no se guardó. Se recupera de su transcripción:
  - la síntesis (conclusión, tabla de 15 capacidades, lecciones y hoja de ruta por fases);
  - una sección nueva, «Qué hay en cada fase, explicado», que Enric pidió porque no sabía qué contenía cada fase;
  - los dos informes de los agentes Fable 5.2, copiados tal cual: anexo A (mercado, con fuentes y 22 candidatas) y anexo B
    (inventario de lo que ya tenemos).
- `docs/ESTADO.md`: cabecera (9 dic), entrada en §17 Hoja de ruta (propuesta sin aprobar) y en §18 Cronología.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Los informes de los agentes se copian sin reescribir, para no perder datos ni fuentes; solo se quitó el marco del mensaje
  de entrega y se bajó un nivel de título.
- La explicación de las fases se escribió cruzando la tabla de la síntesis con el anexo B, sin añadir capacidades nuevas.
- No se añaden nodos al Mapa Visual: es una propuesta sin aprobar y no cambia ningún proceso. Por eso tampoco se pasaron
  las pruebas ni `check-architecture-map.js` (solo cambia documentación).

## Qué verificar manualmente
- Leer `docs/INVESTIGACION-AGENTES-MERCADO.md`, sobre todo «Qué hay en cada fase, explicado», y decidir por qué fase empezar.

## Pendientes detectados
- Lo que el estudio da por encendido o apagado sale de `docs/ESTADO.md` del 5 dic y de los valores por defecto del código,
  no de la base de producción: confirmar antes de construir.
- Antes de construir la fase elegida, pasar el protocolo de decisión con su auditoría independiente.
- La rama está sin fusionar en `main` (solo documentación; no hace falta desplegar).
