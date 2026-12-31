# Brain por habilidades · por dónde vamos

Plan aprobado por Enric el 31 dic 2026: [PLAN.md](PLAN.md). Este archivo dice qué está hecho **de verdad**. Nada figura como
probado sin su prueba.

| Tanda | Qué lleva | Estado |
|---|---|---|
| 1 | Base: Opus 5.6 con esfuerzo por habilidad, segunda pasada, contexto completo, topes, notas de las personas, webs de prueba, copia previa y los 9 trabajos en su carpeta | `761e8dea`: batería 5.811 bien y 0 fallos, revisión de código y de diseño aprobadas. **En producción** (127 migraciones). MuyNoni y DecoranWo marcadas como webs de prueba; tope duro encendido en 150 $ al mes y 12 $ al día |
| 2 | Plugin 2.1: menús, plantillas, secciones, estilos, imágenes, medición, copias, actualizaciones | En curso |
| 3 | Habilidades técnicas y de enlaces: cadenas, canonical, indexación, soft 404, enlaces rotos a otras webs, textos de enlace y reforzar páginas | Construidas, con pruebas simuladas. Sin probar en una web real |
| 4 | Páginas nuevas (servicio, zona, campaña, respuesta), unir dos páginas y datos para Google | Construidas, con pruebas simuladas y examen de IA. Sin probar en una web real |
| 5 | Diagnóstico semanal de las webs conectadas: 22 fallos que nadie miraba, sin IA | Construido. Los 16 primeros, probados leyendo tres webs reales; los de menú, migas, contactos y tienda, solo con webs simuladas |
| 6 | Teléfono, llamada a la acción, imágenes, nombres de botones, pie, contacto y actualizaciones | Construidas, con pruebas simuladas. Sin probar en una web real |
| 7 | Menú, migas, medir contactos, idiomas, categorías y fichas de producto | Construidas, con pruebas simuladas y examen de IA donde piensan. Sin probar en una web real |
| 8 | Sección nueva con dos o tres versiones, reseñas en la web, equipo y trabajos hechos, y recuperar títulos perdidos | Construidas, con pruebas simuladas y examen de IA donde piensan. Sin probar en una web real |

## Lo que nadie encarga todavía
- **Reseñas en la web**: Brain no guarda reseñas y las condiciones de Google Places no dejan guardarlas. Hay que dárselas a mano. Enseñar solo las de 4 y 5 estrellas puede exigir explicar cómo se eligen: consultarlo antes de usarlo con un cliente.
- **Página de campaña**: falta que Google Ads mande qué se anuncia.
- **Sección nueva, equipo y trabajos hechos, respuesta directa y datos de producto o servicio**: funcionan si se piden; ningún fallo del diagnóstico las propone.
- **Idiomas**: hay que decir qué página corresponde a cuál.

## Examen con IA real (Opus 5.6)
Primera pasada, 31 dic 2026. Cada uno con el esfuerzo que tiene puesto.

| Habilidad | Casos bien | Gasto total | Por página, de media |
|---|---|---|---|
| Títulos y descripciones | 4 de 4 | 0,106 $ | 0,027 $ |
| Mejorar textos | 4 de 4 | 0,200 $ | 0,050 $ |
| Poner enlaces | 1 de 2, y 2 de 2 tras el arreglo | 0,014 $ | 0,004 $ |
| Mejorar textos de enlace | 5 de 5 | 0,047 $ | 0,009 $ |
| Respuesta directa | 4 de 4 | 0,059 $ | 0,015 $ |
| Unir dos páginas | 5 de 5 (*) | 0,038 $ | 0,009 $ |
| Página de servicio | 5 de 5 | 0,277 $ | 0,090 $ por página escrita |
| Página de zona | 4 de 4 (*) | 0,181 $ | 0,086 $ por página escrita |
| Página de campaña | 4 de 4 | 0,233 $ | 0,078 $ por página escrita |
| Llamada a la acción | 6 de 6 | 0,117 $ | 0,023 $ |
| Menú | 6 de 6 | 0,030 $ | 0,006 $ |
| Categoría de tienda | 6 de 6 | 0,126 $ | 0,025 $ |
| Ficha de producto | 6 de 6 | 0,105 $ | 0,021 $ |
| Sección nueva | 6 de 6 | 0,162 $ | 0,032 $ |
| Equipo y trabajos hechos | 3 de 5, y 5 de 5 tras el arreglo (**) | 0,048 $ | 0,012 $ |

(*) En la primera pasada, «unir» sacó 4 de 5 y «zona» 3 de 4. Lo decidió el revisor, que es otro modelo (Sonnet 5.6), no quien
construye. En «unir», el caso pedía ver una dirección que solo sale en la columna «antes». En «zona», el corrector leía como
publicado el dato que se enseña a la persona. Se cambió ese caso y el corrector, y se repitió el examen.

(**) Los nombres iban como rótulo y no como texto que se publica: quien revisa podía no fijarse. Se cambió la habilidad, no el caso.

El fallo de enlaces era del código: no veía que «baño» y «baños» son lo mismo. El caso y el listón no se tocaron.
Son pocos casos: sirven para ver fallos, no para dar un porcentaje de acierto.

## Esfuerzo medio o alto
31 dic 2026, los mismos casos con los dos esfuerzos. Todo lo medido aprueba con los dos; cambia poco el precio.

| Habilidad | Medio | Alto | Se queda en |
|---|---|---|---|
| Títulos y descripciones | 0,106 $ | 0,107 $ | medio |
| Enlaces | 0,007 $ | 0,007 $ | medio |
| Textos de enlace | 0,047 $ | 0,048 $ | medio |
| Menú | 0,030 $ | 0,029 $ | medio |
| Llamada a la acción | 0,117 $ | 0,114 $ | medio |
| Mejorar textos | 0,198 $ | 0,193 $ | alto |
| Respuesta directa | 0,052 $ y 0,059 $ (dos pasadas) | sin medir | medio |
| Unir dos páginas | 0,034 $ | 0,038 $ | alto |
| Página de servicio | 0,211 $ | 0,277 $ | alto |
| Página de zona | 0,152 $ | 0,181 $ | alto |
| Página de campaña | 0,188 $ | 0,233 $ | alto |
| Categoría de tienda | 0,102 $ | 0,126 $ | alto |
| Ficha de producto | 0,095 $ | 0,105 $ | alto |

Con tan pocos casos no se ve diferencia de calidad. Los textos siguen en alto porque la diferencia son céntimos y es lo que lee la gente.
