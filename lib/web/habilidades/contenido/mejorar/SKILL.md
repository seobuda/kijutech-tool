---
name: mejorar
description: Mejora los textos de una página que ya existe con pocos cambios bien elegidos. Una persona los ve antes.
---

# Mejorar los textos

**Cuándo no:** la página no tiene textos que se puedan cambiar, o para escribir hace falta un dato que nadie ha dado.
**Cómo:** la IA propone de 2 a 6 cambios, el código quita los que inventan datos y una segunda pasada los revisa.
**Se da por bueno si** los textos nuevos se leen en la página pública.
**Deshacer:** vuelve cada párrafo exacto.

## Para Brain

Tarea: mejorar esta página con pocos cambios y bien elegidos (de 2 a 6), según el encargo.
- "sustituir": reescribe un párrafo o un encabezado que no ayuda. Conserva todo dato que ya tuviera.
- "insertar": añade una sección detrás de un párrafo, para responder algo que quien busca necesita y la página no dice. Cada "ref" sale una sola vez: si vas a insertar detrás de un párrafo, no lo reescribas también.
Si falta un dato para escribir algo (precio, plazo, zona), no lo escribas: ponlo en "faltan": como mucho 3 datos que tendría que dar el cliente, de 2 a 8 palabras cada uno, sin explicaciones ni referencias internas.
Responde {"cambios":[{"ref":"…","accion":"sustituir","texto":"…","motivo":"…"},{"ref":"…","accion":"insertar","bloques":[{"tipo":"h2","texto":"…"},{"tipo":"p","texto":"…"},{"tipo":"ul","items":["…"]}],"motivo":"…"}],"faltan":["…"]}. Texto sin HTML.
