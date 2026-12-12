# Skills de diseño (producto, contenido, visual, revisión y auditoría) y recorte de texto de Google Ads, tanda 1
**Fecha:** 2026-12-12  
**Rama:** feature/skills-diseno-ux (fusionada en main: 29a4c11, desplegada)  
**Commit:** 0510cbc

## Qué se construyó
Origen: Eury y Enric vieron Google Ads «agobiante, demasiado texto». Enric pidió revisar el agente y la skill de diseño con
Fable, convertir los «agentes» en skills como recomienda Anthropic y mejorar las pantallas.

**Skills y agentes (`.claude/`)**
- `skills/contenido-interfaz/` (nueva): cuánto texto y dónde; presupuestos por pieza y por vista; honestidad del dato con
  estados visuales; la lectora es experta en PPC. Referencias: honestidad sin prosa, ejemplos de Ads, redacción base, fuentes.
- `skills/diseno-visual/` (nueva): escala 24/15/14/12 px, espaciado, color con significado, anatomía de piezas, gráficas.
- `skills/revision-visual/` (nueva) y `scripts/medir-pantalla.js`: medición objetiva en navegador real (prosa, letra
  pequeña, frases largas, repetidos, mayúsculas, códigos en crudo, alto en pantallas).
- `skills/auditoria-ux/` (nueva): `context: fork` en el subagente `auditor-ux` (Fable, solo lectura, contexto limpio).
- `skills/arquitecto-producto/` (actualizada): paso de sustracción, punto focal, presupuesto de atención.
- `agents/auditor-ux.md` y `agents/arquitecto-producto.md`: precargan las skills (`skills:`); el auditor pasa a Fable.
- `rules/ads-ui.md`, `CLAUDE.md` (sección de skills de diseño), `docs/ads/PATRONES-UI-ADS.md` (puntos 22-25, PA-CONT-01,
  PA-VIS-01), `docs/diseno/INVESTIGACION-SKILLS-DISENO-2026-12-12.md`, `docs/diseno/PLAN-RECORTE-ADS-2026-12-12.md`.

**Pantallas de Ads (tanda 1, solo presentación y texto)**
- `finding-card.tsx`: receta genérica plegada en «Cómo se resuelve» (`guideOpen` la abre en la pantalla del hallazgo);
  evidencia sin rótulo; «sin comprobar desde» corto; «Incluye:»; «· no crees otra» junto a la tarea propuesta; «Visto: no
  vuelve en 7 días»; `defaultExpanded` (también si pasa a ser la primera tras responder otra).
- `hoy-views.tsx`: Urgente y Vencido en filas (`URGENTE_COMPACTO`) con la primera abierta; «Desplegar todas» también ahí.
- `hoy-franja.tsx`, `lib/ads/glossary.ts`: titular a 15 px; «Avisos apagados (modo sombra): nadie recibe Telegram ·
  Encender en Ajustes»; fuera frases de honestidad repetidas.
- `page.tsx`: sin «Ir a:»; banda SIMULADO corta.
- `cuentas/[accountId]/resumen-panel.tsx`: `freshnessLine` (una línea de «detalle atrasado / parcial» arriba del panel, con
  estado visual) en vez de notas al pie de cinco tarjetas; ayudas y notas cortas; códigos de Google sin traducir sumados en
  «otros tipos»; cifras a 24 px; cabeceras sin mayúsculas; el mini «¿por qué?» sin titular ni periodo repetidos.
- `lib/ads/resumen-panel-rules.ts`: tres tipos de recomendación traducidos (vistos en crudo en producción).
- `cartera/cartera-table.tsx`: bajo el ritmo solo la excepción; mes, ayer y proyección en «detalle»; auditoría corta;
  cabecera sin mayúsculas; el correo vuelve si el actor del último cambio es desconocido.
- `_ui/panel.tsx` (SectionLabel 14 px sin mayúsculas), `_ui/metric-card.tsx`, `_ui/figure-row.tsx` («normal», 14 px),
  `_ui/perf-table.tsx`, `bandeja-index.tsx`, `expert-ask.tsx`, `datos/datos-ui.tsx` (leyenda del gráfico),
  `estado-view.tsx`: tamaños en la escala y textos cortos.
- Pruebas: `ads-resumen-panel`, `ads-cartera-periodo`, `ux-perfiles-11dic`, `ads-ux-patrones` actualizadas y ampliadas.

## Medidas en producción (script `medir-pantalla.js`, ventana 1707×791)
| Vista | Palabras visibles | Prosa | Prosa sobre el pliegue | Palabras en frases ≤ 12 px | Pantallas de alto | Repetidos | Mayúsculas | Tamaños |
|---|---|---|---|---|---|---|---|---|
| Hoy antes → después | 3.442 → 2.572 | 1.317 → 638 | 125 → 110 | 382 → 112 | 7,0 → 4,0 | 9 → 0 | 6 → 0 | 8 → 5 |
| Resumen (Flippo) | 2.730 → 2.019 | 1.280 → 654 | 132 → 132 | 728 → 457 | 9,6 → 8,2 | 11 → 5 | 15 → 0 | 9 → 8 |
| Cartera | 3.085 → 2.579 | 603 → 603 | 186 → 186 | 179 → 179 | 4,2 → 4,2 | 0 → 0 | 3 → 0 | 7 → 5 |

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Skills en vez de agentes** (protocolo de decisión con tres puntos de vista, alternativas A-D y auditoría de Fable, en
  `docs/diseno/INVESTIGACION-SKILLS-DISENO-2026-12-12.md`): procedimientos como skills; solo la auditoría en subagente
  aislado, con otro modelo que quien construye.
- **Urgente y Vencido en filas** (AI-10 en `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`): cambia G1 del piloto. Se deshace
  con `URGENTE_COMPACTO = false`.
- **Frescura y cobertura una vez arriba del panel** del Resumen: `lastDay` solo viene cuando la descarga va por detrás, así
  que la línea es un aviso (naranja).
- **Códigos de Google sin traducir**: se suman en «otros tipos · N» (no se esconde el recuento, no se pinta la constante).
- Revisor de código (Fable) y auditoría de UX (Fable): aprobaron con cambios; aplicados los medios (ver commits b047858 y
  0510cbc). El primer intento de despliegue paró por tres pruebas de `ads-compat` que pasan aisladas (inestables en la
  batería completa); el segundo pasó 2.375 de 2.375.

## Qué verificar manualmente
- Hoy: Urgente en filas con la primera abierta; «Cómo se resuelve» plegado; la línea de avisos apagados.
- Pantalla de un hallazgo: «Cómo se resuelve» abierto.
- Resumen de una cuenta: la línea de «Detalle atrasado / parcial» solo cuando toca; Recomendaciones sin códigos en crudo.
- Cartera: bajo el ritmo, solo «faltan días» o «vs. presupuestos»; el resto en «detalle».
- Que Eury diga si ahora agobia menos (los presupuestos de palabras se calibran con ella).

## Pendientes detectados
- **Siguiente tanda del plan:** en el Resumen, los hallazgos de la cuenta siguen enteros (`estado-view.tsx`): siete
  «Página de destino caída» repiten «comprueba la cuenta» ocho veces; pasarlos a filas como en Hoy. Índice y filas
  duplicados en Hoy a 1024 px o más (decisión de diseño). Ayudas «(?)» de más de 40 palabras. Plegables de Cartera solo en
  la excepción. Una palabra y un color para «sin comprobar». La frase de 78 palabras de la Cartera
  (`cartera-panel.tsx`, «cuenta(s) sin novedad… señales de riesgo de baja»). Estado vacío de la cuenta sin aviso de
  «sin comprobar».
- **Piezas compartidas con mayúsculas** (`.data-table th` en `globals.css`, `KpiCard`): necesitan el OK de Enric.
- **Pruebas inestables:** `tests/simulacion-mes-agencia.test.ts` (falla 1 de cada 3 veces con aserciones distintas) y
  `tests/ads-compat.test.ts` (3 fallos en una batería completa, verde aislada). Pueden parar un despliegue sin motivo.
- La medida de referencia es 1440×900; la ventana real fue 1707×791 (las cifras antes y después son comparables entre sí).
- Mapa Visual: sin cambios de procesos (solo presentación); la comprobación pasó.
