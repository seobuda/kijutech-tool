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
   suben los hallazgos encima del panel?
2. Hoy: con filas de una línea, la lista de la izquierda y la de la derecha dicen lo mismo. ¿Una sola lista (recomendado),
   solo el hallazgo elegido a la derecha, o las dos?
3. Hoy: ¿la franja de cuatro tarjetas (~300 px) adelgaza a una tira de una línea? Revierte parte del pedido del 4 dic.

## Lo que no cambia

Acciones de servidor, permisos (`canEdit`, `canGolden`), `role="status"`, identificadores `h-<id>`, eventos de la bandeja,
`?detalle=1`, reglas, consultas, esquema y migraciones. Nada en `components/`, `app/globals.css` ni `nav.ts`.
