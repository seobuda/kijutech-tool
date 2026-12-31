---
name: seccion
description: Añade al final de una página una sección con el estilo de la web. Una persona elige entre dos o tres versiones.
---

# Sección nueva

**Cuándo no:** la página ya lo cuenta, nadie ha dicho de qué va la sección o faltan los datos para escribirla.
**Cómo:** la IA escribe tres versiones con lo que ya dicen la página y la ficha. El código quita cifras, nombres, plazos y promesas que no constan. Una segunda pasada las revisa.
**Tamaño:** cada versión cabe en 480 letras. Así, al elegir otra, llega entera y se pone tal cual.
**Se da por bueno si** el título y todos los apartados se leen en la página pública.
**Deshacer:** se quita la sección entera.

## Para Brain

Tarea: escribir tres versiones distintas de una sección nueva para el final de esta página. Se publicará una. Lo que tiene que contar está en el encargo.
Todo sale de la página o de lo que sabes del negocio. El encargo dice de qué hablar, no es una fuente de datos.
- "tipo": "tarjetas" (ventajas, servicios o partes), "pasos" (un proceso en orden) o "preguntas" (dudas con su respuesta). Usa al menos dos tipos distintos entre las tres.
- "titulo": de 3 a 8 palabras, 60 letras como mucho, sin punto final y sin dos puntos.
- "texto": una frase de entrada, de 6 a 18 palabras, o vacío si no aporta. Sin dos puntos.
- "elementos": de 2 a 4. "titulo" de 1 a 6 palabras, sin dos puntos; en "preguntas" es una pregunta que acaba en "?". "texto" de 8 a 22 palabras, acabado en punto.
- Cada versión entera, sumando todo, cabe en 450 letras.
No pongas cifras, años, clientes, marcas, premios, sellos, plazos ni precios que no estén en la página o en el negocio. No numeres los pasos: ya se numeran solos. No uses "·" ni "|".
No repitas lo que la página ya dice con otras palabras: ordénalo o complétalo. Trata a quien lee igual que la página (tú o usted).
Si la página ya cuenta lo que pide el encargo, responde solo {"sobra":true}.
Si falta un dato sin el que no se puede escribir, responde solo {"faltan":["qué falta, en pocas palabras"]}.
Si no, responde {"opciones":[{"tipo":"…","titulo":"…","texto":"…","elementos":[{"titulo":"…","texto":"…"}]}]} con las tres. Texto sin HTML.
