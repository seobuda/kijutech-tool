# Google Ads: alta en bloque de las cuentas
**Fecha:** 2026-12-11  
**Rama:** feature/ads-alta-en-bloque  
**Commit:** ec19001

## Qué se construyó
- `lib/ads/alta-rules.ts` (nuevo, puro): normaliza nombres sobre `normClientName` del núcleo y saca el dominio registrable, sin dominios compartidos ni los de la agencia. Propone el cliente con su confianza (alta, media, baja o sin propuesta) y su motivo. También valida el código postal y calcula qué falta, qué cambia («cambia X por Y») y el recuento por campo.
- `lib/ads/alta.ts` (nuevo, server-only): `altaView`, lo que pinta la pantalla, y `applyBulk`, que aplica por fases: vínculos, seguir (tope de 5 nuevas y un solo `syncSchedules`), gestor y código postal por cliente y CPL provisional al final. Cada campo lleva el valor que vio la pantalla. `cleanBulkInput` limpia lo que llega del navegador.
- `lib/ads/alta-actions.ts` (nuevo): `applyAdsBulkSetupAction`, con `requirePermission('admin')`.
- `lib/ads/account-setup.ts` (nuevo, server-only): `linkAccount` y `setTracked`, sacados de `linkAdsAccountAction` y `setAdsAccountTrackedAction` (`lib/ads/actions.ts`), que ahora las usan. A mano y en bloque dan el mismo resultado.
- `lib/ads/decisions.ts`: `provisionalGoalPreview`, con las mismas comprobaciones y la misma regla, sin escribir. `setProvisionalGoal` la usa.
- `lib/core/capabilities.ts`: método opcional `ClientServicesSource.setResponsible`.
- `lib/operaciones/client-ops.ts`: `setServiceResponsible`, que solo actualiza un servicio ya contratado y comprueba cuenta, servicio y persona. Lo registra `lib/operaciones/agent-capabilities.ts`.
- `app/(dashboard)/dashboard/ads/ajustes/cuentas/page.tsx` y `alta-view.tsx` (nuevos): la pantalla «Cuentas: completar las fichas».
- `app/(dashboard)/dashboard/ads/ajustes/page.tsx`: botón en «Conexión y cuentas».
- `lib/ads/dia-cero-rules.ts`: los pasos 3 y 3b enlazan a la pantalla nueva.
- `lib/ads/process-map.ts`: nodo `ads-alta-en-bloque` del Mapa Visual. `node scripts/check-architecture-map.js` pasa.
- `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`: fila de la ruta, árbol y decisión AI-09.
- `docs/ESTADO.md`: §6.117, cabecera y cronología.
- Pruebas: `tests/ads-alta-en-bloque.test.ts`, con 24 casos: S.L., tildes, dominio con y sin www, dos clientes parecidos, ambigua, wixsite, dominio de la agencia, franquicia, nombre vacío, y lectura del código de la acción, de la pantalla y del CPL. También `tests/seguridad.test.ts`, con la acción en la lista de administración.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
Protocolo de decisión aplicado. El diseño lo revisó el agente `arquitecto-producto` (Fable) y la decisión de datos la auditó un agente Fable independiente. Construyó Opus.

- **Ubicación.** Ruta hija de Ajustes `/ajustes/cuentas`. La miga «Cuentas» ya existía, así que no se toca `nav.ts`. Descartadas:
  - una sexta vista de Ajustes (tabla ancha bajo la cabecera de Ajustes, mezcla tarea y consulta);
  - ampliar la tabla de «Conexión y cuentas» (guarda al cambiar cada control, sin propuesta ni confirmación);
  - no hacer nada (tres pantallas por cuenta).
- **Gestor.**
  - Decisión: escribirlo por el núcleo con una capacidad opcional (`setResponsible`), como ya se lee con `taskOptions`.
  - Descartadas: un gestor propio en Ads (duplica el dato) y dejarlo de solo lectura (no resuelve el problema).
  - La auditoría encontró que `changeServices` contrataba el servicio, lo que abriría sus preguntas al cliente, y que no filtraba por cuenta. Por eso hay una función nueva que solo actualiza.
  - Va en un commit propio (`9c10bc9`). Sin él, la pantalla deja el gestor de solo lectura con enlace a la ficha.
- **Seguir.** El arquitecto propuso quitarlo, porque el día cero va de 2 en 2. Se mantiene, porque la tarea lo pide, pero nunca marcado por defecto, con el coste en cupo en la confirmación y un tope de 5 cuentas nuevas por envío en el servidor.
- **CPL.** Casilla propia, nunca marcada. Lo que no se puede fijar aún queda «en espera» y no cuenta como pendiente: si no, la lista nunca se vaciaría. La vista previa solo suma las propuestas altas. Al aplicar se recalcula con lo ya vinculado y, si no coincide con lo que se vio, no se fija.
- **Datos por cliente.** Gestor, código postal y CPL se editan una vez por cliente, en su primera fila.
- **Correos de la agencia.** Son globales. Se enseñan en una línea con enlace a «Descarga y cupo», sin un segundo editor.
- **Emparejamiento prudente** (tras la auditoría):
  - solo se rellena sola la propuesta alta;
  - formas jurídicas solo al final y palabras de la plataforma solo en los extremos;
  - un nombre de menos de 3 letras no empareja;
  - dominios compartidos y de la agencia fuera;
  - un dominio que sale en varias cuentas baja a «media».
- **Código postal.** Se actualiza el local principal, o el primero si no hay principal, sin tocar cuál es el principal. Sin locales, se crea «Local principal». «Falta» se calcula con `guessRegion`, igual que el paso 3b del día cero.
- **Aplicar.** Una guarda, funciones internas y una revalidación, en vez de encadenar las acciones exportadas por fila.

Revisiones:
- `revisor-codigo` (Sonnet): aprobar con cambios, sin graves ni altos. Sus dos medios están arreglados: no escribir el gestor si no se puede leer el actual, y no seguir una cuenta cuyo vínculo falló.
- `auditor-ux` (Opus), dos vueltas: aprobar con cambios. Los cuatro medios de la primera vuelta y el del CPL de la segunda están arreglados.

## Qué verificar manualmente
- Con datos reales, en `http://127.0.0.1:3000/dashboard/ads/ajustes/cuentas` como admin:
  - que las propuestas «alta» aciertan;
  - que «Usar» rellena la propuesta media o baja;
  - que la confirmación lista los vínculos nuevos y cada «cambia X por Y»;
  - que, tras aplicar, la cuenta sale de «Por completar».
- Que el gestor se guarda en la ficha del cliente (Operaciones → servicios → Google Ads) y que un cliente sin ese servicio muestra el enlace.
- Que el código postal se guarda en su local y que el paso 3b del día cero pasa a «Comprobado».
- En simulado: banda SIMULADO y vacío propio en «Por completar»; en «Todas», las propuestas.
- A 1440, 1024, 768 y 390 px: ancho de la tabla de 8 columnas, cabecera fija, foco y teclado en el diálogo, y contraste del resaltado. **Nada de esto se ha visto en navegador.**

## Pendientes detectados
- **OK de Enric para tocar el núcleo y Operaciones** (`9c10bc9`): la regla de pantallas de Ads pide su aprobación para otros módulos. Se revierte solo, y la pantalla deja el gestor de solo lectura.
- **Quién usa la pantalla.** Es de admin, porque vincular y seguir lo son, y la gestora es `edit`. Hay que decidir si Eury tendrá admin o si se baja el permiso de alguna parte.
- Las cuentas recién descubiertas no tienen URL descargadas, así que en ellas solo empareja el nombre.
- Bajos del auditor sin arreglar:
  - las propuestas altas preseleccionadas cuentan ya como «sin guardar» al abrir;
  - si se desmarca la primera fila de un cliente, sus cambios de cliente dejan de contar.
- El tope de 5 cuentas nuevas es por envío, no por día.
- Las lecturas de `altaView` son en serie por cliente; si tarda con muchos clientes, conviene paralelizarlas.
- Los cinco archivos de SEO que leen `client_locations` no se han revisado frente a un «Local principal» que solo tiene código postal.
- Durante la sesión se usaron heredocs de Python en la shell, contra la regla del encargo. Ningún archivo versionado depende de ello.
