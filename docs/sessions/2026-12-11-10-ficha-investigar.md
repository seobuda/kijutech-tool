# Fichas de las cuentas de Ads y habilidad «Investigar en internet»
**Fecha:** 2026-12-11  
**Rama:** feature/ficha-investigar  
**Commit:** 8ba49c7

## Qué se construyó

**Trabajo a mano en producción (panel, con la sesión de Enric):**
- 4 CPL provisionales fijados (Romareda 4,78; Sabadell y Terrassa 8,20; San Bernardo 5,51; Sant Cugat 9,40) y dominio de la agencia `kijutech.com` en Ads → Ajustes → Descarga y cupo.
- Las 8 fichas de las cuentas de Ads que no son Club Pilates, rellenadas con lo encontrado en Google, su ficha de Google y su web: Athos Lounge Club, CentrosDym (3 locales), CM-Ibérica, Flippo, Grupo Freedom, Impulse Nutrición, RF Serveis y Sonido Fundamental. Se rellenaron los textos de empresa vacíos, los locales, la ficha de Google (enlace), las webs, las redes, la cuenta de Google Ads, el servicio Google Ads y los datos legales cuando estaban publicados.

**Código (habilidad «Investigar en internet»):**
- `docs/DISENO-INVESTIGAR-FICHA.md`: lecciones del trabajo a mano, 3 puntos de vista, alternativas, hipótesis y auditoría.
- `lib/agentes/ficha-skill.ts`: el procedimiento de la habilidad (prompt por defecto `agt_ficha_investigar`).
- `lib/agentes/ficha-research.ts`:
  - trabajo en cola `agt.ficha_investigar` con agente efímero;
  - herramienta `ficha_google_negocio` (DataForSEO, tope de 6, externa, gasto apuntado);
  - `researchBrief` y `sanitizeResearch` (lista blanca).
- `lib/agentes/register.ts`: registra el trabajo y la herramienta.
- `lib/operaciones/client-research.ts`: encola, lee el último resultado y lo convierte en una propuesta que solo rellena huecos (`onlyEmpty`). Relee en el servidor al aplicar y marca la investigación como vista.
- `lib/operaciones/client-actions.ts`: acciones `startClientResearch`, `getClientResearch`, `applyClientResearch` y `closeClientResearch` (permiso `edit`).
- `lib/operaciones/client-write.ts`:
  - `tipo_negocio`;
  - `PLATFORM_KINDS` y `sameUrl`: las redes solo casan por la misma URL;
  - opción `fromWeb`: no reconoce correos por las webs nuevas ni vincula ClickUp.
- `app/(dashboard)/dashboard/clientes/ai-fill.tsx`: sección «Investigar en internet» con la consulta del estado cada 5 s, la vista previa (`ProposalBox` común), las dudas, las fuentes y el coste, y el aviso si se atasca.
- `app/(dashboard)/dashboard/clientes/[id]/ficha-view.tsx`: botón «Investigar en internet» en la cabecera y el consejo actualizado.
- `lib/core/clients-process-map.ts`: paso `cli-investigar` en el Mapa Visual.
- `tests/ficha-investigar.test.ts` (13 pruebas) y las 4 acciones nuevas en `tests/seguridad.test.ts`.
- `docs/ESTADO.md`: §6.118, cabecera y cronología.

## Migraciones aplicadas
Ninguna. El prompt `agt_ficha_investigar` vive de momento en el código: `getPrompt` lo usa si se siembra en `ai_prompts` y, si no, toma el texto por defecto.

## Decisiones técnicas tomadas en auto mode
- **Habilidad y no agente nuevo:** agente efímero con un procedimiento editable. No ocupa sitio en el organigrama y su gasto va a `ai_jobs` como `agt_ficha_investigar`.
- **Alternativa C (trabajo en cola + propuesta revisable)** frente a:
  - A: llamada directa;
  - B: Telegram;
  - D: aplicar solo;
  - E: no hacer nada.
  
  Motivos en el documento de diseño.
- **Auditoría de Fable 5.2 (modelo distinto del que construye).** Halló 4 fallos altos, todos arreglados:
  - A1: el navegador podía mandar otra propuesta. Ahora «Aplicar» relee el resultado en el servidor.
  - A2: lista blanca en código, no solo en el prompt.
  - A3: una web leída podía hacer que se reconocieran los correos de un dominio ajeno. Arreglado con `fromWeb`.
  - A4: se pisaban datos de locales y webs existentes. Ahora solo se rellenan huecos, las notas se añaden y la principal solo se marca si no hay otra.
  
  De los medios se arreglaron M2-M4: 1 intento, 900 s, 8 vueltas, gasto de DataForSEO apuntado y herramienta marcada como externa.
- **El enlace de Maps se guarda como «Otro»**, no como «Ficha de Google». La métrica de Business Profile lee el id `locations/…` de la ficha principal, y un enlace de Maps la taparía.
- **Operaciones encola por el nombre del trabajo** y no importa Agentes (regla de módulos). Una prueba comprueba que los dos nombres coinciden.
- **Revisor de código (Sonnet): «aprobar con cambios», sin hallazgos altos.** Arreglado:
  - un local sin nombre que casaba por dirección se duplicaba;
  - textos de webs con forma de órdenes a una IA: se descartan y los textos se recortan a 1.200 caracteres (las notas a 1.500), porque la ficha la leen otros agentes;
  - los enlaces de Maps de varios locales se pisaban (todos son de google.com): ahora casan por URL exacta;
  - no se puede lanzar otra investigación con una sin revisar;
  - «Aplicar» en dos pestañas: la investigación se reserva antes de aplicar y se libera si falla.
  
  Se deja como está: las notas con valor reciben el bloque nuevo al final (no se borra nada escrito). Efecto colateral intencionado: en «Rellenar con IA» y Telegram, una segunda red del mismo tipo ahora se añade en vez de pisar la primera.

- **Primera prueba real en producción (Sonido Fundamental):** falló con «La IA no devolvió una propuesta válida». El modelo sí escribió JSON, pero como respuesta de texto llegó roto: el canal «job» retoca el texto como un informe y puede cortarlo. Era el M1 de la auditoría. Arreglo: herramienta `ficha_entregar` (solo para el investigador), con la que la propuesta llega como datos estructurados; el JSON en texto queda como respaldo. DataForSEO estaba sin saldo en ese momento, así que la herramienta de la ficha de Google no pudo usarse. Segunda prueba, ya desplegada (f31f3a0): funciona de principio a fin. Como la ficha ya estaba completa, solo propuso añadir una nota; no tocó nada escrito y dio sus dudas (no hay aviso legal, la ficha de Google no estaba disponible) y sus fuentes. Costó 0,11 $. Se descartó la nota porque repetía datos.

## Qué verificar manualmente
- En una ficha con huecos, pulsar «Investigar en internet»: tiene que salir «Investigando…» y, a los 1-3 min, la propuesta con dudas, fuentes y coste.
- Comprobar que la propuesta no incluye nada que ya esté escrito y que «Aplicar» guarda y la sección desaparece.
- Comprobar que «Descartar» la quita y que al volver a la ficha no reaparece.
- Mirar el coste real en IA → Costes (función `agt_ficha_investigar`) y compararlo con la estimación de 0,20-0,60 $.

## Pendientes detectados
- **Sembrar el prompt `agt_ficha_investigar`** con una migración para poder editarlo desde IA → Prompts, y escribir su examen (`registerPromptEvalSuite`).
- **Lo que vale para Enric, de las fichas a mano:**
  - Los hallazgos de «cambio ajeno» de Ads anteriores a hoy atribuían a «(cliente)» los cambios de eury.g@ y enrique@kijutech.com, porque faltaba el dominio de la agencia. Son falsos positivos.
  - El comprobador de páginas de destino marca como 404 las URLs con `{ignore}` (Flippo) y pide formulario en tiendas online.
  - Algunas fichas se llaman como su dominio (freedomwellness.es, Rfserveis.com…).
  - Falta el gestor en las 8 fichas nuevas.
  - Impulse Nutrición tiene el 75 % del gasto fuera de la zona.
- **Medios de la auditoría que no se han hecho:**
  - M1: herramienta final con esquema en vez de JSON en texto. Hoy el JSON se extrae del texto.
  - M5: una palabra como «contraseña» en un aviso legal tumba la propuesta entera.
  - B3: reutilizar un resultado reciente en vez de pagar otra investigación.
  - B4: comprobar el dominio de la ficha de Google contra la web de la ficha en código.
- Alternativa más barata a estudiar: recoger en código (DataForSEO, portada y aviso legal) y hacer una sola llamada de extracción.
