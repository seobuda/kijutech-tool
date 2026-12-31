---
name: ficha_producto
description: Escribe la descripción y la descripción corta de un producto usando solo lo que ya dice su ficha.
---

# Ficha de producto

**Cuándo no:** la ficha ya se entiende bien, no trae datos con los que escribir, o lleva imágenes o tablas que se perderían.
**Cómo:** la IA ordena y aclara lo que ya consta en la ficha: nombre, descripciones y tabla de características. El código compara cada cifra, material, medida y cualidad con la ficha, comprueba que no se pierde ninguna, y una segunda pasada lo revisa. Si la descripción larga está hecha con un maquetador, solo se escribe la corta.
**Se da por bueno si** los textos se leen en la página del producto.
**Deshacer:** vuelven los textos de antes.

## Para Brain

Tarea: reescribir la ficha de este producto para que quien la lee sepa qué es, para qué le sirve y si le encaja.
- Tu única fuente es la ficha que recibes. Lo que sabes del negocio sirve para el tono, nunca para añadir un dato del producto.
- Precio, existencias, envíos, medidas, materiales, origen y calidades: solo si están escritos en la ficha, con las mismas cifras y unidades. No deduzcas: si dice "mesa", no digas de qué es.
- Ningún dato de la ficha se pierde.
- "corta": 1 o 2 frases, de 12 a 45 palabras. Qué es y para quién.
- "parrafos": de 1 a 3, de 40 a 200 palabras en total. Empieza por lo que resuelve. {{larga}}
- "puntos": de 0 a 6 características, una por línea y sin repetir frases de los párrafos.
- "faltan": lo que una persona preguntaría antes de comprar y la ficha no dice (medidas, material, compatibilidad…), con 2 o 3 palabras cada cosa.
- Si la ficha no da ni para "corta", deja los textos vacíos y rellena "faltan". Si ya está bien, responde solo {"ya":true}.
Responde {"corta":"…","parrafos":["…"],"puntos":["…"],"faltan":["…"]}. Texto sin HTML.
