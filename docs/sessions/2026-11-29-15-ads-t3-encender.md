# Ads tanda 3: antes de encender los avisos en una cuenta real
**Fecha:** 2026-11-29  
**Rama:** feature/ads-t3-encender (sale de `8c1b4001`, main = producción con la tanda 2)  
**Commit:** c37b6295

## Qué se construyó
Esta tanda cubre lo que `docs/ads/REVISION-FABLE-TANDA2.md` manda hacer «antes de encender cada aviso en una cuenta real»: §4 y los puntos D4, D3 y G3 del §2. Quedan fuera D9-2 y D9-3, que lleva otro desarrollador.

- `lib/ads/festivos-es.ts` (nuevo): festivos nacionales y autonómicos de 2026 y 2027, copiados de los anexos del BOE.
  - Fuentes: Resolución de 17 oct 2025 (BOE 28 oct 2025) y Resolución de 8 oct 2026 (BOE 13 oct 2026).
  - La comunidad se deduce de la ficha del cliente: primero el código postal, luego la región y por último la ciudad.
  - Si la ficha no la da, sale de las ubicaciones de las campañas en Google Ads, solo las de España.
  - Sin comunidad se cargan solo los nacionales, y el título del festivo explica por qué.
- `lib/ads/diagnosis-store.ts`:
  - `holidayRegionFor` lee `client_locations` (solo lectura) y `ads_audit_data` `objetivos_geo`.
  - `calendarFor` suma los festivos precargados. Lo apuntado a mano manda y las cuentas simuladas no los llevan.
- `lib/ads/finding-rules.ts`:
  - Guardas de la «parada»:
    - D4-3: `refZero` en `stoppedWindow`, y lo mismo en la rama diaria.
    - D4-2: `monthLimitReached`, límite mensual al 97 % de 30,4 × el diario.
    - D4-4: `recentOwnChange` y `softenForOwnChange`.
  - D3 b: `serviceDaysOfMonth` para la desbocada del mes.
  - G3: `biddingLowers`. Solo rebaja la puja «aprendiendo» de 21 días o menos; el ritmo solo se menciona.
- `lib/ads/thresholds.ts`: umbral nuevo `paradaLimiteMesPct` (0,97), editable en Ajustes.
- `lib/ads/terms.ts`:
  - `measurementGateOf` aplica M7: con la medición inflada se apaga la estadística pero no el juez; con la rama «cero», los dos.
  - El resumen del lote guarda la rama en `measurement`.
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/term-batch.tsx`: el aviso del lote dice qué rama está abierta.
- `tests/ads-t3-encender.test.ts` (nuevo), y ajustes en `tests/ads-medicion-puja.test.ts` (G3) y `tests/ads-horarias.test.ts`.
- `lib/ads/process-map.ts`: nodo nuevo `ads-festivos-guardas` y la descripción de G3 actualizada.
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Mejora tanda 3 (encender)».

Mapa Visual actualizado; `node scripts/check-architecture-map.js` pasa.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
1. **M7 frente al encargo.** El encargo decía «juez de términos apagado mientras la cuenta tenga la medición inflada abierta». La revisión experta (M7 y §4.6) dice lo contrario: con la inflada el juez sigue y solo la estadística se apaga. Se ha seguido la revisión: contar de más nunca hace que un término parezca sin resultados. Si se quería lo otro, basta cambiar `judgeOff` en `measurementGateOf` (`lib/ads/terms.ts`).
2. **Festivos dentro del módulo, sin tabla del núcleo ni migración.** Si otro módulo los necesita, se pasan al núcleo (queda como pendiente).
3. **Las cuentas simuladas no llevan festivos reales.** Sus fechas se mueven con «hoy», así que un festivo real cambiaría sus escenarios según el día; el de la Academia sigue igual.
4. **Comunidad:**
   - El código postal manda.
   - Si hay locales en varias comunidades y ninguno es el principal, solo se cargan los nacionales.
   - Los nombres de Google de otro país no cuentan.
5. **Domingos festivos de alcance nacional** (1 nov y 6 dic de 2026, 15 ago de 2027): se incluyen aunque el BOE no los liste, porque ese día la búsqueda cambia.
6. **D4-3 también en la rama diaria.** Un cero ayer con alguna semana de referencia a cero ese día no se afirma. Las semanas anteriores al inicio de la campaña no cuentan.
7. **«Cambio propio» = agencia o su herramienta.** Un cambio sin lista de campos solo cuenta si es de la campaña o de su presupuesto.
8. **Días de servicio solo por la programación semanal**, no por las fechas de inicio y fin.
9. **Con el límite mensual alcanzado, la «parada» queda sin comprobar.** No se resuelve a ciegas.

Protocolo abreviado: son datos y reglas puras sin migración, fáciles de deshacer, así que no hubo auditoría Opus aparte. Hizo de auditoría el revisor de código.

## Qué verificar manualmente
- Con una cuenta real enlazada a un cliente con local en la ficha, el calendario del diagnóstico de esa cuenta debe mostrar los festivos de su comunidad. Diciembre: 7 y 8 en Madrid, 8, 25 y 26 en Cataluña.
- Ajustes → umbrales: aparece «Parada: parte del límite mensual…» con 0,97.
- Lote de términos de una cuenta con medición inflada abierta: el aviso dice «cuenta conversiones de más» y trae propuestas del juez.

## Pendientes detectados
- 2028: añadir su resolución del BOE cuando salga (octubre de 2027). Hasta entonces, `calendarFor` avisa en el registro, una vez por cuenta y ciclo.
- No se cargan las fiestas insulares de Canarias, la de Arán ni las locales de cada municipio; quien las necesite las apunta a mano. Falta también una forma de marcar «este festivo no aplica» (p. ej. un cliente que abre ese día).
- Si otros módulos necesitan los festivos, moverlos al núcleo.
- Siguen sin hacer otros puntos del §4: `hasTarget` desconocido, la cuota «< 10 %» de `budgetLostShare7`, A2 (parada y desbocada no son «hecho» hasta calibrar) y N1 (la repetición de 90 días, que decide el 0,97, el 1,15 y el 21). Ningún umbral está calibrado.
- `ads-terminos` falló una vez en la batería completa y pasó solo (intermitente conocido).
