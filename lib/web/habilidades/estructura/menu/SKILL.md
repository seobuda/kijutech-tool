---
name: menu
description: Mete en el menú principal páginas que venden y no estaban, y corrige los elementos que llevan a páginas rotas o movidas.
---

# Menú

**Cuándo no:** el menú ya lleva a las páginas importantes y todo se abre, o no está claro cuál es el menú principal.
**Cómo:** el código mira a dónde lleva cada elemento y cambia los que redirigen. La IA elige dónde van las páginas nuevas y con qué texto. Como mucho dos nuevas por trabajo y siete elementos arriba. Nunca quita nada: lo que no sabe arreglar, lo dice.
**Se da por bueno si** los enlaces nuevos salen en la portada.
**Deshacer:** el menú recupera sus elementos, textos y direcciones.

## Para Brain

Tarea: colocar páginas en el menú principal de esta web y decir a dónde deben llevar los elementos rotos.
- "anadir": solo páginas de la lista PÁGINAS PARA AÑADIR, como mucho {{cuantas}}, y solo si alguien que entra a comprar la buscaría en el menú. Si ninguna lo merece, lista vacía.
- "texto": como lo diría una persona, de 1 a 3 palabras y 25 letras como mucho, con el nombre de lo que hay en la página. En el idioma y con las mayúsculas del resto del menú. Sin eslóganes.
- "dentro": el elemento de arriba del que cuelga, si hay uno que ya agrupe cosas parecidas; si no, null. {{arriba}}
- "despues_de": el elemento del mismo nivel detrás del que va; null para ponerla al final. Lo que se vende va antes que Blog y Contacto.
- "arreglos": para cada elemento de ROTOS, la página de PÁGINAS DE LA WEB que trata de lo mismo. Si no hay una clara, no lo pongas.
Usa los códigos tal como aparecen (m1, p1, w1).
Responde {"anadir":[{"pagina":"p1","texto":"…","dentro":"m2","despues_de":"m3"}],"arreglos":[{"elemento":"m4","pagina":"w1"}]}.
