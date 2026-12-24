# Retoques de la columna única
**Fecha:** 2026-12-24  
**Rama:** fix/columna-pendientes-menores (base `8a65cbe1`, en producción)  
**Commit:** `a22355705c902d4c35679aa51942667ee251775f`

Encargo COLUMNA-UNICA, segunda parte: Enric pide borrar la letra Inter y corregir los pendientes menores. Construye Opus 5.6.

## Qué se construyó
- `public/fonts/inter/`: borrada (877 KB, sin uso).
- `lib/ads/hoy-cartera.ts` (`avisoSinAyer`): en Mi día y Medición el aviso ya no repite hasta qué día hay datos. Con más de un día de retraso, el título es «Faltan datos por descargar.» Si solo hay cuentas por detrás, Medición no pinta aviso: ya lo dice la línea de arriba
- `_navigation/account-tabs.tsx` y `view-tabs.tsx`: pestañas de cuenta más juntas por debajo de 1.536 px y flechas para el ratón cuando no caben, fuera de la fila y desactivadas al llegar al final. No entran en el orden del teclado: las pestañas ya se recorren una a una, y la enfocada se ve siempre entera.
- `architecture-map-client.tsx`: rótulos y botón de detalle del Mapa con el gris común, sin rebajar.
- `scripts/deploy.sh`: `public` entra en las carpetas donde el despliegue borra del servidor lo que ya no está en `main`; sin esto, la letra seguiría en producción.
- `docs/ESTADO.md` y `docs/SEGUIMIENTO.md`: la columna única figura como publicada, con las siete excepciones aceptadas por Enric.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Flechas en lugar de un menú «Más»: no esconden ningún apartado y no añaden un paso.
- No se juntan más las pestañas: a menos distancia, «Por qué cambia» y «Campañas» se leerían seguidas.

## Comprobaciones
Compilado y servido en local con datos inventados. Con once pestañas caben desde 1.366 px; a 1.280 «Integraciones» (solo administración) queda cortada 31 px y sale la flecha, que a 800 px lleva hasta el final. Sin desbordamiento de página de 1.440 a 375 px. Pruebas afectadas: 158 bien.
La undécima pestaña se añadió en el navegador al medir: las cuentas inventadas tienen diez.

## Qué verificar manualmente
Una cuenta real en un portátil: se ven las pestañas, o una flecha si alguna no cabe.

## Pendientes detectados
- Contenedores de 1.240 y 1.400 px mezclados en Ads.
- Tarjetas de agentes apagados con poco contraste (2,5:1), a propósito.
- Club Pilates sin conversiones: lo lleva Enric por el aviso de cookies; aquí no se toca.
