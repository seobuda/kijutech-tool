# Google Ads v2 en producción y tres textos corregidos
**Fecha:** 2026-12-24  
**Rama:** fix/ads-v2-textos-cifras  
**Commit:** 23fd7882 (versión desplegada; los arreglos van en el mismo commit que este documento)

## Qué se construyó

- Despliegue de `23fd7882` con `--migrate`, autorizado y registrado por Enric. Copia previa, 16 de 16 pruebas en producción, web 200.
- Recorrido de producción con la sesión de Enric, a petición suya y solo mirando: 11 pantallas de agencia, 319 de cuenta (29 cuentas) y los enlaces que salen de ellas. Ninguna falla.
- `lib/ads/cuenta-v2.ts`: las tasas decían «igual que antes» aunque cambiaran (de 6,4 a 3,8), porque se comparaban en tanto por uno con un margen fijo de 0,05. Ahora «igual» significa que se lee la misma cifra. Las cifras y la lectura eran correctas.
- Medición, Revisión quincenal y Resumen: con la medición rota, el motivo salía de una nota sobre otras acciones («sin datos para afirmar»). Ahora manda la tarea, y sin ella dice «puede haber un fallo». Igual en Cartera y en el guion antiguo.
- Resumen: el color de cada cifra usa el mismo criterio de «igual» que su texto.
- `lib/ads/revision-v2.ts`: la nota de medición se pegaba a la frase siguiente.
- Pruebas de los tres casos.

## Migraciones aplicadas
En producción, `0123_ads_account_type.sql` (SQL completo en la sesión del 23 dic). Los arreglos no llevan ninguna.

## Decisiones técnicas tomadas en auto mode
Ninguna. El Mapa Visual no cambia: no hay procesos nuevos.

## Qué verificar manualmente
En una cuenta, «Por qué cambian»: cada tarjeta dice ▲ o ▼ y la cifra de antes.

## Pendientes detectados
- Enric no tiene clientes con tienda y contactos a la vez: el objetivo compartido queda como mejora sin prisa.
- DataForSEO sigue sin saldo (Enric).
- Los de la sesión del 23 dic.
