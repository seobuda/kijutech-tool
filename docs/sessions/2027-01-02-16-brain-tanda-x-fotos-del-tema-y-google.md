# Fotos que pone el tema, páginas fuera de Google y avisos de mantenimiento
**Fecha:** 2027-01-02  
**Rama:** feature/marca-x-siguiente  
**Commit:** 019a665d

Encargo BRAIN-MARCA. Sale de la tanda W (`7f1bcc6d`), que espera la revisión de diseño. Base de publicación: la que esté en producción.

## Qué se construyó
- `lib/web/habilidades/accesibilidad/nombres/`: pone al logotipo el nombre de la web, en la biblioteca de WordPress, si es una foto que lleva a la portada y no tiene texto. Vale en toda la web y se deshace.
- `lib/web/habilidades/accesibilidad/alt/`: describe también la foto principal del artículo, que pone el tema y no está en el texto. Hasta tres por página; ni logos, ni miniaturas de otros artículos, ni cabecera o pie.
- `lib/web/habilidades/comun/vista.ts` (`fotosMudas`) y `lib/web/diagnostico/reglas.ts`: la miniatura que repite el enlace del título, y que el teclado se salta, ya no cuenta como botón sin nombre.
- `lib/seo/indexacion/rules.ts`: los 21 días de espera se cuentan desde que se publicó la página o desde la última visita de Google.
- `lib/web/diagnostico/`: avisos `web.tienda_cerrada` (WooCommerce en «Próximamente»; lo que tapa el cartel no se da por arreglado) y `web.php_antiguo` (PHP sin arreglos, con 90 días de margen).
- `lib/web/habilidades/conversion/llamada/`: nunca dos llamadas de Brain en la misma página.
- Retoques: el botón de Brain cuenta las mismas páginas que la tarea; asunto y mensaje se copian por separado; «Sí, cogerlo» en singular.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **El logotipo lleva el nombre de la web**, no «Ir al inicio»: es lo que dice la imagen. Sale de `og:site_name`; si la página no lo trae, queda a mano.
- **El PHP se juzga con las fechas de php.net**, leídas hoy. La 8.2 ya no sale entre las versiones con soporte y php.net aún no le pone fecha de fin: uso el 31 dic 2026, como la 8.1 un año antes.
- Los avisos nuevos van a «Revisar el mantenimiento de la web», que es de una persona.

## Visto en real
- **decoranwo.com:** la tarea de accesibilidad acabó entera a mano (12 páginas). De los seis enlaces sin nombre de la portada, cinco eran miniaturas repetidas y uno el logotipo. Con el código nuevo, leyendo la misma portada, queda uno.
- **muynoni.com:** primera consulta a Google por página. De 30, están 13 y faltan 17, sin ningún aviso porque la espera empezaba ese día.
- **muynoni.com:** escribir el texto de una foto en la biblioteca se ve en el artículo. Probado a mano y dejado como estaba.

## Pruebas
- Relacionadas: habilidades y trabajos (630), SEO (1.280) y diagnóstico (366), tipos sin errores.
- La batería completa y la revisión se anotan en el registro de Brain.
- Construyó Opus 5.6. Revisión de código y de diseño: pendientes al escribir esto.

## Qué verificar manualmente
- En decoranwo.com: «Quitar barreras de accesibilidad» → Brain pone el texto del logotipo y la tarea se cierra.
- En muynoni.com: describir la foto principal de Radiofrecuencia corporal.
- En muynoni.com: «Comprobar ahora» en páginas de Google → salen avisos de artículos antiguos.

## Pendientes detectados
- Un blog con muchas páginas fuera de Google puede abrir trabajo para cientos. Los topes de siempre (40 por propuesta) lo reparten. Falta decidir cuáles conviene retirar en vez de ampliar.
- La foto de fondo o sin el número de la biblioteca en la página sigue a mano.
- Esperan la auditoría del protocolo: fotos sin describir en el rastreo, imágenes rotas, seguridad de plugins, rendimiento, cabecera de categorías y horas de Brain.
