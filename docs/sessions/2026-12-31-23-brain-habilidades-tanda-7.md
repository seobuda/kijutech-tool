# Brain: cierre de las pruebas reales
**Fecha:** 2026-12-31  
**Rama:** feature/habilidades-pruebas-reales  
**Commit:** bd5e2df5  

## Qué se construyó
- **Plugin 2.1.4**: un amarillo vale como color de marca; un título claro sin textos a su lado ya no vuelve claro el resto de la sección; ninguna fila se queda con un solo elemento.
- `seccion` pasa a «probada»: en decoranwo.com, con la 2.1.3, se lee y lleva la letra de la página.
- `traducir`: el aviso de los campos del formulario dice qué hacer.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Un texto corrido claro indica que la página es oscura; un título claro, no, porque puede estar en una cabecera pintada por el tema.

## Qué verificar manualmente
- Webs → Trabajos de Brain, y «Qué hacer» de los dos proyectos de prueba: hay 8 tareas para practicar.

## Pendientes detectados
- En una página oscura con títulos claros y sin textos, la sección saldría con letra oscura.
- Brain no mira el aspecto de la página: faltan las claves de Cloudflare en el servidor.
- El móvil de las pantallas nuevas, sin ver.
- Sin caso real todavía: ver «Sin probar en una web real» en [ESTADO](../web/habilidades/ESTADO.md).
- Construyó Opus 5.6. Las revisiones quedan en el registro de Brain.
