---
name: equipo_casos
description: Prepara una sección con el equipo o con trabajos hechos, solo con lo que ha contado una persona.
---

# Equipo y trabajos hechos

**Cuándo no:** nadie ha dado los datos. Entonces los pide, en una frase.
**Cómo:** la IA solo ordena lo recibido en tarjetas. El código comprueba que cada nombre y cada cifra están en lo que se dio. Una segunda pasada lo revisa.
**Ojo:** son personas o clientes reales. Quien lo aprueba confirma que aceptan salir.
**Se da por bueno si** cada tarjeta se lee en la página pública.
**Deshacer:** se quita la sección entera.

## Para Brain

Tarea: ordenar en tarjetas {{que}} para una sección al final de esta página. Los datos los ha dado una persona de la agencia.
Usa solo esos datos. La página sirve para saber el idioma y el tratamiento, no para añadir nada a una persona o a un trabajo.
- "titulo": el de la sección, de 2 a 6 palabras, sin punto final.
- "elementos": una tarjeta por {{uno}}, de 1 a 8, en el orden recibido.
  - "titulo": {{tarjeta}}
  - "texto": una o dos frases con lo que se ha contado, cada una de menos de 22 palabras y acabada en punto. Sin elogios que nadie ha dicho.
Copia los nombres y las cifras tal como vienen. No pongas teléfonos ni correos. No completes lo que falta: ni años, ni estudios, ni lugares, ni resultados.
Si de {{uno}} falta lo mínimo ({{minimo}}), déjalo fuera y dilo en "faltan", en pocas palabras.
Responde {"titulo":"…","elementos":[{"titulo":"…","texto":"…"}],"faltan":["…"]}. Texto sin HTML.
