# Kijutech Connector (plugin de WordPress)

Conecta una web WordPress con Brain: lee sus páginas y aplica cambios concretos, comprobados y reversibles. Contrato entre las dos
partes: `docs/web/PROTOCOLO-CONECTOR-2.md`. Diseño general: `docs/web/DISENO-EJECUCIONES.md`.

## Conectar una web
1. En Brain, la web → copiar el **código de conexión** (`kiju2_…`) y descargar el plugin.
2. En WordPress: Plugins → Añadir nuevo → Subir plugin → activar. Crea solo su propio usuario.
3. **Ajustes → Kijutech**: pegar el código. En Brain, «Probar conexión».

En esa pantalla también se pone en solo lectura, se apagan grupos de operaciones y se ven las últimas. Las webs que ya tenían clave y
secreto de la versión 1 siguen conectadas al actualizar; las de la 1 no se actualizan solas: hay que subir el zip una vez.

## Qué hace y qué no
- Rutas `kijutech/v2` (protocolo 2) y `kijutech/v1` (se conservan). Todas con HMAC-SHA256, ventana de 5 minutos y nonce de un uso.
- Edita textos, enlaces, encabezados e imágenes en el editor clásico, Gutenberg, Divi 4 y Elementor (siempre con `Document::save()`).
  Con Divi 5, solo metadatos, estado, campos, datos estructurados y redirecciones.
- Metadatos en Yoast, Rank Math, SEOPress o AIOSEO; sin ninguno, los pinta el conector. Redirecciones en Redirection, Rank Math o tabla propia.
- Cambia solo el trozo pedido, relee y compara. Si algo más cambió, lo repone. Cada cambio se deshace por separado.
- El usuario del conector no puede iniciar sesión, usar contraseñas de aplicación ni tiene permisos fuera de una petición firmada.
- Nunca ejecuta PHP ni SQL que lleguen en una petición, y nunca borra contenido (deshacer una creación la manda a la papelera).
- Tablas `{prefijo}kiju_peticiones`, `kiju_cambios`, `kiju_redirecciones` y `kiju_connector_log`. Purga: 180 días o 5.000 filas (las
  redirecciones no se purgan). Al desinstalar se conservan.
- En multisitio funciona web a web: cada una se conecta con su código.

## Publicar una versión
1. Subir la versión en `kijutech-connector.php` (cabecera y constante).
2. `KIJU_FIRMA=<archivo con la semilla> bash tools/empaquetar.sh` → `dist/kijutech-connector.zip` y `dist/version.json` firmado.
   La semilla (32 bytes en base64) **no se guarda en el repositorio ni en el servidor**. Firma con Ed25519 el texto
   `kijutech-connector|<version>|<sha256 en hex>`. Sin `KIJU_FIRMA` empaqueta sin firmar y ninguna web lo aceptará como actualización.
3. Brain sirve el zip en `https://brain.kijutech.com/api/conector/wordpress` y el manifiesto en la misma dirección con `?v=1`.

Cada web comprueba la firma con las claves públicas que lleva dentro, y rechaza versiones iguales o menores.

## Pruebas (WordPress local aislado, solo Docker)
```
bash tests/integracion/montar.sh                               # http://127.0.0.1:8099 (--limpio lo rehace)
python -I -X utf8 tests/integracion/prueba.py [grupo…]         # todas las operaciones en los cuatro editores
python -I -X utf8 tests/integracion/actualizacion.py           # paso de 1 a 2, actualización firmada, WordPress 6.4 y PHP 7.4
```
**Divi se simula** (`tests/integracion/mu-plugins/kiju-pruebas.php` pinta sus módulos): no tenemos licencia para la prueba. La primera web
con Divi de verdad se prueba antes en una página sin importancia. Sin WordPress: `php kijutech-connector/tests/vector.php` y `parity.php`.
