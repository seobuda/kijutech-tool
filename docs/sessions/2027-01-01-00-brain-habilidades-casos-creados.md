# Brain por habilidades: probar creando los casos
**Fecha:** 2027-01-01  
**Rama:** feature/habilidades-pruebas-2  
**Commit:** el anterior a este documento en la rama

## Qué se construyó
- `lib/web/habilidades/**/habilidad.ts`: 14 habilidades pasan de «en prueba» a «probada» tras hacerlas, mirarlas y deshacerlas en una web real.
- `lib/web/runs/motor.ts`: si alguien tiene la página abierta en WordPress, el aviso lo dice y explica cómo seguir.
- `lib/core/anclas.ts`: «esto» y «este enlace» también cuentan como textos que no dicen nada.
- `tests/web-hab-en-prueba.test.ts`, `docs/web/habilidades/ESTADO.md`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- «Reseñas en la web» funciona, pero sigue en prueba: no hay de dónde sacarlas y queda una duda legal.
- No se instaló WooCommerce en las webs de la agencia: se pregunta a Enric.

## Qué verificar manualmente
Las tres primeras veces de cada habilidad en un cliente se aprueban antes de publicar.

## Pendientes detectados
- Textos de enlace: reescribir la frase entera cuando dice «pulsa aquí».
- Tienda, sin probar. Teléfonos en cabecera y pie, sin probar en real. Datos de un negocio con local, sin probar en real.
- Search Console: solo se inspeccionan 8 páginas por pasada y no se distingue el motivo.

Mapa Visual: sin procesos nuevos.
