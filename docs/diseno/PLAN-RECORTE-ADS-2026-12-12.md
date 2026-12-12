# Plan de recorte de Google Ads: Hoy, Resumen y Cartera (12 dic 2026)

Auditoría del agente `arquitecto-producto` (Fable 5.2, con las skills `contenido-interfaz` y `diseno-visual` precargadas),
solo leyendo código. Línea base medida: `INVESTIGACION-SKILLS-DISENO-2026-12-12.md` §1. Construye Opus 5.5 por tandas.

Decisiones: Q quitar · A acortar · D convertir en dato · P plegar · U decir una vez · M mantener.

## Tanda 1 (sin preguntas a Enric)

| ID | Dónde | Cambio |
|---|---|---|
| H1 | `finding-card.tsx` (guía) | «Por qué importa» y «Qué hacer» plegados en un `<details>` «Cómo se resuelve», sin rótulos en mayúsculas ni caja; abierto solo en el detalle del hallazgo (`guideOpen`) |
| H2 | `hoy-views.tsx` | Urgente y Vencido en filas compactas (`URGENTE_COMPACTO`); la primera urgente nace abierta. Cambia la decisión G1 del piloto |
| H3 | `finding-card.tsx` | Sin el rótulo «Dónde y con qué cifras»; la evidencia, en color normal |
| H8 | `hoy-franja.tsx`, `hoy-views.tsx`, `estado-view.tsx` | Fuera las frases «eso no es todo bien» repetidas: el estado gris «sin comprobar» ya lo dice |
| H11, H13, H14 | `finding-card.tsx`, `glossary.ts` | Fuera los paréntesis junto a botones y la pista de «Visto»; «Incluye: …» |
| H12 | `finding-card.tsx` | Insignia «sin comprobar» corta; la fecha, en los metadatos |
| H19, H21 | `page.tsx`, `_ui/figure-row.tsx`, `_ui/metric-card.tsx` | «SIMULADO» en una frase; «dentro de lo normal» → «normal» |
| R3 | `resumen-panel.tsx` | «La última descarga buena…» una vez al inicio del panel, no al pie de cada tarjeta |
| R4, R5 | `resumen-panel.tsx` | Ayuda de campañas sin disculpa; el periodo, en la cabecera de la tarjeta |
| R7 | `resumen-panel.tsx`, `resumen-panel-rules.ts` | Ningún código de Google en crudo: «Otros tipos · N» y traducciones nuevas |
| R16 | `datos/datos-ui.tsx` | Fuera la nota bajo el gráfico |
| R22 | `resumen-panel.tsx` | Errores y vacíos cortos |
| C1-C4 | `cartera/cartera-table.tsx` | Celdas sin frases: «Sin presupuesto 18 %», «base 55 €», ritmo con sublínea solo por excepción, auditoría corta |
| Pulir | `_ui/panel.tsx` y otros | `SectionLabel` sin mayúsculas (14 px semibold); `text-[26px]` → `text-2xl`; `text-[10px]`/`[11px]` → `text-xs` |

## Tanda 2 (hecha el 12 dic 2026, rama `feature/ads-recorte-tanda2`)

El detalle de los IDs antiguos no se guardó; el agente `arquitecto-producto` (Fable) rehízo la lista sobre el código
(serie nueva T2-H, T2-R, T2-C y T2-X). Hecho:

- **Hoy:** «Pendiente aparte» en lista; ayudas de las cuatro tarjetas ≤ 40 palabras; «Datos al día» sin repetir «N de M
  cuentas comprobadas»; errores en una frase; «En seguimiento» como sección; titular y vacíos cortos; respuestas del
  hallazgo más cortas; tareas propuestas; gravedad por icono. **Una sola lista** (decisión de Enric): fuera la lista
  lateral; quedan la tira de avance y el salto al siguiente (`BandejaAvance`). La franja de cuatro tarjetas **se queda
  como está** (decisión de Enric).
- **Resumen:** hallazgos en filas con el primero abierto (también los cerrados); vacío gris si hay reglas sin comprobar;
  sin «comprueba la cuenta» en la ficha; sin la nota del selector ni la de ritmo bajo Gasto; ayudas de PMax, auditoría,
  recomendaciones, nivel de calidad y páginas de destino ≤ 40 palabras; «normal» en vez de «dentro de lo normal»; «Otras
  redes» en vez del código; vacíos y notas cortos.
- **Cartera:** frescura a la vista; sin descripción de pantalla; sin la nota del selector; ayuda de la tabla corta; tira
  sin «las monedas no se suman» (queda al pie de la tabla); rótulo del panel solo para lectores de pantalla; sin los tres
  pies a `#cuentas`; motivos de «Necesitan atención» cortos; resumen semanal plegado y sin la frase de 78 palabras.
- **Transversal:** «sin comprobar» gris con icono en hallazgos, vigilancia y filtro de la Cartera.
- **Pruebas:** trinquetes en `tests/ads-ux-patrones.test.ts`.

**No hecho en la tanda 2:** T2-R21 (pies «Ver…» a la cabecera de cada tarjeta: hay que verlo pintado a 1024 px) y el
recuento de prosa pintada por vista en `tests/ads-ux-vistas.test.ts` (hay que calibrar la línea base ejecutando las pruebas).
Preguntas nuevas: una sola palabra («sin comprobar») en todo el módulo, incluidos avisos y `lib/ads` (55 literales); tira de
8 cifras en 4 + 4.

## Tandas siguientes (detalle en la auditoría; resumen)

- **Hoy:** H4 modo sombra (una línea o insignia: decisión de Enric), H5-H7, H9-H10 (fila de una línea con gravedad por
  icono), H15-H18, H20, H22-H23 (ayudas «(?)» de más de 40 palabras).
- **Resumen:** R1-R2 (hallazgos compactos y encima del panel), R6, R8-R15, R17-R21, R23 (pies «Ver…» a la cabecera),
  R24-R28; tira de 8 cifras en 4 destacadas + 4 secundarias.
- **Cartera:** C5-C15 (nota de la tira, rótulo en mayúsculas, ritmo, frescura visible, vacíos).
- **Pruebas:** contar prosa en `tests/ads-ux-vistas.test.ts` (prosa fija frente a prosa de datos), trinquete de
  `text-[Npx]`/`uppercase` y de «eso no es», ningún código en crudo.

## Preguntas para Enric

1. Resumen: ¿se retiran «Ideas rápidas», «Cambios en la cuenta», «Redes» y el bloque «Campañas» del final (repetido), y
   suben los hallazgos encima del panel? **Enric, 12 dic: se quedan de momento.**
2. Hoy: con filas de una línea, la lista de la izquierda y la de la derecha dicen lo mismo. ¿Una sola lista (recomendado),
   solo el hallazgo elegido a la derecha, o las dos?
3. Hoy: ¿la franja de cuatro tarjetas (~300 px) adelgaza a una tira de una línea? Revierte parte del pedido del 4 dic.

## Lo que no cambia

Acciones de servidor, permisos (`canEdit`, `canGolden`), `role="status"`, identificadores `h-<id>`, eventos de la bandeja,
`?detalle=1`, reglas, consultas, esquema y migraciones. Nada en `components/`, `app/globals.css` ni `nav.ts`.
