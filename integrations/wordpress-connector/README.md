# Kijutech Connector (plugin de WordPress)

Conector propio y mínimo para que la herramienta edite textos de páginas WordPress (Elementor, Divi 4 y 5, Gutenberg) sin
navegador. Diseño y decisión: `docs/web/DISENO-AGENTE-WEB.md`. Reglas de referencia en TypeScript: `lib/web/page-schema.ts`
y `lib/web/hmac.ts` (si cambias una regla, cámbiala en los dos sitios).

## Qué hace y qué no
- Rutas en lista blanca (`kijutech/v1`): `sitio`, `pagina/<id>/esquema`, `pagina/<id>/parche` (con `simular`),
  `pagina/<id>/copias`, `pagina/<id>/restaurar`, `cache/purgar`.
- Cada petición firmada con HMAC-SHA256 (método, ruta, hash del cuerpo, marca de tiempo; ventana de 5 min; nonce de un uso).
- Actúa como un usuario con el rol a medida «Kijutech Connector» (editar páginas y entradas; nada de publicar contenido nuevo,
  subir archivos, `unfiltered_html`, menús, ajustes, plugins ni usuarios). Si ese usuario fuera administrador, se niega.
- Elementor se guarda SIEMPRE con `Document::save()`; Divi y Gutenberg con `wp_update_post()`.
- Copia antes de cada parche (las 10 últimas) y restauración; purga de caché (Elementor, Divi, WP Rocket y otros si existen).
- Registro de operaciones en la tabla `{prefijo}kiju_connector_log`.
- Nunca ejecuta PHP ni SQL que lleguen en una petición. Modo «solo lectura» en sus ajustes.

## Instalar en una web (primero en una web propia de pruebas)
1. Comprimir la carpeta `kijutech-connector/` en un zip y subirla en Plugins → Añadir nuevo → Subir plugin. Activar.
2. Crear un usuario nuevo con el rol **Kijutech Connector** (y ningún otro).
3. En la herramienta: Clientes → Webs gestionadas → la web → «Generar clave del conector» (se enseña una sola vez).
4. En WordPress: Ajustes → Kijutech Connector: pegar la clave y el secreto y elegir el usuario. Guardar.
5. En la herramienta: «Probar conexión».

## Comprobación sin WordPress
`php -l` de cada archivo y `php tests/vector.php` (comprueba la firma con el mismo vector que las pruebas de TypeScript).
