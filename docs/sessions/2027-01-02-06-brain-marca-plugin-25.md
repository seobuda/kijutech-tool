# Plugin 2.5.0: la coletilla de los títulos y la caché de las redirecciones
**Fecha:** 2027-01-02  
**Rama:** feature/marca-o-plugin-25  
**Commit:** 59eca344  

Encargo BRAIN-MARCA. Base: 0022a0bb. Construye Opus 5.6.

## Qué se construyó
- `kijutech-connector/includes/class-v25-plantillas.php`: operación `seo.plantilla`. Cambia el nombre de la web por una marca corta en la plantilla de título de un tipo de contenido, en Yoast o Rank Math. `/ajustes` devuelve las plantillas (`titulos`).
- `class-cache.php`, `class-v2-operar.php`: al crear o quitar una redirección se vacía la caché de esa dirección, con y sin barra final.
- `lib/web/habilidades/contenido/coletilla/`: habilidad nueva, en prueba. La tarea «Acortar la coletilla de los títulos» la hace Brain si la web tiene el plugin 2.5.0; si no, sale la guía a mano.
- `lib/seo/tareas/{ejecutor,web-brain,ejecucion}.ts`: la tarea pasa a Brain con la marca y las páginas del caso.
- `lib/web/runs/motor.ts`: si el cambio está hecho pero la caché enseña lo de antes, el trabajo lo dice.
- `lib/seo/plan/plan.ts`: el encargo de un trabajo que no da clics ya no promete medirlos.
- `lib/seo/autoridad/autoridad.ts`: la lista de huecos sale en el orden en que Brain la mira, las webs de España primero, y sin las que nunca se escriben.

## Probado
- Plugin: 1.286 comprobaciones ampliadas bien, 43 de ellas de la plantilla con Yoast y Rank Math.
- En producción, con la tanda N: la coletilla de MuyNoni sale como una sola tarea de 29 páginas. En DecoranWo, Brain encontró el artículo de una web que encaja y escribió el primer mensaje de enlace bueno. No se ha enviado.
- Revisión, primera vuelta sobre 00a8a050: Sonnet 5.6 y Fable 5.2, sin nada grave, con dos hallazgos medios. Los dos y los bajos principales se arreglaron en 59eca344.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Auditoría de Fable 5.2 del [plan de la coletilla](../web/habilidades/PLAN-COLETILLA-TITULOS.md): se cumplen sus condiciones. Para con varios idiomas o con dos plugins de SEO, al deshacer solo mira su clave, no admite `%` y las categorías no cambian.
- Si la portada es una página que usa la misma plantilla, la de las páginas no se toca: perdería palabras en el título que más pesa.
- Solo se cambian los tipos de contenido de las páginas con el problema, no todos.
- En WP Rocket y SiteGround, la limpieza de una sola dirección está sin comprobar. En LiteSpeed, W3 Total Cache y WP Super Cache, sus nombres se leyeron en el código publicado de cada plugin.

## Qué verificar manualmente
- MuyNoni → tarea «Acortar la coletilla de los títulos» → «Que lo haga Brain»: antes y después del título; al publicar, varias entradas acaban en «MuyNoni».
- Una redirección nueva se ve al momento sin vaciar la caché a mano.

## Pendientes detectados
- Probar la habilidad en muynoni.com antes de pasarla a probada.
- La guía a mano de la coletilla enseña todos los pasos de la descripción.
