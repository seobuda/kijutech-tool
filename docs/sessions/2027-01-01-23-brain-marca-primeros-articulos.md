# Brain lleva una marca: los primeros artículos
**Fecha:** 2027-01-01  
**Rama:** feature/marca-g-primer-articulo  
**Commit:** 20cbe5c5d6bbf40b906aca725ffb3c52c7fbeb4d

## Qué se construyó
Encargo BRAIN-MARCA, base `9abcd21a` (en producción desde el 1 ene). Construye Opus 5.6.

- `lib/seo/articulos/rules.ts` (`paginasAfines`) y `articulos.ts`: un artículo enlaza con hasta cuatro páginas que tratan algo cercano, aunque no haya pilares.
- `lib/agentes/integrations.ts` (`serpPorCola`): si una búsqueda en vivo no acaba en 90 segundos, se pide por la cola y se espera hasta dos minutos y medio.
- `lib/seo/contenido/briefs.ts`: se quita el segundo intento en vivo, que también caducaba.
- `lib/seo/estrategia/ciclos.ts` y `estrategia/trabajo.ts`: una redacción cortada por un reinicio avisa a los 15 minutos.
- `tareas/adelantar.tsx`: singular cuando se coge un solo artículo.
- Mapa Visual, ESTADO y SEGUIMIENTO al día. La comprobación del mapa pasó.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Afines con código, no con IA ni embeddings.** Basta con comparar títulos. Cada palabra pesa según en cuántas páginas sale: en una web de decoración «decorar» no une nada.
- **Cola en lugar de otro intento en vivo.** El guion de «maceteros exterior» falló con dos intentos de 120 segundos seguidos.

## Pruebas en real (MuyNoni y DecoranWo, haciendo de Jesús)
- DecoranWo, tres artículos cogidos a la vez: dos escritos, controlados y con su tarea en menos de seis minutos. El tercero falló por la búsqueda lenta; de ahí la cola.
- Textos leídos enteros: responden en la primera frase, sin datos inventados, sin marcas por rellenar y sin pedir contacto. No llevaban enlaces; de ahí las páginas afines.
- MuyNoni: los temas médicos quedan apartados. Competencia con las revistas de verdad (Lecturas, Clara) y tres confirmadas.
- MuyNoni: al quitar dos temas de la propuesta, Brain los sustituyó por otros dos. Estrategia aprobada y piloto encendido.

## Qué verificar manualmente
- SEO → proyecto → Artículos → un artículo → «Rehacer los enlaces»: salen páginas de la web con un tema cercano.

## Pendientes detectados
- Publicar los dos artículos de DecoranWo con sus enlaces y comprobarlos en la web.
- Pedir otra vez los guiones de «maceteros exterior» y «habitacion infantil»: su hueco se saltó.
- Detectar textos cortados en móvil: sin clave, Google no da cuota para probarlo fuera de Brain.
- Sin proveedor de imágenes: los artículos van sin ellas.
- Revisión: pendiente sobre el commit de arriba.
