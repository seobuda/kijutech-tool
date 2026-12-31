# Brain: treinta habilidades nuevas y el diagnóstico semanal
**Fecha:** 2026-12-31  
**Rama:** feature/habilidades-base  
**Commit:** a1734c9d

## Qué se construyó
- **Habilidades nuevas** en `lib/web/habilidades/`, todas `en_prueba` (solo trabajan en webs marcadas como de pruebas) y con visto bueno previo:
  - Técnicas y enlaces: `cadenas`, `canonical`, `indexacion`, `soft404`, `recuperar`, `salientes`, `anclas`.
  - Contenido: `unir`, `respuesta`, `pagina_servicio`, `pagina_zona`, `aterrizaje`. Las páginas nuevas se quedan en borrador.
  - Datos para Google: `negocio`, `servicio`, `producto`.
  - Contacto y marca: `telefono`, `llamada`, `contacto`, `pie`, `equipo_casos`, `bloque` (reseñas), `medir_contactos`.
  - Estructura y diseño: `menu`, `migas`, `hreflang`, `seccion`, `nombres`.
  - Velocidad, mantenimiento y tienda: `imagen_principal`, `imagenes`, `actualizar`, `categoria`, `ficha_producto`.
- `lib/web/diagnostico/`: mira cada web conectada una vez por semana, sin IA. Encuentra 22 fallos que nadie miraba.
- `lib/seo/tareas/{web-brain,paginas-brain}.ts`: de cada fallo al encargo de su habilidad.
- `lib/web/runs/borrador.ts`: crear una página en varias peticiones sin dejarla a medias.
- `webs/trabajos/[id]`: «Crear el borrador» en vez de «Publicar» y nombres claros en cada fila.
- `tests/web-hab-*.test.ts` y `tests/web-diagnostico*.test.ts`: cada habilidad con su acierto, cuándo no actúa, edición ajena y deshacer.
- Mapa Visual actualizado; la comprobación pasa.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Todo nace apagado para clientes.** Lo bloquea el servidor. Se enciende habilidad a habilidad cuando supere su prueba en una web real.
- **La aplicación se publica antes que el plugin.** Si el plugin de una web no sabe hacer algo, Brain lo dice y no empieza.
- **Las tareas de contacto, avisos legales, pie o mantenimiento ya no prometen clics.** Mejoran la web, no la posición en Google.
- **Esfuerzo medio o alto:** comparados en 13 habilidades; los dos aprueban todos los casos. Alto en textos largos, medio en lo demás.
- **Dos ajustes del examen los decidió el revisor**, que es otro modelo, no quien construye: un caso de `unir` y qué mira el corrector en `pagina_zona`.
- **Hallazgos de la revisión, corregidos:** `unir` no comprobaba que la página que se queda se abriera; los ensayos gastaban el estreno; un borrador cortado podía perderse; el diagnóstico daba por arreglado lo que no había mirado y se paraba si se borraban varias páginas; el menú salía roto por un teléfono en la cabecera; elegir otra llamada cambiaba su destino; una imagen compartida fallaba en la segunda página; un reintento podía dejar dos idiomas a medias; y las webs cuya portada redirige a `/es/` se quedaban sin diagnóstico.

## Qué verificar manualmente
- Salud web de MuyNoni y DecoranWo: los fallos nuevos, tras la primera pasada del diagnóstico.
- Una tarea de «Página nueva»: «Que lo haga Brain» y ver que se queda en borrador en WordPress.

## Pendientes detectados
- ID: BRAIN-HABILIDADES. Base `761e8dea`. Construyó Opus 5.6; revisan Sonnet 5.6 (código) y Fable 5.2 (diseño). Veredictos y batería: ver el registro de control.
- **Sin probar en una web real:** ninguna de las habilidades nuevas. Es el siguiente paso, con el plugin 2.1.
- `recuperar` solo devuelve título y descripción: Brain no guarda el texto antiguo de las páginas.
- Lo que nadie encarga todavía está en `docs/web/habilidades/ESTADO.md`.
