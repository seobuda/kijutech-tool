# Plugin 2.2: portada, tablas y leer el catálogo

Propuesta del 1 ene 2027 (Opus 5.6). Encargo BRAIN-MARCA. Una sola versión del plugin para no pedir dos actualizaciones por web.

## Decisión final, tras la auditoría (Fable 5.2)
La propuesta de abajo partía de dos datos falsos: el plugin **ya** sube imágenes (`imagen.subir`) y **ya** lista la biblioteca con sus usos. Queda así:
1. Solo una operación nueva, `portada.poner {medio_id | null, hash}`, para entradas y páginas. Nunca productos: ahí es la foto principal.
2. `leer` devuelve `portada {id, url, ancho, alto, alt, hash}`. Ese hash se compara al publicar, aparte de la huella general, para no invalidar los borradores ya hechos.
3. Candidatas por la ruta firmada de medios, a la que se añade búsqueda, título y nombre de archivo. La API pública no sabe si una foto ya es portada.
4. Poner o quitar portada borra la caché de usos.
5. Primero, la imagen que ya genera la máquina de artículos, cuando Enric elija proveedor. La biblioteca, segunda.
6. `portada` **no** va en `contenido.crear`: cambiarla daría otra clave y un segundo borrador.
7. Tablas: también en el editor clásico; mirar el desborde en móvil.
8. El catálogo sale de aquí y pasa su propio protocolo.

**Construido el 1 ene 2027** (rama `feature/marca-l-portada`). Falta la imagen generada: espera a que Enric elija proveedor. El permiso va en el grupo «Imágenes», que cada web enciende en sus ajustes.

Pruebas imprescindibles: repetir con la misma clave, hash cambiado, producto rechazado, medio que no es imagen o está en la papelera, deshacer hasta «ninguna», deshacer una subida que ya es portada, y una web con el plugin 2.1.

---

## El problema, visto en real
1. **Portada.** Brain publica el artículo sin imagen destacada. En decoranwo.com (Elementor) la cabecera queda como un bloque negro a toda pantalla. La persona tiene que entrar en WordPress, que es lo que se quería evitar.
2. **Tablas.** El plugin no tiene bloque de tabla: Brain las pasa a lista. No se pierde texto, pero una comparativa se lee peor y Google la aprovecha menos.
3. **Catálogo.** Sin leer los productos no hay auditor de tienda ([plan de la tienda](PLAN-TANDA-F-TIENDA.md)).

## Tres puntos de vista
- **Editor de la web:** quiere ver la portada propuesta antes de publicar y poder cambiarla desde Brain. No quiere la misma foto en dos artículos.
- **SEO:** imagen de 1.200 px de ancho o más (Discover), con texto alternativo y sin repetir. Una foto que no tiene que ver es peor que ninguna.
- **Seguridad y mantenimiento:** el plugin no descarga nada de fuera ni acepta archivos. Solo apunta a un medio que ya existe. Todo se deshace.

## Alternativas para la portada
| Opción | Coste | Por qué sí o no |
|---|---|---|
| No hacer nada | 0 | Un paso a mano en cada artículo y web; el bloque negro si se olvida |
| Elegir de la biblioteca de la web | 0 | Fotos propias y con derechos. Falla si no hay ninguna parecida: entonces la pone la persona |
| Generarla con IA | ~0,04 $ | Falta que Enric elija proveedor y clave. Hay que subir archivos: más permisos para el plugin |
| Banco de imágenes | 0 | Cuenta, licencia y fotos que usan mil webs |

**Hipótesis:** biblioteca ahora, con la pieza preparada para la generada cuando haya proveedor.

## Cómo sería
**Plugin**
- `contenido.crear` admite `portada` (id de un medio). Comprueba que es una imagen y la pone antes de dar por bueno el borrador.
- Operación `portada.poner {medio_id | null, hash}` sobre una entrada o página. Guarda la anterior y se deshace. `leer` devuelve `portada {id, url, ancho, alto, alt, hash}`.
- Bloque `tabla {cabecera?, filas}` en `contenido.crear` y `texto.insertar`, para Gutenberg. En Elementor y Divi sigue siendo lista.
- `POST /catalogo`, tal como está en el plan de la tienda.
- Capacidades nuevas en `/sitio`. Una web con el plugin 2.1 sigue funcionando igual que hoy.

**Brain**
- Candidatas: API pública de medios de WordPress, buscando por las palabras de la búsqueda del artículo. Se puntúa por coincidencia en nombre de archivo, título y texto alternativo. Fuera: menos de 1.200 px de ancho, verticales, logos y las que ya son portada de otra entrada.
- En la ficha del artículo, junto a «Publicar en la web»: la foto propuesta, «Cambiar» (hasta seis candidatas) y «Sin portada». Nada se publica sin que la persona la vea.
- Si no hay candidata: se dice, y se enlaza a WordPress.

## Tres preguntas a la hipótesis
1. ¿Cumple el objetivo final? En parte: en webs con pocas fotos propias seguirá faltando. La generada lo completa.
2. ¿Qué coste oculto tiene? La búsqueda por nombre de archivo falla con «IMG_2034.jpg». Se podría mirar la imagen con IA (~0,005 $ por foto), pero no en esta versión.
3. ¿Hay algo que ya tenemos? `uploadWordPressMedia` existe, apagado y con la conexión antigua por contraseña. No sirve para webs con el plugin.

## Sin verificar
- Que la API pública de medios esté abierta en las webs de clientes. En las dos de prueba lo está.
- Cómo pinta cada tema la portada.
- Nombres de los ajustes de «Próximamente» en WooCommerce.
