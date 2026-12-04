# Google Ads: panel de la cuenta en el Resumen
**Fecha:** 2026-12-04  
**Rama:** feature/ads-rediseno  
**Commit:** 9552804a

## Qué se construyó
Pedido de Enric (3 dic, noche): acercar el Resumen de la cuenta al panel de la herramienta de referencia. El plan y las
decisiones están en `docs/ads/REFERENCIA-PANEL-2026-12-04.md`. Sin consultas nuevas a Google, sin IA, sin migración y sin
dependencias nuevas.

- `lib/ads/resumen-panel.ts` (nuevo, solo servidor): `resumenPanel(tenantId, accountId, now)`. Lee la cuenta y el cursor de
  la descarga una vez y lanza siete lecturas en paralelo, cada una con su `catch` (devuelve null y deja el detalle en el
  registro). Consultas agregadas propias sobre `ads_daily_keyword` y `ads_daily_segment`, la auditoría vigente y sus
  controles, `ads_change_events`, `ads_quality_daily` y `ads_landing_urls`, siempre por tenant y cuenta. De lo que ya
  existía solo reutiliza entero `whyData`.
- `lib/ads/audit-views.ts`: el recuento de la auditoría pasa a una función exportada (`auditCounts`) que usan la vista de
  siempre y el panel. No cambia ningún resultado.
- `lib/ads/resumen-panel-rules.ts` (nuevo, puro): las reglas de las tarjetas (top 5, ritmo del mes, cambio por campaña,
  resumen de cambios, repartos por dispositivo y red, auditoría, nivel de calidad, páginas de destino e ideas rápidas).
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/resumen-panel.tsx` (nuevo): las once tarjetas y la rejilla de dos
  columnas (2/3 y 1/3 desde `lg`; una en móvil).
  - «Dónde se va el dinero»: «Palabras clave que más gastan» y «Ritmo del mes».
  - «Qué ha cambiado»: «Campañas: cambio frente al periodo anterior», «¿Por qué han cambiado las conversiones?» y «Cambios
    en la cuenta».
  - «Por dispositivo y red»: «Dispositivos» y «Redes».
  - «Salud de la cuenta» (derecha): «Auditoría», «Nivel de calidad», «Páginas de destino» e «Ideas rápidas».
- `cuentas/[accountId]/page.tsx`: carga el panel con lo demás de la vista Estado y lo pinta entre `<ResumenTop>` y
  `<EstadoView>`. No cambian las anclas ni la vista Revisión.
- `cuentas/[accountId]/resumen-top.tsx` y `_ui/metric-card.tsx`: la tira de cifras pasa de 6 a 8 (Clics y CPC medio);
  `MetricStrip` admite `cols={8}`.
- `tests/ads-resumen-panel.test.ts` (nuevo, 22 pruebas), un caso nuevo en `tests/ads-ux-vistas.test.ts` (la carga contra
  la base y con el tenant equivocado) y otro en `tests/ads-rendimiento.test.ts` (las cifras del panel son las de Rendimiento).
- `docs/ESTADO.md` §6.103, cabecera y cronología; `docs/ads/PATRONES-UI-ADS.md` §4 y §5 (excepción escrita del Resumen).
- **Mapa Visual:** no cambia (sin procesos, tablas, prompts ni automatizaciones nuevas). `node
  scripts/check-architecture-map.js` pasa.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **La auditoría no lleva una nota de 0 a 100.** El encargo pedía «nota y peores puntos», pero la auditoría no calcula
  ninguna nota y `PATRONES-UI-ADS.md` §6 dice de no reducir la cuenta a una nota única. La tarjeta enseña «N de M controles
  bien», el reparto (a corregir, por confirmar, sin comprobar, bien) y los primeros puntos a mirar (los mismos 3 del guion de
  Revisión).
- **Ideas rápidas sobre palabras «con gasto», no «activas».** El estado guardado de una palabra no dice si su grupo o su
  campaña están en pausa, así que «activas» no se podía afirmar. Las frases son: cuántas de las palabras con gasto han traído
  conversiones, qué parte del gasto fue a palabras sin conversiones y cuántas de las que tienen nota están en 3 o menos (esta
  última, de la misma foto que la tarjeta «Nivel de calidad»).
- **Cambio por campaña, honesto.** Antes 0 y ahora algo es «nuevo» (no hay porcentaje sobre cero). Con base pequeña (menos de
  10 conversiones o de 20 de gasto, los mínimos de `metric-rules.ts`) el cambio se da en unidades. Con días sin datos o en
  curso no se compara. Solo se colorean las conversiones, y solo si el cambio supera el ruido (20 %).
- **Ritmo del mes sin color.** Se escribe la desviación («+15 % · por encima de lo acordado») sin verde ni rojo: la banda
  de tolerancia es un ajuste de la cuenta y la tarjeta no la lee. Con un cambio de presupuesto reciente o sin referencia, no
  afirma nada y dice por qué.
- **Nivel de calidad: la foto del último día guardado** (como la media de Planificación), ponderada por las impresiones de
  30 días de cada palabra. La tabla guarda los tres componentes, así que salen los tres. Si ninguna palabra tuvo
  impresiones, la media es por palabra y lo dice.
- **Páginas de destino: mismos criterios que las reglas del módulo.** Problema = 2 fallos seguidos, o 2 comprobaciones
  seguidas sin formulario o con el destino del formulario sin resolver. Un fallo suelto («se confirma en la siguiente
  comprobación») y las que bloquean a los robots se cuentan aparte. Como no hay pantalla propia de páginas de destino, el
  enlace lleva a «Vigilancia de la cuenta».
- **Arreglos tras el revisor de código** (mismo día, antes de fusionar):
  - *Carga más ligera.* Ya no se usan `perfView` ni `auditView` (leían todas las entidades y sus fotos, y la ficha, los
    ajustes y el historial). Palabras clave y dispositivos van con una consulta agregada cada una; los nombres, solo de las 5
    que se enseñan; el cursor de la descarga se lee una vez. Queda sin resolver la repetición de `whyData`, que ejecuta la
    vista de Datos dos veces con una ventana distinta de la que ya carga la página: compartirla obligaría a cambiar la
    ventana de la tira o la del «¿por qué?».
  - *Ventanas de fechas.* La tarjeta de campañas escribe siempre su periodo exacto (también cuando no compara) y su pie
    lleva a «¿por qué?», que usa la misma ventana. El comentario de `PANEL_DAYS` explica qué ventana mira cada tarjeta.
  - *Páginas de destino.* Verde solo si todo lo comprobado responde bien y la comprobación tiene menos de 24 h. Con una
    que falló una vez: «N responden bien, 1 falló una vez». Siempre se enseña la última comprobación.
  - *Ideas rápidas.* Sin rojo ni naranja por debajo de 30 clics o de 20 de gasto en el conjunto (los mínimos de
    `metric-rules.ts`); se marca «pocos datos». Con el detalle a medias dice «desde el X», no «en 30 días».
  - *Menores.* La nota de cobertura enseña las dos frases y sale también cuando ninguna palabra ha gastado; el tramo
    agregado de las barras se llama «Resto»; las claves de React de los tramos no se pueden repetir.
- **Repartos que suman 100.** Redondeo por restos mayores, para que la barra y la leyenda cuadren. Como mucho 4 tramos por
  barra; el resto va en «Otros».
- **Cambios en la cuenta con consulta propia** (recuento de 30 días por tipo) en vez de `changesOf`, que trae solo los 60
  últimos y no filtra por tenant.
- **Auditoría sin `auditView`.** Existía una forma barata en `audit-store.ts` (`currentAudit` y `listItems`). Para no
  duplicar reglas, el recuento se sacó a `auditCounts` y «los 3 del guion» siguen saliendo de `guionTop`.
- **Rótulo de la columna derecha: «Salud de la cuenta».** El plan no le daba nombre; sin él, la columna empezaba
  descuadrada respecto a la izquierda.
- **Prueba con la base.** Además de las pruebas puras pedidas, un caso en `ads-ux-vistas` ejecuta la carga de verdad en las
  cuentas simuladas, en una vacía y con el tenant equivocado.

## Qué verificar manualmente
En `http://127.0.0.1:3000`, Google Ads → una cuenta → Resumen (vista Estado), tras reconstruir la imagen:
- La tira tiene 8 cifras (Gasto, Conversiones, CPL, Tasa de conversión, Clics, CPC medio, CTR, Cuota) y no deja huecos en
  ningún ancho (2, 4 u 8 por fila).
- Debajo de «Día a día» aparecen las dos columnas con sus cuatro rótulos y once tarjetas; en móvil, una sola columna.
- Cada tarjeta tiene su «(?)» y su enlace de pie, y el enlace lleva donde dice (Rendimiento por palabras o dispositivos, el
  mes, «¿por qué?», Revisión en la línea de tiempo y en la auditoría, y la vigilancia).
- En la cuenta real (CentrosDym): que las cifras de «Palabras clave que más gastan» coincidan con Rendimiento → palabras, y
  las de campañas con la página «¿por qué?» (su pie lleva allí; no coinciden con la tira de arriba porque el periodo acaba
  2 días antes, y la tarjeta lo dice).
- «Páginas de destino» enseña «Última comprobación: …» y solo está en verde si todo responde y es de hoy.
- En modo oscuro: que los tramos de las barras apiladas se distingan.
- Que la página no tarde claramente más que antes en abrirse.
- Siguen funcionando las anclas `#hallazgos`, `#campanas`, `#reglas`, `#medicion` y `#acuerdo`, y la vista Revisión.

## Pendientes detectados
- **Sin validar en navegador:** alturas, la tira a 8 en anchos intermedios y el contraste de los tramos.
- **Tiempo de carga sin medir** con la cuenta real. El panel añade 11 consultas propias más las de `whyData`, que
  repite la vista de Datos dos veces. Si pesa, lo siguiente es darle a `whyData` una entrada que acepte totales ya leídos.
- **Fuera de esta tanda** (necesitan consultas nuevas a Google): competidores, recomendaciones de Google y canales de
  Máximo rendimiento.
- **Cartera:** siguen sin estar como columnas el nivel de calidad medio, las impresiones y los clics (§1 del documento de
  referencia).
- **Revisor de código:** pasó sobre la primera versión y sus 8 hallazgos están arreglados; no ha vuelto a pasar sobre los
  arreglos.
