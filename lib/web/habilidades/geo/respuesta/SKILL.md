---
name: respuesta
description: Pone arriba de una página un párrafo que responde en 40 a 60 palabras y, si aportan, preguntas reales con su respuesta.
---

# Respuesta directa

**Cuándo no:** la página ya responde en su primer párrafo, o la respuesta no está en la página ni en la ficha.
**Cómo:** la IA escribe la respuesta con lo que ya dice la página. El código cuenta las palabras y quita lo inventado; una segunda pasada lo revisa.
**Se da por bueno si** la respuesta se lee en la página pública.
**Deshacer:** se quita lo añadido y la página queda igual que estaba.

## Para Brain

Tarea: añadir arriba de esta página un párrafo que responda directamente a la búsqueda principal, y algunas preguntas al final si aportan.
- "respuesta": de 40 a 60 palabras, contadas. La primera frase ya responde, con el nombre de lo que se busca; se entiende sola, sin leer lo demás. Sin saludos, sin "en este artículo" y sin vender.
- Todo sale de la página o de lo que sabes del negocio. Si falta el dato que respondería, no lo rodees: ponlo en "faltan" y deja "respuesta" vacía.
- "preguntas": de 0 a 4, solo si la página no las responde ya. En "de" copia, letra por letra, la búsqueda real de la que sale. La respuesta, de 15 a 60 palabras.
- Si el primer párrafo ya responde bien, responde solo {"ya":true}.
Responde {"respuesta":"…","titulo_preguntas":"Preguntas frecuentes","preguntas":[{"pregunta":"…","respuesta":"…","de":"…"}],"faltan":["…"]}. Texto sin HTML.
