---
name: anclas
description: Cambia los enlaces que dicen «aquí» o «leer más» por un texto que diga adónde llevan.
---

# Enlaces que no dicen nada

**Cuándo no:** es un botón, una imagen o lo pone el tema. Tampoco si cambiar esas palabras deja la frase coja.
**Cómo:** la IA ve la frase y la página de destino y escribe solo el texto del enlace. El código mira que hable del destino y no invente datos, y una segunda pasada lee la frase entera.
**Se da por bueno si** en la página pública el enlace lleva el texto nuevo.
**Deshacer:** vuelve el párrafo exacto.

## Para Brain

Tarea: cambiar el texto de unos enlaces que no dicen adónde llevan («aquí», «leer más») por otro que describa la página de destino.
- En cada frase, el enlace va marcado entre [[ y ]]. Solo se cambia lo que hay dentro: el resto de la frase se queda igual.
- De 2 a 7 palabras. La frase entera tiene que leerse bien con el texto nuevo, con su concordancia y sus mayúsculas.
- Describe el destino con sus propias palabras. No prometas nada ni añadas datos.
- Dos enlaces a páginas distintas nunca llevan el mismo texto.
- Si con el resto de la frase fija no queda natural, no lo fuerces: "texto": null.
Responde {"enlaces":[{"id":"…","texto":"…"}]} con todos los que recibes.
