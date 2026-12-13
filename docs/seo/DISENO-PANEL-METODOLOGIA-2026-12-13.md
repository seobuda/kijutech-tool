# Diseño: proyecto SEO con la metodología como columna vertebral (13 dic 2026)

**Preparado por:** Fable 5.2, en solo lectura. **Lo construye:** Opus 5.5. **Rama:** `feature/seo-panel-metodologia`.
**Petición de Enric:** «No siento que al entrar a un proyecto SEO me dé un panel con lo que necesito. Ya ni me acuerdo
qué proceso se realiza al crear un proyecto nuevo SEO.»

**En una frase:** el módulo tiene casi todo el fondo de las 7 fases, pero ninguna pantalla lo enseña como proceso. La
tanda 1 no construye fondo: rehace el Resumen (cifras, «Ahora» y las 7 fases) y reagrupa la navegación sin cambiar
ninguna dirección.

## Por qué Enric no ve el proceso
1. **Hay tres listas de «proceso» distintas y ninguna es la suya:**
   - `modules/seo/manifest.json`, con 8 etapas de agosto ya retiradas;
   - `STAGE_KEYS` de `lib/seo/arranque/rules.ts`, con 8 etapas del análisis inicial;
   - `readiness()` de `lib/seo/alta/rules.ts`, con 14 puntos de «Puesta en marcha».
2. **El análisis inicial desaparece del Resumen al completarse.** Después nadie ve qué se hizo ni qué falta.
3. **Al crear un proyecto, `createProject` vuelve a la lista** y no arranca nada.

## Inventario (resumen)
- **Resumen:** le faltan clics, impresiones, leads y fases. Son seis tarjetas iguales sin punto focal.
- **Plan de servicio, Estrategia y Plan de mejora:** son útiles, pero los nombres se confunden entre sí.
- **Salud técnica:** útil, pero es la más cargada (≈ 711 palabras).
- **Palabras y temas:** mezcla temas, oportunidades y competencia. La competencia no tiene sitio propio.
- **Leads y visitas:** es el único sitio con los clics de Search Console.
- **Expediente:** útil, pero escondido tras un engranaje.
- **Editar proyecto:** no se llega desde dentro del proyecto.
- **El asistente de agosto (`[P]/seo/**`, ≈ 6.000 líneas):** huérfano; redirige al Expediente desde el 26 nov.
- **Falta:**
  - una vista de progreso;
  - la investigación del sector como entregable;
  - un sitio para la competencia;
  - analizar Analytics;
  - el camino para proyectos sin web.
  - Además, la etapa «plan» nunca sale hecha: `gatherFacts` fija `planMaestro: 'ninguno'`.

## Las 7 fases
Cuándo una fase está «hecha» se calcula siempre con los `Facts` de `gatherFacts` más tres recuentos.

| Fase | Hecha cuando | «Te toca» cuando |
|---|---|---|
| 1. Negocio y sector | `negocio.confirmado` | el negocio está propuesto pero sin confirmar |
| 2. Competencia | hay ≥ 3 competidores confirmados | hay propuestos y menos de 3 confirmados |
| 3. Palabras clave | `temas > 0` y `volumenes > 0` (sin historial de Search Console basta `volumenes`) | — |
| 4. Web | el rastreo es reciente, o antiguo (marcado como tal) | — («Sin web» si no hay URL) |
| 5. Datos y rendimiento | Search Console `con_datos` y posiciones medidas | — |
| 6. Plan de mejoras | hay un plan maestro aprobado | el plan está en sombra o propuesto |
| 7. Estrategia de contenido | hay un ciclo activo y algún brief en borrador, listo o usado | hay un ciclo propuesto |

El seguimiento es continuo y no se «termina»: cuenta encargos hechos, medidos y si funcionaron.

## Navegación (alternativa C, sin cambiar rutas)

| Pestaña | Secciones |
|---|---|
| Resumen | resumen |
| Análisis | Expediente · Palabras y temas · Salud técnica · Autoridad |
| Plan | Plan de servicio · Estrategia · Plan de mejora |
| Contenido | Briefs y artículos |
| Local | local |
| Resultados | Leads y visitas · Posiciones · Asistentes de IA |

Alternativas descartadas:
- **A. Dejarla como está:** no responde a «por dónde voy».
- **B. Una pestaña por fase:** no cabe a 1024 px y, pasado el primer mes, sobra la mitad.

**Qué se quita:**
- los grupos Trabajo, Técnico y Búsquedas;
- el engranaje: en su lugar va «Editar proyecto»;
- del Resumen, el aviso «Puesta en marcha N de M»;
- la rejilla de etapas;
- la tarjeta de vigilancia;
- el párrafo de cabecera y el emoji.

## Resumen: boceto
1. **Tira de 5 cifras:** clics, impresiones, leads del mes, top 10 y salud técnica.
2. **«Ahora»**, el punto focal: de 1 a 3 líneas por reglas, sin IA. Prioridades:
   1. sin analizar;
   2. conexiones que bloquean;
   3. una fase que te toca;
   4. hallazgos críticos;
   5. plan por revisar;
   6. propuestas del mes;
   7. nada pendiente.
3. **Metodología:** «fase N de 7», con sus acciones.
4. **Bajo el pliegue:** una tarjeta por fase, más Seguimiento y Local.

Presupuesto: ≤ 60 palabras sobre el pliegue, ≤ 150 en la vista, ninguna frase de 25 o más.

**Estados vacíos:**
- recién creado;
- sin Search Console;
- Search Console descargando;
- sin web;
- leads sin conectar;
- un bloque que falla.

## Proyecto sin web → web demo
Hoy no se puede. El módulo Web está apagado y simulado. `web_crear_sitio` solo recibe un `SiteBrief` de 5 textos y
exige un dominio de la agencia. Además, el SEO no puede importar `lib/web`.

| Paso | Qué es | ¿Toca el núcleo? |
|---|---|---|
| A | Tarjeta «Web demo», con un brief hecho por código (negocio, servicios, zona, competidores, búsquedas y estructura), más «Seguir sin web» | no |
| B | «Pedir web demo» con `agentJobCreator()` del núcleo (`desarrollador_web`) | no, pero requiere encender el módulo Web (Enric) |
| C | Que el SEO vea la demo y que la demo tenga páginas de servicios | sí (protocolo de decisión) |

## Tandas
- **Tanda 1 (≈ 3 h, sin migración):**
  - reglas puras `lib/seo/metodologia/rules.ts` y su prueba;
  - la vista `lib/seo/metodologia/view.ts`;
  - las cifras `lib/seo/resumen/cifras.ts`;
  - el Resumen nuevo;
  - el panel de fases en lugar de la rejilla;
  - la navegación de 6 pestañas;
  - la etapa «plan» real;
  - que crear un proyecto SEO entre en él;
  - los documentos.
- **Tanda 2:**
  - competencia con vista propia;
  - subir las piezas de Ads a `components/ui`;
  - gráfico diario;
  - web demo, paso A;
  - quitar `PuestaEnMarcha`;
  - prueba de pantalla tras desplegar;
  - recortar texto en Salud, Palabras, Local y los planes.
- **Tanda 3 y siguientes:**
  - web demo, pasos B y C;
  - informe de sector;
  - Analytics por `kpiProvider()`;
  - borrar `[P]/seo/**`, con el visto bueno de Enric;
  - piloto con un cliente real.

**Criterios de aceptación de la tanda 1:**
- el orden del Resumen es tira, «Ahora», fases y tarjetas;
- clics e impresiones a 28 días frente a los 28 anteriores;
- las 7 fases se ven siempre;
- «Ahora» tiene de 1 a 3 líneas de ≤ 14 palabras, cada una con su enlace;
- un fallo en un bloque no tumba la página;
- sin `description=`, `text-[`, `uppercase` ni emojis;
- 6 pestañas, con ningún grupo de más de 4 secciones;
- crear un proyecto SEO lleva a su Resumen;
- las barreras de arquitectura siguen en verde;
- cada acción respeta los permisos.

## Riesgos y lo no verificado
- **Coste de carga:** el Resumen llama siempre a `gatherFacts`, unas 14 consultas.
- **Sin validar en navegador** antes de desplegar: la app local no debe arrancarse por el bot.
- **El SEO no registra rutas para las pruebas de pantalla** tras desplegar.
- **No verificado:**
  - la prosa real pintada;
  - el pliegue;
  - qué hacen `proposeFicha` y `findCompetitors` sin web;
  - si la cuenta de pruebas tiene proyectos SEO.
