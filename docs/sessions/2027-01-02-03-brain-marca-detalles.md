# Lo que falló al usarlo como Jesús
**Fecha:** 2027-01-02  
**Rama:** feature/marca-m-detalles  
**Commit:** 8280dbb8  

Encargo BRAIN-MARCA. Base en producción: 66ef8804. Construye Opus 5.6. Todo sale de usar Brain en muynoni.com y decoranwo.com con la versión recién publicada.

## Qué se construyó
- `lib/agentes/integrations.ts` (`leerInterseccion`): los huecos de enlaces frente a la competencia salían **siempre a cero** en todos los proyectos. Se leía un campo que DataForSEO no devuelve.
- `lib/seo/autoridad/autoridad.ts`: si fallan los huecos, lo dice. Si el mes ya estaba mirado y vacío, «Consultar ahora» repite solo esa parte.
- `lib/seo/enlaces/`: primero las webs medianas y de aquí; nunca redes ni tiendas gigantes.
- `lib/seo/panel-ia/`: las preguntas a los asistentes salen de dudas reales (búsquedas y briefs). Fuera «¿qué hay que saber sobre…?».
- `lib/seo/posiciones/`: lo publicado para posicionar se sigue cada semana (hasta 15). Antes, MuyNoni solo seguía su marca.
- `lib/seo/inventario/rules.ts`: la categoría de una revista no es un artículo: ni pilar ni satélite.
- `lib/seo/salud/audit-rules.ts`, `tareas/comprobar-rules.ts` y habilidad `canonical`: los listados, sus páginas 2, 3… y los autores de WordPress dejan de contar como trabajo. Una página de ejemplo ya escrita no se retira.
- `lib/seo/plan/plan.ts`: dos pasadas a la vez ya no chocan al crear la misma propuesta.

- `lib/seo/tareas/tareas.ts`: lo que hizo Brain y dio por bueno una persona se cierra solo cuando la auditoría marca el último punto. «Conectar Search Console» se cierra al llegar datos de los últimos diez días. Brain lo hace una sola vez, con el motivo escrito, y si una persona reabre la tarea no insiste (fallo visto en la revisión: se la volvía a cerrar).
- Panel de Autoridad: distingue «no se pudieron mirar» de «sin huecos», y lo leído no se paga otra vez.

## Probado en real
- MuyNoni: 40 títulos y 13 canonical publicados, comprobados desde fuera y revisados.
- Kidland (solo lectura): los clics posibles bajan de 383 a 95 al mes, sin la marca inflando la cifra.
- DecoranWo: los cuatro asistentes contestan, con 0,03 $ por pregunta. Brain descarta tres webs con un motivo correcto.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Las búsquedas de lo publicado se guardan como «Artículo o añadida a mano»: un origen propio pedía cambiar una restricción de la base.

## Qué verificar manualmente
- Autoridad → «Consultar ahora» en un cliente encendido: la tabla «Huecos» ya trae webs.

## Pendientes detectados
- El orden que se pide a DataForSEO (`1.rank,desc`) sigue su ejemplo, pero solo se confirma con la primera consulta real tras publicar.
