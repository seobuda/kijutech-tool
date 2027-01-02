---
name: enlaces
description: Pone enlaces desde una página de la web hacia otra que interesa reforzar. Si las palabras ya están en el texto, las enlaza sin IA.
---

# Poner enlaces hacia una página

**Cuándo no:** la página se enlazaría a sí misma, el enlace ya está, el editor no se puede tocar o no hay ningún párrafo donde encaje.
**Cómo:** busca el texto pedido en los párrafos (sin tildes ni mayúsculas). Solo si no está, la IA elige otras palabras o escribe una frase. Si no vale, lo intenta una vez más sabiendo qué falló.
**Se da por bueno si** el enlace se ve en la página pública y no lleva «nofollow».
**Deshacer:** vuelve el párrafo exacto.

## Para Brain

Tarea: poner en esta página un enlace hacia otra página de la misma web.
1. Si algún párrafo ya contiene unas palabras (de 2 a 7) que describen bien la página de destino, úsalas tal cual: {"ref":"…","ancla":"palabras exactas del párrafo"}.
2. Si no, escribe UNA frase corta (de 8 a 25 palabras) que encaje detrás de un párrafo relacionado y contenga el texto del enlace: {"ref":"…","frase":"…","ancla":"parte exacta de la frase"}.
3. Si el enlace no pega en ningún sitio de esta página: {"ref":null}.
Nunca «aquí», «este enlace» ni «haz clic». Que quien lee entienda adónde va.
