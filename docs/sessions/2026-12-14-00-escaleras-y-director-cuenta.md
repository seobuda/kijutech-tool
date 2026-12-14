# Las dos escaleras y el Director de cuenta (modelo operativo M3)
**Fecha:** 2026-12-14  
**Rama:** feature/ejecucion-agentes  
**Commit:** 0bc35fb

## Qué se construyó
- **Escaleras** (desplegadas antes, en 93666af): `lib/operaciones/cabina-ladders.ts` y `cabina.ts`. Detalle en `docs/ESTADO.md` §6.128.
- **Director de cuenta**. Diseño en `docs/DISENO-DIRECTOR-CUENTA.md`, con las alternativas y la auditoría de Fable.
  - `lib/db/migrations/0114_est_director.sql` y `schema.ts`: tabla `est_directions` y prompt `est_director`.
  - `lib/core/capabilities.ts`: `clientAdsLimits`, `clientDirectives`, `directiveHours` y `directivesText`.
  - `lib/ads/client-limits.ts`: límites acordados de Ads. `lib/ads/plan.ts` y `plan-rules.ts`: regla ESC-07.
  - `lib/estrategia/director-rules.ts`: reglas puras.
  - `lib/estrategia/director.ts`: cola, Opus, juez, tarjeta, decisión y directrices.
  - Cableado: `strategist.ts` (interruptor), `scheduler.ts` (trabajador), `register.ts`, `rules.ts` (proceso «director») y `actions.ts`.
  - `lib/seo/estrategia/ciclos.ts` y `lib/seo/jefe/plan.ts`: horas con la directriz y directrices en el prompt.
  - `app/(dashboard)/dashboard/estrategia/director-section.tsx`: sección «Director» de la ficha del cliente.
  - Pruebas: `tests/director-rules.test.ts`, `tests/director.test.ts` y `tests/seguridad.test.ts`. La batería da 2.508 bien.
  - Mapa Visual: paso «Director de cuenta» en Estrategia. La comprobación del mapa pasa.

## Migraciones aplicadas
`0114_est_director.sql`. Es aditiva: una tabla nueva, tres índices y un prompt sembrado con `ON CONFLICT DO NOTHING`. El SQL completo está en el archivo. En local se aplicó tras `backups/backup_pre_director_20261214.sql`.

## Decisiones técnicas tomadas en auto mode
- **Director dentro del módulo Estrategia (alternativa C).** Se descartaron tres opciones:
  - un módulo nuevo: duplica cola, ajustes y tope;
  - ampliar el estratega semanal: una estrategia cada semana sería cara e inestable;
  - no hacer nada.
  Fable lo auditó y dijo «seguir con cambios». Se aplicaron los 5 graves y los 7 medios (ver el documento de diseño).
- **Las directrices viajan por el núcleo.** Ningún módulo importa a otro. El presupuesto de Ads solo informa y nunca se escribe.
- **«Pedir cambios» desde la tarjeta.** Un descarte con motivo distinto de «no es un problema» se guarda como «cambios» y cuenta como ronda.
- **«No hacer» llega al prompt del Jefe sin marcar como dato no fiable.** Va acotado y ya lo ha aprobado Enric.
- **Escalera B:** no despliega «Ver por qué», para respetar el recorte de texto.
- **Revisión de Fable del código del Director** («aprobar con cambios»: 0 graves, 8 medios y 6 menores).
  - Arreglados:
    - una línea de 0 h ya no quita el tope de horas;
    - las fallidas no cuentan en los topes;
    - las horas del cliente sirven de respaldo;
    - los objetivos nuevos necesitan una fecha real y futura;
    - «ahora no» deja la tarjeta esperando y «pedir cambios» exige una frase, que se pasa a la siguiente versión como petición del dueño;
    - el texto libre de las directrices llega marcado como dato;
    - la primera estrategia aprobada rige ya;
    - ESC-07 compara con el gasto del cliente y no sale si no hay rango;
    - mientras el juez revisa, la tarjeta lo avisa;
    - la pantalla muestra a la vez la vigente y la propuesta, y se refresca sola mientras se prepara;
    - un error de base ya no se presenta como carrera.
  - Quedan pendientes (ver abajo):
    - «no hacer» como bloqueo por código;
    - la marca «anterior a la directriz»;
    - el reclamo atómico de la fila;
    - las horas efectivas en el expediente del Jefe.

## Qué verificar manualmente
- Ficha de un cliente piloto → Estrategia → Plan y frecuencias: encender «Director de cuenta». Debe aparecer la sección «Director».
- «Preparar estrategia». A los pocos minutos aparece la tarjeta en Para ti con la tesis, las horas, el juez y las comprobaciones.
- Aprobarla. Después, en el plan SEO del proyecto, las horas no deben pasar de las de la directriz.
- Mi cabina → Feedback: cada tipo dice qué le falta para pasar a muestra.

## Pendientes detectados
- **Enric:**
  - asignar plan con Director a CentrosDym y rfserveis;
  - cargar sus objetivos y las horas de sus proyectos;
  - nombrar a los pilotos.
- Examen del prompt `est_director` y caso de examen del Jefe SEO con directrices.
- Marcar el plan SEO aprobado como «anterior a la directriz».
- Que la escalera A también cuente el deshacer de Términos. Que exista la muestra de Enric.
- `tests/seo-hito1.test.ts` y `tests/ads-compat.test.ts` fallaron una vez con toda la batería en paralelo y pasan solos: son frágiles.
- Director:
  - «no hacer» todavía no bloquea líneas por código en `validatePlan`;
  - falta el reclamo atómico de la fila en `executeDirection`;
  - el expediente del Jefe muestra las horas del proyecto, no las efectivas;
  - las propuestas del estratega caducan al pedir la primera estrategia, no al encender el proceso.

## Anexo: puesta en marcha del cliente (14 dic, tarde; rama feature/puesta-en-marcha-cliente)
- Enric probó CentrosDym y no encontró el camino. Se construyó todo el plan acordado:
  - pestaña **Servicios**;
  - tarjeta **Puesta en marcha** con los pasos que le aplican a cada cliente;
  - **comprobación con progreso en vivo** al activar el seguimiento, o con «Comprobar todo ahora»;
  - nombres más claros;
  - activar un nivel SEO ya no gasta Opus.
- Diseño, alternativas y auditoría de Fable 5.2 («seguir con cambios», 1 grave): `docs/diseno/DISENO-PUESTA-EN-MARCHA-CLIENTE.md`.
- Revisión del código por Fable 5.2: 0 graves, 4 medios y 6 menores. Arreglado todo salvo un caso aceptado: una fila de pago que aún no ha corrido conserva su primera fecha aunque se acorte la frecuencia.
- Sin migración. Detalle en `docs/ESTADO.md` §6.130.
- Pruebas frágiles:
  - `tests/ads-compat.test.ts` P1-1 dependía de una sonda que dejaba en cola una prueba anterior; arreglada;
  - «aislamiento», del mismo archivo, sigue fallando a veces con la batería en paralelo (ya pasaba antes; pendiente).

### Recorrido como un junior en Chrome (producción, super_admin, CentrosDym) y arreglos
- Visto: Resumen «Puesta en marcha 3 de 5»; pestaña Servicios y alias `?tab=seo`; «Comprobar todo ahora» con la lista en vivo hasta «8 de 8».
- Hallazgos y arreglos (desplegados):
  1. Solo figuraba «Google Ads», pero tiene proyecto y seguimiento SEO y WordPress → aviso «¿Falta SEO y Mantenimiento?» y botón «Revisar servicios».
  2. «8 h/mes» sin decir de dónde salía → «(de sus proyectos)» y explicación en el campo de Operaciones.
  3. «Asignar» y «Elegir servicios» dejaban arriba del formulario largo → ancla `sec-servicios`, desplazamiento y resaltado.
  4. Proyecto SEO suelto en la pestaña Servicios → título «Proyectos SEO».
  5. La comprobación daba «7 sin poder comprobar» cuando 3 los vigila el proyecto SEO → estado «Lo hace su proyecto SEO»; tarjeta Web sin el engañoso «llega en la próxima hora».
- Verificado tras desplegar: el aviso de servicios que faltan y el salto a Operaciones → Servicios funcionan.
- El «1 error nuevo» del primer despliegue era el estratega con JSON no válido (11:44): reparación prudente del JSON y más contexto en el error.
- La prueba «aislamiento» frenó un despliegue: causa encontrada (descarga en paralelo del trabajador local) y arreglada; dos baterías completas limpias.
- No se ha tocado ningún dato de CentrosDym en producción: elegir responsable, añadir servicios y objetivos lo decide Enric.

### F4: puesta en marcha real de CentrosDym y rfserveis (a petición de Enric: «hazlo tú»)
- Hecho desde el panel con la cuenta de Enric (ver ESTADO §6.130): servicios y responsables, seguimiento SEO estratégico, objetivo de clics, 12 palabras clave por cliente y Director encendido con estrategia 2027-Q1 preparada.
- Decisiones tomadas: responsable SEO = Enric (el departamento SEO no tiene persona); Mantenimiento solo en CentrosDym (Enric dijo que se le hace); rfserveis en «SEO estratégico» por sus 18 h/mes; el CPL de Ads queda provisional (pactarlo es con el cliente); **no apruebo las estrategias del Director**: ese control es de Enric por diseño.
- Lo que el Director dijo que falta medir: CentrosDym no tiene Analytics ni registro de reservas; los dos tienen 0 h de Ads en contrato.
