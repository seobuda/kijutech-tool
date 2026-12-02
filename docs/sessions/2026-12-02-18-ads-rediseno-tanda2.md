# Rediseño de Google Ads, tanda 2: hallazgos que se explican, «¿por qué?» y Hoy como bandeja
**Fecha:** 2026-12-02  
**Rama:** feature/ads-rediseno  
**Commit:** 2478af86

## Qué se construyó
- `lib/ads/finding-guide.ts` y `app/(dashboard)/dashboard/ads/finding-card.tsx`: cada hallazgo muestra «Dónde y con qué cifras», «Por qué importa» y «Qué hacer». La tarjeta lleva ahora el ancla `h-<id>` y se despliega cuando la elige la bandeja.
- `lib/ads/metric-rules.ts`: el CPL y la tasa de conversión exigen base (10 conversiones o 100 clics en el periodo anterior).
- `lib/ads/why-rules.ts`: el «¿por qué?» por reglas. Incluye la cadena de causas sobre `decomposeKpi`, el ruido, la lectura en frases y el reparto de lo que ayudó o restó por campaña.
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/porque/page.tsx`: la página «¿por qué?», hija del Resumen. Tiene selector de cifra (conversiones o CPL) y de periodo (7, 14, 30 o 90 días).
- `_ui/metric-card.tsx` y `resumen-top.tsx`: enlace «¿Por qué?» en las tarjetas de conversiones y CPL, también con el CPL sin leads.
- `ads-tabs.tsx`, `components/app-shell/nav.ts` y `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`: «Resumen» queda marcado en «¿por qué?», la miga se llama «¿Por qué?» y la ruta está en la tabla.
- `app/(dashboard)/dashboard/ads/bandeja-index.tsx` y `page.tsx`: la vista «Por hacer» de Hoy pasa a ser una bandeja. La lista va a la izquierda y las tarjetas de siempre a la derecha, con el avance del día.
- `lib/ads/findings-store.ts`: `respondedToday`, que cuenta los hallazgos distintos respondidos hoy en hora de Madrid.
- Pruebas: `tests/ads-why-rules.test.ts`, `tests/ads-bandeja.test.ts`, `tests/ads-finding-guide.test.ts` y el ajuste de `tests/ads-ux-navegacion.test.ts` (la hija `/porque`).
- `docs/ESTADO.md` §6.96, la cabecera y la cronología.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **«¿Por qué?» como página hija y no como pestaña** (guía §9, Fable): se llega desde la cifra con la pregunta ya hecha y «Resumen» sigue marcado.
- **Se reutiliza la descomposición del motor de planificación (`decomposeKpi`)** en vez de escribir otra. Así el «¿por qué?» y el plan no se contradicen.
- **Arreglos del revisor de la E4:**
  - demanda y cuota con un umbral de ruido (5 % o el de las impresiones);
  - sin cuota de Búsqueda cuando hay impresiones de otras redes;
  - aviso de que las conversiones de los 2 últimos días aún pueden llegar;
  - el CPC solo se señala con 100 clics por periodo;
  - el enlace también aparece con el CPL sin leads.
- **La bandeja no reescribe HacerView:** la envuelve. Las pruebas de estructura de las vistas (bloques, plegados y cifras) siguen igual y en móvil no cambia nada. Más adelante se podrá pasar a lista y detalle de verdad (el detalle en un panel), si Eury lo pide tras usarla.
- **Arreglos del revisor de la E5:** foco en la tarjeta tras desplegarla, sin avance del equipo con «Solo lo mío», «quedan» igual que la pestaña, consulta por rango de fechas y error registrado.
- **«Revisados hoy» cuenta las respuestas de todo el equipo, no solo las propias.** Es el avance de la bandeja común. La columna `created_at` se guarda en UTC, por eso se convierte a la hora de Madrid antes de comparar el día.

## Qué verificar manualmente
- En la ficha de CentrosDym (Resumen), pulsar «¿Por qué?» bajo Conversiones y bajo CPL. Comprobar que las cifras de «antes» y «ahora» cuadran con Datos (30 días frente a los 30 anteriores) y que las campañas de «ayudó» y «restó» tienen sentido.
- Cambiar el periodo a 7 y a 90 días.
- En Hoy, con pantalla ancha, elegir filas de la bandeja, también una de «más de menor prioridad»: la tarjeta se despliega y se ve. Responder a una y comprobar que «revisados hoy» sube al recargar.
- En el móvil, Hoy se ve como antes.

## Pendientes detectados
- La prueba intermitente `tests/ads.test.ts` («descarga todo») falló una vez en el despliegue de la tanda 1 y pasó al reintentar.
- El «¿por qué?» compara días completos, pero no excluye los 2 días aún inmaduros (solo avisa). Excluirlos de ambos periodos sería más exacto.
- La bandeja aún no recuerda la última fila elegida ni avanza sola a la siguiente tras responder.
