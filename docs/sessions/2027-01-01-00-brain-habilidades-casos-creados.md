# Brain por habilidades: probar creando los casos
**Fecha:** 2027-01-01  
**Rama:** feature/habilidades-pruebas-2  
**Commit:** 19ce95a5 (habilidades); el arreglo de fechas va en el mismo commit que esta versión del documento

## Qué se construyó
- `lib/web/habilidades/**/habilidad.ts`: 14 habilidades pasan de «en prueba» a «probada» tras hacerlas, mirarlas y deshacerlas en una web real.
- `lib/web/runs/motor.ts`: si alguien tiene la página abierta en WordPress, el aviso lo dice y explica cómo seguir.
- `lib/core/anclas.ts`: «esto» y «este enlace» también cuentan como textos que no dicen nada.
- `lib/ads/plan-rules.ts`: «Oferta hasta el 31 de octubre» se compara con la fecha más cercana. Desde el 1 de enero no salía como caducada.
- `lib/ads/sim-plan.ts`, `tests/ads-reloj.ts` y tres pruebas de Ads y Rendimiento: ya no dependen del día en que se pasan (fallaban los días 1 a 3, y una al cambiar de año).
- `tests/web-hab-en-prueba.test.ts`, `docs/web/habilidades/ESTADO.md`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- «Reseñas en la web» funciona, pero sigue en prueba: no hay de dónde sacarlas y queda una duda legal.
- No se instaló WooCommerce en las webs de la agencia: se pregunta a Enric.

## Qué verificar manualmente
- Las tres primeras veces de cada habilidad se aprueban antes de publicar, sumando todos los clientes, no tres por cliente.
- Mirar a mano el primer negocio con local y el primer producto de una tienda: esos dos casos no se han probado en real.

## Pendientes detectados
- Textos de enlace: reescribir la frase entera cuando dice «pulsa aquí».
- Tienda, sin probar. Teléfonos en cabecera y pie, sin probar en real. Datos de un negocio con local, sin probar en real.
- Search Console: solo se inspeccionan 8 páginas por pasada y no se distingue el motivo.

Mapa Visual: sin procesos nuevos.
