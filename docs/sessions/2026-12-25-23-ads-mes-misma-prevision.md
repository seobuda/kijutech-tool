# Mes da la misma previsión de gasto que Resumen
**Fecha:** 2026-12-25  
**Rama:** fix/ads-mes-misma-prevision  
**Commit:** 4e713295d89cd54c192a5649abb8f15ae01eb6bf

## Qué se construyó
- `lib/ads/revision.ts` (`closeFor`): el mes en curso se proyecta con `monthPace`, la función de Resumen, Cartera y Revisión. Antes, Mes repartía el gasto por igual entre los días (CentrosDym: 99,75 € frente a 79,99 €). Lo heredan la ficha de reunión y el cuadre previo diario.
- `lib/ads/revision-rules.ts`, `lib/ads/mes-v2.ts`: con el presupuesto cambiado hace menos de 3 días completos, Mes tampoco dice cómo acabará.
- `tests/ads-v2-mes.test.ts`: las dos pantallas dan la misma cifra con una cuenta simulada cuyo gasto sube a mitad de mes.

Los meses terminados no cambian. La previsión de resultados (leads o ventas) tampoco.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Se conserva la banda pactada con el cliente en Mes (mínimo y máximo del acuerdo). Resumen y Revisión usan la del ritmo, más ancha a principio de mes: la cifra es la misma, el juicio puede variar.

## Qué verificar manualmente
- Mes y Resumen de una cuenta dicen la misma cifra en «Acabará en unos…».

## Pendientes detectados
ADS-MES. Base 46ffd118 (desplegada el 25 dic). Los veredictos y las pruebas del commit exacto quedan en el registro de Brain.
- Barandilux y EntrenadorPersonalOriol: en pausa. Enric pidió dejar de seguirlas hasta que se reactiven; se desactivaron en Ajustes el 25 dic. No se borra nada.
- Una cuenta seguida sin impresiones en 10 días dice «faltan días por descargar» y no se cierra sola: sin corregir.
- Decide Enric: el aviso «el mes acabará en…» desde el día 5. Voz de Brain: aplazada por Enric; OpenAI la retira el 6 de enero.

Mapa Visual: sin pasos nuevos.
