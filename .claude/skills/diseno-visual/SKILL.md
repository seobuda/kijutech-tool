---
name: diseno-visual
description: Diseño visual (UI) de las pantallas del panel - jerarquía tipográfica con valores concretos, escala de espaciado, color con significado, densidad para expertos, anatomía de tarjetas de cifra, filas, paneles y tablas, y gráficas. Úsala al construir o retocar el aspecto de una pantalla, componente, tabla, tarjeta o gráfica, y cuando una pantalla se vea plana, «todo igual» o sin un punto donde mirar. Complementa a contenido-interfaz (cuánto texto) y a arquitecto-producto (qué va y dónde).
argument-hint: "plan|construir|pulir <pantalla o componente>"
---

# Diseño visual

Origen: el 12 dic 2026 Eury y Enric vieron Google Ads «agobiante». Además del exceso de texto (skill `contenido-interfaz`),
la jerarquía es plana: en Ads hay 502 `text-xs` y 487 `text-sm` frente a 14 usos de cualquier tamaño mayor, siete tamaños
arbitrarios (`text-[10px]`, `[11px]`, `[13px]`, `[15px]`, `[18px]`, `[26px]`…) y rótulos en mayúsculas que los principios ya
rechazaban. Casi todo mide 12-14 px en gris: nada destaca y todo parece texto. Esta skill da valores, no adjetivos.

Argumentos (si la skill viene precargada en un agente, no hay argumentos: sigue la tarea recibida): `$ARGUMENTS`

Las referencias están en `.claude/skills/diseno-visual/referencia/`.

## 1. Qué tipo de pantalla es

Decide antes de pintar (cambia densidad y orden):
- **Operativa** (Hoy, bandeja, Términos): ¿qué hago ahora? Lista compacta, una acción por fila, el detalle a un clic.
- **Panel** (Resumen de la cuenta, Cartera arriba): ¿cómo está? Cifras con contexto arriba a la izquierda, gráficos de
  forma, cero prosa.
- **Tabla de trabajo** (Cartera, Datos, Rendimiento): comparar y ordenar. Densidad alta, filas de 36-40 px.
- **Formulario o ajuste** (Ajustes, Acuerdo): rellenar bien una vez. Espaciado cómodo, ayuda junto al campo.

## 2. Sistema (valores en `referencia/sistema.md`)

- **Una sola columna izquierda y un solo tema en toda la plataforma** (regla de Enric, `CLAUDE.md`). Se diseña y se mira en
  claro y en oscuro: el tema lo elige la persona, y ninguna pantalla lo fuerza ni redefine colores, letra o fondo.
- **Un relleno que transmite un dato** (barra, marca, línea) llega a 3:1 en los dos temas; el texto, a 4,5:1. `warning` como
  relleno no llega en claro.
- **Cuatro tamaños de letra y tres niveles de contraste por pantalla.** 24 px (cifra destacada, título de página), 15/14 px
  semibold (título de bloque), 14 px (cuerpo, celdas), 12 px (metadatos). Nada de 10, 11, 13, 18 o 26 px sueltos.
- **Jerarquiza con peso y color antes que con tamaño.** Primario `text-foreground` (títulos, cifras, lo accionable),
  secundario `text-foreground/80` o normal, terciario `text-muted-foreground` (metadatos). **La letra de 12 px y el gris
  apagado son para etiquetas y metadatos cortos, no para frases**: ≤ 40 palabras por vista en frases de 12 px o menos.
- **Espaciado de la escala de Tailwind, sin valores arbitrarios**: 4-8 px dentro de un componente, 12-16 px entre
  elementos de un bloque, 24-32 px entre bloques. El título, más cerca de su contenido que del bloque anterior.
- **Bordes finos para agrupar; la sombra solo para lo que flota** (menús, diálogos). Ninguna tarjeta dentro de otra.
- **Color con significado y escaso**: neutros para el cromo; el acento de marca solo para la acción principal, el enlace y
  la selección; rojo actuar, naranja vigilar, verde bien comprobado, gris sin comprobar, azul informativo. Nunca solo color.
- **Lo que va bien, callado** (gestión por excepción): sin punto verde en cada fila; el recuento basta.
- Solo tokens de `app/globals.css` (prueba AP-11). Iconos de `lucide-react` a 16 px junto a su etiqueta, nunca solos.

## 3. Anatomía de las piezas (detalle en `referencia/anatomia.md`)

Tarjeta de cifra, fila de lista o de hallazgo, panel con título y pie, tabla de trabajo, insignia de estado, cabecera de
entidad. **Panel denso** (excepción escrita, como el Resumen de la cuenta): ≤ 8 cifras en la tira, ≤ 4 pantallas de alto a
1440×900 en la vista por defecto, el mismo presupuesto de prosa que cualquier vista y rótulos de grupo sin mayúsculas. Antes de crear una pieza, mira si ya existe en `components/ui/` o en `app/(dashboard)/dashboard/ads/_ui/`.

## 4. Modos

### `plan <pantalla>`
Antes del código, en texto:
1. Tipo de pantalla (§1) y su pregunta (de `lib/ads/vistas.ts` si es Ads).
2. **Punto focal**: qué se ve primero y por qué.
3. Boceto ASCII de arriba abajo, con el tamaño y el peso de cada nivel y los bloques que caben sobre el pliegue a 1440×900.
4. Piezas existentes que se reutilizan; piezas nuevas (dentro de la carpeta del módulo).
5. Qué se quita respecto a la versión actual (siempre al menos una cosa).

### `construir`
Aplica el sistema. Al acabar, **comprueba en captura** con `revision-visual`: el código no enseña la jerarquía.

### `pulir <pantalla>`
Pasada de sustracción y alineación: tamaños fuera de escala, valores arbitrarios, grises en exceso, bordes y fondos
redundantes, iconos sin etiqueta, desalineaciones, mayúsculas decorativas. Entrega lista «archivo:línea → cambio».

## 5. Rechazar

**Una columna de navegación propia de un módulo** · **un tema, una paleta o una letra propios de un módulo** · rejilla de
tarjetas idénticas para todo · tarjetas dentro de tarjetas · rótulos en MAYÚSCULAS espaciadas · más de cuatro
tamaños de letra · gris sobre fondo de color · cebra + bordes + resaltado a la vez · minigráficas sin pregunta · donuts
y tartas para más de 3-4 partes · semáforos solo de color · decimales de más · degradados, cristal, sombras duras · emoji
como icono · iconos sin etiqueta.

## 6. Lista de comprobación

- [ ] Como mucho 4 tamaños de letra en la pantalla, todos de la escala; ningún `text-[Npx]` nuevo.
- [ ] Un punto focal que se sigue viendo con la prueba de desenfoque (`revision-visual`).
- [ ] Frases en letra ≤ 12 px: ≤ 40 palabras por vista (las etiquetas cortas no cuentan).
- [ ] Espaciado de la escala; ninguna tarjeta dentro de otra; sombras solo en lo que flota.
- [ ] Color con significado, siempre con icono o palabra; lo que va bien, sin indicador.
- [ ] Cifras a la derecha con `tabular-nums`; unidades en la cabecera.
- [ ] Ningún rótulo en mayúsculas por CSS nuevo (las excepciones heredadas, en `sistema.md` §6).
- [ ] Capturas revisadas a 1440 y 1024 px (y 390 si se usa en móvil).
- [ ] Vista en claro y en oscuro, con la columna global abierta y contraída, sin otra columna de menú al lado.

## 7. Referencias

| Archivo | Ábrelo cuando… |
|---|---|
| `referencia/sistema.md` | Siempre al construir: escala tipográfica, espaciado, color y densidad con clases de Tailwind |
| `referencia/anatomia.md` | Vas a pintar una tarjeta de cifra, una fila, un panel, una tabla o una insignia |
| `referencia/graficas.md` | Hay o se plantea una gráfica o una barra de reparto |
| `referencia/fuentes.md` | Quieres saber de dónde sale un valor |
