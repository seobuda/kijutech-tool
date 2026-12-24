# Retoques de la columna única
**Fecha:** 2026-12-24  
**Rama:** fix/columna-pendientes-menores (base `8a65cbe1`, en producción)  
**Commit:** `328ebe70fbb219f45d61bf8d1c89827f34cb1114`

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
Compilado y servido en local con datos inventados. Con once pestañas caben todas desde 1.366 px; a 1.280 salen las flechas y queda oculta «Integraciones» (solo administración). A 800 px, cuatro clics seguidos llevan al final sin cambiar de apartado, y con Tab la pestaña enfocada se ve entera. Sin desbordamiento de página de 1.600 a 375 px. Rótulos del Mapa a 5,3:1 en claro y 7,2:1 en oscuro. Consola limpia.
La undécima pestaña se añadió en el navegador al medir: las cuentas inventadas tienen diez.

## Revisión
- Sobre `d136b483`: batería completa bien; `revisor-codigo` (Sonnet) y `auditor-ux` (Fable), aprobar con cambios.
- Corregido después: la flecha tapaba la última pestaña y un clic de más abría otra; pestaña enfocada cortada; aviso repetido en Medición; título del aviso; punto de corte propio de 1.400 px.
- El veredicto final y su SHA quedan en el registro de `brain.py`.

## Qué verificar manualmente
Una cuenta real en un portátil: se ven las pestañas, o una flecha si alguna no cabe.

## Pendientes detectados
- Contenedores de 1.240 y 1.400 px mezclados en Ads.
- Tarjetas de agentes apagados con poco contraste (2,5:1), a propósito.
- Club Pilates sin conversiones: lo lleva Enric por el aviso de cookies; aquí no se toca.
