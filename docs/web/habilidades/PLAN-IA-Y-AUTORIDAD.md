# Salir en las IA y conseguir enlaces
Tanda I de [PLAN-MARCA-ENTERA.md](PLAN-MARCA-ENTERA.md). 2 ene 2027. Propone Opus 5.6.

## Hoy, visto en las dos webs de prueba
- **Asistentes de IA:** «Proponer preguntas» no propone ninguna en muynoni.com (revista) ni en decoranwo.com (tienda). Las plantillas solo sirven a empresas de servicios: «¿Cuál es la mejor empresa de…?».
- **Lo que se mide no abre trabajo.** Solo avisa si un competidor confirmado sale dos meses seguidos y el cliente no. El aviso acaba en una tarea manual, «Aparecer en las fuentes que citan los asistentes».
- **Las fuentes se guardan y no se usan.** Cada respuesta trae hasta diez webs citadas.
- **Autoridad:** da la lista de webs que enlazan a dos o más competidores. Después, una persona busca el contacto, escribe y lleva la cuenta fuera de Brain.
- **Reseñas:** hay recordatorio y QR para pedirlas. Nadie prepara las respuestas.

## Tres puntos de vista
- **IA y GEO:** los asistentes responden con lo que leen en la web del negocio y con lo que dicen otras. Hay que saber dónde no sales, tener una página que lo responda claro y estar en las webs que citan.
- **Relaciones y enlaces:** un enlace bueno sale de un motivo real (proveedor, asociación, dato propio, recurso útil). Escribir en masa quema la marca. Pocas webs, bien elegidas, con un mensaje propio y un solo recordatorio.
- **Jesús:** quiere una lista corta con el mensaje escrito. Copia, envía desde su correo, lo marca y Brain le dice si el enlace ha aparecido.

## Alternativas
| Opción | Por qué sí o no |
|---|---|
| No hacer nada | Una revista o una tienda no pueden usar el panel, y los enlaces no avanzan |
| Comprar enlaces o usar directorios en masa | Va contra las normas de Google |
| Que Brain envíe los mensajes | Línea roja: escribir a terceros es de una persona |
| Programa de contactos (Hunter y similares) | De pago, y trata datos personales. No hace falta para pocas webs |
| **Brain encuentra, prepara y comprueba; una persona envía** | Elegida. Usa lo que ya se paga |

## Decisión
### I1 · Preguntas para cada tipo de negocio (sin IA)
- Servicios: como ahora.
- Tienda: con sus categorías y productos. «¿Dónde comprar {categoría} online?», «¿Qué {producto} me recomiendas?».
- Revista o blog: con los temas aprobados en la estrategia y las búsquedas reales con forma de pregunta (Search Console y demanda). Se usan tal cual, sin plantilla.
- La marca: «¿Qué es {marca}?» y «¿Qué opiniones tiene {marca}?», una vez. No cuentan para la cuota: preguntan por su nombre.
- Si no hay de dónde sacarlas, se dice qué falta y dónde se pone.

### I2 · Del hueco al trabajo
Una pregunta con 4 respuestas o más en las que el cliente no sale nunca es un hueco. No hace falta que salga un competidor confirmado.
- **Hay página que lo trata:** tarea para Brain, «Responder mejor a esta pregunta». Usa la habilidad `respuesta` en esa página, con la pregunta como encargo.
- **No hay página:** el tema pasa a las propuestas de contenido, con la pregunta. Lo aprueba una persona, como los demás.
- **Siempre:** se cuentan las webs citadas. Las que salen en dos preguntas o más van a la lista de I3 como «la citan las IA».
- No se promete que vayan a citarle. La pantalla dice en cuántas respuestas sale antes y después.

### I3 · Oportunidades de enlaces y menciones
Una lista por proyecto, en Autoridad, con cuatro orígenes: enlazan a la competencia, las citan las IA, ya enlazaban y se perdió, y añadida a mano (proveedor, asociación, cliente).
- **Brain mira la web** antes de proponerla: se abre, no es competidora, no vende enlaces a la vista y tiene una página donde encajaría. Lo demás se descarta con su motivo.
- **Borrador con IA:** asunto y mensaje de menos de 120 palabras, con el motivo real, la página concreta de ellos y la nuestra. Sin halagos falsos, sin ofrecer dinero ni intercambio, sin inventar relación. Lo que no sepa lo deja como hueco para rellenar.
- **No se guardan correos personales.** Se enlaza a su página de contacto.
- **Estados:** por mirar, borrador listo, enviado (lo marca la persona, con fecha), conseguido, descartado.
- **Brain comprueba** una vez por semana las enviadas: si su web enlaza ya a la nuestra, pasa a conseguido con la dirección y si es «nofollow». A los 10 días sin nada, propone un recordatorio, uno solo. A los 45, lo cierra.
- Tope: 10 webs en marcha por proyecto y mes.

### I4 · Respuestas a reseñas
Con las reseñas que Google enseña de la ficha confirmada (hasta 5), un borrador de respuesta por cada una nueva. Una persona la copia y la publica en Google. Nunca ofrece nada a cambio ni da datos del cliente.

## Coste
- Preguntas: 0,02 $ por pregunta y muestra, dentro del tope de 2 $ al mes por proyecto.
- Borradores: menos de 0,03 $ cada uno con Opus, dentro del tope de webs.
- Autoridad: unos 0,15 a 0,30 $ al mes, apagada al nacer.

## Tres preguntas
1. ¿Cumple el objetivo? Sí: el departamento de SEO deja de tener la mitad de su trabajo fuera de Brain.
2. ¿Qué coste oculto tiene? Mensajes malos queman la marca. Por eso el tope y que envíe una persona.
3. ¿Hay algo que ya tenemos? Panel, fuentes, huecos, temas, la habilidad `respuesta` y la tarea. Falta unirlo y la lista con seguimiento.

## Modelo de datos
Una tabla nueva, `seo_link_targets`: proyecto, dominio (único), origen, página suya, página nuestra, motivo, estado, borrador, fechas de envío y de recordatorio, enlace encontrado. Todo aditivo.

## Orden
1. I1 e I2. 2. I3. 3. I4, si la ficha de prueba tiene reseñas.

## Sin verificar
- Si una reescritura de la página cambia lo que citan los asistentes, y en cuánto tiempo.
- Cuántas webs bloquean la lectura automática al comprobar el enlace.
- Las condiciones de Google Places para guardar el texto de reseñas.

## Auditoría (Fable 5.2, 2 ene 2027): seguir con cambios
Aceptados todos. Donde esto contradiga lo de arriba, manda esto.

1. **El hueco de I2 es más exigente.** Hacen falta ocho respuestas o más, de dos fechas distintas, sin salir en ninguna. Y que se cite en más de la mitad alguna web parecida, no directorio: es la prueba de que se puede ganar. Tope de dos trabajos al mes por proyecto.
2. **Solo las preguntas informativas van a la habilidad `respuesta`**, por el mismo aviso que ya existe (`web.pregunta_sin_respuesta`). «¿Cuál es la mejor empresa de…?» no la puede contestar la web del propio negocio: va a I3.
3. **Preguntas de marca:** solo «¿Qué es {marca}?», medida por web citada. La de opiniones se quita: no abre ningún trabajo.
4. **I3, un solo sitio.** Las webs elegidas son los puntos de una tarea mensual, la de `enlaces_externos`. No hay dos listas que llevar.
5. **Cada web se clasifica antes de redactar:** directorio (crear o reclamar la ficha, sin mensaje), medio grande (descartar), foro (descartar), editorial pequeña (mensaje). Si parece vender enlaces, se descarta.
6. **El mensaje dice quién escribe:** la agencia en nombre del cliente. Un solo recordatorio. No se guardan nombres ni correos de personas.
7. **La comprobación mira dos páginas:** la que indique la persona y la portada. No se rastrea la web ajena.
8. **I4 se aplaza.** Places restringe guardar las reseñas y responder puede descubrir que alguien es cliente o su salud. Espera a la conexión con la ficha de Google del cliente.

Orden: I1 con I2; después I3, empezando por «enlazaba y se perdió» y «añadida a mano».
