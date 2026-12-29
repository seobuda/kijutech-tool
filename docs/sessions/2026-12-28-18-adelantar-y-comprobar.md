# Estrategia SEO: adelantar trabajo y comprobarlo al momento
**Fecha:** 2026-12-28  
**Rama:** feature/estrategia-adelantar  
**Commit:** c7b284e4

## Qué se construyó
- `lib/seo/tareas/comprobar-rules.ts` y `comprobar.ts`: comprobación al marcar «Ya está hecha».
- `lib/seo/estrategia/adelantar.ts`: lo siguiente de la estrategia y «Hacer ahora».
- `lib/seo/estrategia/ciclos.ts`, `plan/plan.ts`, `contenido/briefs.ts`, `lib/operaciones/work-source.ts`: el encargo respeta responsable, lista y fecha, y no repite enlaces de una tarea suelta.
- `lib/core/interventions.ts` (`reopenIntervention`) y `lib/core/capabilities.ts` (`WorkSource.closeTask`): dos piezas pequeñas del núcleo.
- `lib/seo/tareas/tareas.ts` y `rules.ts`: quién terminó cada tarea, última comprobación, día corto y tiempos reales.
- Pantallas: `seo/_ui/comprobacion.tsx`, `seo/_ui/tarea.tsx`, `seo/page.tsx`, `projects/[projectId]/tareas/` (`page.tsx`, `adelantar.tsx`), `estrategia/trabajo.ts`.
- `tests/seo-adelantar.test.ts`: 21 pruebas.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
Diseño, alternativas y auditoría independiente (Fable 5.2, «apta con cambios»): [ADELANTAR-Y-COMPROBAR](../seo/ADELANTAR-Y-COMPROBAR.md). Además:
- Si los enlaces ya estaban puestos por una tarea suelta, el trabajo de la estrategia se salta con su motivo en vez de contar como hecho: no infla el avance.
- Un artículo no se puede «dar por bueno»: se termina en su ficha.
- El ritmo real no se enseña en Seguimiento; solo corrige los minutos de las tareas.

- Lo que se puede hacer sin tocar título, H1 ni texto (un botón, enlaces internos) no se suspende si no se ve el cambio: se dice que Brain no lo ve.
- Una tarea marcada hecha hace más de 48 horas se comprueba, pero su encargo de ClickUp no se cierra solo. Así publicar no cierra encargos antiguos.
- Coger varios trabajos a la vez pide confirmar en la misma pantalla. Uno solo, no.

## Revisión independiente
- `revisor-codigo` (Sonnet 5.6) sobre `297fb2a3`: aprobar con cambios, sin graves. Corregidos los diez hallazgos y las sospechas de repetición sin fin; si ClickUp no deja cerrar un encargo no se reintenta.
- `auditor-ux` (Fable 5.2) sobre `297fb2a3`: bloquear, por un fallo alto (al marcar hecha la primera tarea, la pantalla saltaba a otra). Corregidos ese y los demás; la escala de títulos queda en `docs/diseno/APLICAR-AL-RESTO.md`.
- En el navegador, con clientes inventados: además, un encargo que fallaba se anunciaba como «espera a otra tarea». Corregido con prueba.
- Segunda vuelta sobre `1a6346fd`: `revisor-codigo`, aprobar con cambios, sin altos; corregidos sus tres puntos, que no tocan pantallas. `auditor-ux`, aprobar con cambios, sin nada que bloquee; sus mejoras menores van a «Pendientes».
- Confirmación sobre `b274d67f`: `auditor-ux` mantiene su visto bueno; `revisor-codigo` encontró un caso más (reabrir con el encargo sin cerrar), corregido con prueba.

## Qué verificar manualmente
- En RFserveis, «Hecho y su resultado»: las tareas del 28 dic deben comprobarse solas en la media hora siguiente a publicar.
- «Qué hacer» → «Hacer ahora» en un trabajo: aparece en «Por hacer» y en ClickUp a nombre de quien lleva el SEO.
- Marcar hecha una tarea: el resultado sale en la misma pantalla.

## Pendientes detectados
- Mejoras menores de pantalla (`auditor-ux`, 28 dic): tras «Darla por buena» falta el bloque con «Seguir con la siguiente» y su anuncio; si todos los encargos fallan se lee «Nada que añadir» antes del fallo; el lector de pantalla no oye la lista de lo que falta; el foco se pierde al cancelar y al llegar el resultado; dos botones principales en una tarea en espera a la que le falta algo; el mensaje de adelantar se queda al cambiar de pestaña; no hay enlace para seguir durante la comprobación; una frase repetida en Mi día; etiquetas largas; un fallo interno de la comprobación se titula «La web no respondió»; «Seguir con» puede llevar a un cliente sin trabajo.
- **Desplegado el 29 dic, 12:09 UTC** (`7d7229ee`), autorizado por Enric. Web 200, 16 de 16 pruebas del servidor, sin errores nuevos. Las cinco tareas de enlaces hechas en RFserveis se comprobaron solas y están bien.
- **Tareas repetidas de RFserveis:** los cinco «Enlaces hacia…» de la estrategia piden lo mismo que ya se hizo suelto y siguen en «Por hacer». Se cerraron en ClickUp a mano, pero «Vigilar ClickUp» está desactivada en Ajustes y Brain los tiene como «Asignado». Activarla no recupera cierres anteriores. Se resuelven con «Ya está hecha» en cada una.
- Mejora: al dar por buena una tarea suelta de enlaces, comprobar y cerrar también la de la estrategia con el mismo destino.
- Mejora: Salud dice «Vigilancia de ClickUp: bien» aunque esté desactivada.
- Fallo: `missingLinks` usa la dirección de la página como texto del enlace, sin tildes (`decodeSlug`).
- `tests/seo-hito1.test.ts` falló una vez en una batería completa y no se ha repetido. Causa sin determinar.
- Aplazado por Enric (29 dic): que Brain ponga los enlaces en WordPress y Jesús lo autorice.
- Cambiar el responsable en Ajustes mueve las tareas en Brain, no los encargos ya creados en ClickUp. La pantalla lo dice.
- Las propuestas de estrategia siguientes aún no usan los tiempos reales.
