# Ads: madrugada sin vacío, reparto del cupo, tipo de cuenta y errores del panel
**Fecha:** 2026-12-24
**Rama:** fix/ads-24dic (une fix/ads-24dic-datos, -permisos y -tipo)
**Commit:** 45c61335 (unión de las tres ramas; los arreglos posteriores de la revisión van en la misma rama)

Construyen tres agentes Opus 5.6 en paralelo (regla de Enric del 24 dic: 3 agentes hasta que diga lo contrario). Revisan
`revisor-codigo` (Sonnet 5.6) y `auditor-ux` (Fable 5.2) sobre la versión exacta; los dictámenes quedan en el registro de Brain.

## Qué se construyó
- **Madrugada (00:00-06:30):** `lib/ads/espera-ayer.ts` (nuevo) y `evaluateAccount`. Si a una regla solo le falta «ayer» y
  todavía no ha habido una descarga capaz de traerlo, conserva su última evaluación. Límite: descarga que llega sin
  cuadrar, 3 fallos, 16 h sin métricas, falta también anteayer, otra fuente caída o sin evaluación firme anterior.
- **Fechas:** el menú de Ads dice el último día descargado y la hora de la descarga, no el margen de 2 días.
- **Medición:** las cuentas sin comprobar explican su motivo; «2 por semana» era el tope de arreglos, no de comprobaciones.
- **Cupo:** una estructura aplazada por cupo ya no espera 24 h al mismo hueco; vuelve al renovarse el cupo (09:00), la más
  atrasada primero (`structureNeedsRetry` en `lib/ads/rules.ts`, `syncSchedules`). No se repite si hay una de menos de 6 h.
- **Flippo:** `{ignore}` al final de la ruta se quita antes de comprobar; otras marcas de Google son «no comprobable», nunca
  «caída». Vale igual en propuestas de pausa, su preparación (`planPause`) y la prueba del identificador. Las caídas con
  aviso vivo se vuelven a comprobar siempre (5 más por cuenta como mucho, solo GET).
- **Textos de tienda:** ventas en lugar de leads en revisión, informe, guías y objetivo.
- **Errores:** barra de versión nueva cuando una pantalla captura el fallo; DataForSEO sin saldo como aviso de Salud;
  formularios sin separador (escáneres) como aviso; Gemini con límite diario espera al cupo nuevo.
- **Menú:** «Técnicas y ensayos».

## Migraciones aplicadas
Ninguna.

## En producción, desde la pantalla y por orden de Enric
- Tipo de las 29 cuentas: 28 «contactos» y Flippo «tienda». Solo dato interno. Al poner «tienda» se cierran los avisos que
  son solo de formulario. Barandilux y EntrenadorPersonalOriol.com siguen en el alta: les falta el cliente.
- Eury ya es `admin`: no se ha cambiado ningún permiso.

## Decisiones técnicas tomadas en auto mode
- Conservar la última evaluación en vez de evaluar con «anteayer»: evita resolver, duplicar o avisar por cambiar el día.
  Descartado: no hacer nada (cada madrugada parece que no hay trabajo) y adelantar la descarga (Google aún no ha cerrado
  el día y gasta más cupo).
- No se sube el tope de 2.500 operaciones: el acceso real es de 2.880 y el problema era el reparto.

## Qué verificar manualmente
- Mi día y Medición entre las 00:00 y las 06:30: tareas de la víspera y aviso con la fecha.
- Que ninguna cuenta quede con la estructura atrasada más de 48 h (Operaciones → Salud).
- Que el aviso de página caída de Flippo se cierre solo.

## Pendientes detectados
- El consumo normal estimado (2.291 al día con 29 cuentas) supera el 85 % del tope (2.125). Propuesto: tres controles de
  auditoría a semanales (−75) y estado y puja en 1 de 3 pasadas (−116). Sin aplicar.
- Una descarga cuyo proceso muere justo al encolar se pierde hasta la siguiente (`register.ts:248`).
- Club Pilates Alicante no tiene acciones de conversión principales.
- Siete cuentas de Club Pilates con el formulario a cero de 7 a 13 días y los clics normales: posible causa común.
- `finding-card.tsx` y `action-card.ts` conservan «leads» en tiendas.
