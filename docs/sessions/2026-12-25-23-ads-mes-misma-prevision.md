# Mes da la misma previsión de gasto que Resumen
**Fecha:** 2026-12-25  
**Rama:** fix/ads-mes-misma-prevision  
**Commit:** fc89817d254ae7110ad365b8a174423b210ced19

## Qué se construyó
- `lib/ads/revision.ts` (`closeFor`): el mes en curso se proyecta con `monthPace`, la función de Resumen, Cartera y Revisión. Antes, Mes repartía el gasto por igual entre los días (CentrosDym: 99,75 € frente a 79,99 €). Lo heredan la ficha de reunión y el cuadre previo diario.
- `lib/ads/revision-rules.ts`, `lib/ads/mes-v2.ts`: con el presupuesto cambiado hace menos de 3 días completos, Mes tampoco dice cómo acabará.
- `tests/ads-v2-mes.test.ts`: las dos pantallas dan la misma cifra con una cuenta simulada cuyo gasto sube a mitad de mes.

- Primera vuelta de revisión (sobre `c810b638`; Sonnet y Fable, aprobar con cambios): si falta por descargar algún día hasta ayer, Mes, Resumen (`cuentas/[accountId]/page.tsx`) y el guion (`review-script.tsx`) ya no dan previsión; lo contaban como 0. Los motivos salen de `motivoSinRitmo` en todas. La nota de presupuestos propuestos no cita un desvío que no se puede afirmar.

- Segunda vuelta (sobre `f5259e82`; Sonnet aprobar, Fable aprobar con cambios): la tarjeta «Ritmo del mes» de «Resumen completo de antes» (`resumen-panel.tsx`, `paceCard`) pone el motivo en el sitio de la cifra; el guion no se repite y juzga con `paceBand`; sin presupuesto previsto, Mes tampoco da previsión.

- Comprobación final sobre `d97afa5e`: Fable aprueba; Sonnet señala que la cuenta de la prueba no tenía presupuesto. Corregido solo en la prueba, sin tocar código ni pantallas.

Los meses terminados y maduros no cambian. La previsión de resultados (leads o ventas) tampoco.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Sin mínimo y máximo pactados, Mes juzga con el margen de Cartera (`paceBand`, umbrales de la agencia). Con ellos manda lo pactado: la cifra es la misma, pero el juicio puede diferir del de Resumen y Revisión. Unificarlo lo decide Enric.

## Qué verificar manualmente
- Mes y Resumen de una cuenta dicen la misma cifra en «Acabará en unos…».

## Pendientes detectados
ADS-MES. Base 46ffd118 (desplegada el 25 dic). Los veredictos y las pruebas del commit exacto quedan en el registro de Brain.
- Barandilux y EntrenadorPersonalOriol: en pausa. Enric pidió dejar de seguirlas hasta que se reactiven; se desactivaron en Ajustes el 25 dic. No se borra nada.
- Una cuenta seguida sin impresiones en 10 días dice «faltan días por descargar» y no se cierra sola: sin corregir.
- Con el presupuesto recién cambiado, Mes calla el gasto pero sigue dando el ritmo de leads o ventas: sin cambiar.
- Menor: «sin referencia» y «sin presupuesto previsto» en la misma tarjeta de «Resumen completo»; no se ha mirado en navegador si el motivo parte la línea.
- Decide Enric: el aviso «el mes acabará en…» desde el día 5. Voz de Brain: aplazada por Enric; OpenAI la retira el 6 de enero.

Mapa Visual: sin pasos nuevos.
