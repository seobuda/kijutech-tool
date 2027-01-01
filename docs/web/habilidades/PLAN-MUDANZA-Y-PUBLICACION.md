# Cambiar direcciones y detectar la publicación
Tanda H de [PLAN-MARCA-ENTERA.md](PLAN-MARCA-ENTERA.md). 1 ene 2027. Propone Opus 5.6.

## Hoy
- Si una dirección está mal (un servicio que cambió de nombre, por ejemplo), una persona la cambia en WordPress y se olvida la redirección y los enlaces.
- El plugin ya sabe cambiar la dirección de un contenido (`contenido.campos`), crear redirecciones sin bucles ni cadenas y deshacer las dos cosas. No hay ninguna habilidad que lo una.
- Un artículo publicado a mano en WordPress se detecta una vez al día y se mide (`checkWordPressDrafts`, ya existía). Faltaba verlo al revisar la web, que dos publicaciones a la vez no den error y enterarse si vuelve a borrador.

## Tres puntos de vista
- **SEO:** cambiar una dirección casi nunca da puestos y siempre arriesga. Solo tiene sentido por un motivo de negocio o de orden. Brain no debe proponerlo solo.
- **Desarrollo:** el peligro está en los segundos entre el cambio y la redirección, en las páginas hijas (cambian todas con la madre) y en las redirecciones que ya acababan allí.
- **Jesús:** quiere escribir «esta página pasa a llamarse así» y que lo demás venga hecho: redirección, enlaces y menú.

## Alternativas
| Opción | Por qué sí o no |
|---|---|
| No hacer nada | Se sigue haciendo a mano, y se olvida la redirección |
| Confiar en la redirección automática de WordPress | Solo cubre entradas, no páginas, y se pierde si se reutiliza la dirección |
| Crear página nueva y redirigir la vieja | Pierde el historial, los comentarios y el identificador |
| **Cambiar la dirección, redirigir y corregir enlaces** | Usa lo que ya está probado, y se deshace entero |

## Decisión
Cambiada tras la auditoría (abajo). Primero la publicación detectada; la mudanza, con una versión nueva del plugin.

**Publicación detectada.** Al acabar «Revisar la web» y una vez al día, Brain mira en la web conectada los borradores de artículo que creó.
- Si uno está publicado y su página se abre y puede salir en Google, lo marca con su dirección real y empieza la medición. Queda apuntado que lo vio Brain.
- Publicado con contraseña, con «noindex» o sin abrirse: no se mide y se dice por qué.
- Si alguien pulsa «Publicar» a la vez, el segundo lo da por hecho.
- Si uno ya publicado vuelve a borrador, se dice en el artículo.

**Mudanza (`mudar`).** Sin IA. La persona da la página y su dirección nueva. Nunca se propone sola, y avisa de que cambiar una dirección no mejora puestos.
1. **Una sola operación en el plugin:** cambia la dirección y pone la redirección juntas, o nada. Con dos peticiones, un corte de red dejaría la antigua en error.
2. **Redirecciones de otros:** si Rank Math, Redirection o Yoast ya la han creado al cambiar la dirección, vale esa. Al deshacer, se quita o se para. Nunca queda una redirección sobre la página viva.
3. **Los enlaces internos van en el mismo trabajo.** Se deshace en orden: enlaces, redirección, dirección.
4. **Al deshacer, si la dirección antigua ya la usa otro contenido, para.** No acepta «direccion-2».
5. **Brain cambia también lo suyo:** artículo publicado, cambios medidos, avisos, mapa de contenidos y estrategia.
6. **Se mira desde fuera** que la antigua lleva a la nueva y que la nueva se abre.

Para y pregunta si es la portada, el blog, la tienda, el carrito, el pago, la cuenta o una página de gracias. También si tiene páginas hijas o traducciones, si la dirección nueva está ocupada o si otras redirecciones acaban en la antigua. Tope de 20 páginas por trabajo.

## Tres preguntas
1. ¿Cumple el objetivo? Sí: quita un trabajo técnico y un olvido.
2. ¿Qué coste oculto tiene? Cada mudanza deja una redirección para siempre. Tope de 20 páginas por trabajo.
3. ¿Hay algo que ya tenemos? Las piezas sí, pero sueltas no bastan: hace falta una operación nueva en el plugin.

## Sin verificar
- Si la caché de la web sirve la dirección antigua sin pasar por la redirección.
- Qué hacen Elementor y Divi con enlaces guardados por identificador.
- Si cambia la dirección de las versiones en otros idiomas.

## Auditoría (Fable 5.2, 1 ene 2027)
Seguir con cambios, todos recogidos arriba. Lo que tumbó la primera propuesta:
- Un corte de red entre las dos peticiones dejaba la dirección antigua en error.
- Si un plugin de SEO crea su propia redirección, la nuestra falla y se repone la dirección, pero la ajena se queda: la página viva lleva a un error.
- Los enlaces corregidos en otro trabajo no volvían al deshacer.

Lo que hacen Yoast, Rank Math y Redirection al cambiar una dirección está dicho de memoria: hay que probarlo en los contenedores.
