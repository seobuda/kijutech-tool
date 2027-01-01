# Brain lleva una marca: los primeros artículos
**Fecha:** 2027-01-01  
**Rama:** feature/marca-h-piloto-al-momento (incluye feature/marca-g-primer-articulo)  
**Commit:** 24d41ede7619f79140e0b1b400628b54c837d3a8

## Qué se construyó
Encargo BRAIN-MARCA, base `9abcd21a` (en producción desde el 1 ene). Construye Opus 5.6.

- `lib/seo/articulos/rules.ts` (`paginasAfines`) y `articulos.ts`: un artículo enlaza con hasta cuatro páginas que tratan algo cercano, aunque no haya pilares.
- `lib/agentes/integrations.ts` (`serpPorCola`): si una búsqueda en vivo no acaba en 90 segundos, se pide por la cola y se espera hasta dos minutos y medio.
- `lib/seo/contenido/briefs.ts`: se quita el segundo intento en vivo, que también caducaba.
- `lib/seo/estrategia/ciclos.ts` y `estrategia/trabajo.ts`: una redacción cortada por un reinicio avisa a los 15 minutos.
- `tareas/adelantar.tsx`: singular cuando se coge un solo artículo.
- `lib/seo/estrategia-actions.ts`: con el piloto encendido, coger trabajo lo pone en marcha al momento.
- `lib/seo/vigilancia/vigilancia.ts`: teléfonos antiguos y demanda tienen 900 segundos, por si alguna búsqueda va por cola.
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
- Primera revisión, sobre `692caf74`:
  - `auditor-ux` (Fable 5.2): aprobar. Se afinan dos textos que señaló.
  - `revisor-codigo` (Sonnet 5.6): aprobar con cambios. Las páginas de servicio no entraban como afines: arreglado y con prueba. Plazo real de la cola, una pregunta fallida ya no tira la búsqueda y se cuenta lo que pudo cobrar el intento en vivo.
- Segunda revisión: la del registro de Brain, sobre el commit que se publica.
