# Sistema visual con valores

Pila: Tailwind 4 + shadcn/ui, fuente Geist, tokens en `app/globals.css`. Esto **no** crea tokens nuevos: fija qué clases
existentes se usan para cada papel. Cambiar `app/globals.css` o `components/ui/` es decisión de Enric.

## 1. Tipografía

| Papel | Clases | Ejemplo |
|---|---|---|
| Título de página (uno) | `text-2xl font-semibold tracking-tight` (lo pone `PageHeader`) | «Flippo» |
| Cifra destacada | `text-2xl font-semibold tabular-nums` | «3.498 €» |
| Título de bloque | `text-[15px] font-semibold` (lo pone `Section`) o `text-sm font-semibold` dentro de un panel | «Ritmo del mes» |
| Cuerpo, celdas, filas | `text-sm` (14 px), `text-foreground` | «comida para perros» |
| Etiqueta de cifra, cabecera de columna | `text-xs font-medium text-muted-foreground` sin mayúsculas | «Gasto», «CPL» |
| Metadato (fecha, origen, nota de una línea) | `text-xs text-muted-foreground` | «hoy 01:29» |

- **Retirados**: `text-[10px]`, `text-[11px]`, `text-[13px]`, `text-[18px]`, `text-[26px]` y `uppercase tracking-*` en
  rótulos. Al tocar un archivo que los tenga, se cambian a la fila equivalente de esta tabla.
- **Peso**: `font-semibold` para títulos y cifras; `font-medium` para etiquetas activas y nombres en filas; normal para
  el resto. Nunca `font-bold` en interfaz de trabajo.
- **Contraste**: tres niveles como mucho (primer plano, normal, apagado). El apagado es para metadatos, no para frases que
  hay que leer.
- **Frases en 12 px**: ≤ 40 palabras por vista. La letra de 12 px es para etiquetas y metadatos de pocas palabras; una frase
  que hay que leer va a 14 px o se quita.
- Líneas de prosa de menos de 80 caracteres (`max-w-prose` o `max-w-2xl`).

## 2. Espaciado (escala de Tailwind, base 4 px)

| Relación | Valor | Clases |
|---|---|---|
| Icono ↔ etiqueta, cifra ↔ su nota | 4-6 px | `gap-1`, `gap-1.5`, `mt-0.5`, `mt-1` |
| Elementos dentro de un bloque | 8-12 px | `gap-2`, `gap-3`, `space-y-2` |
| Relleno de un panel o tarjeta | 16 px (compacto 12) | `p-4` (`p-3`) |
| Entre bloques de una vista | 24 px | `gap-6`, `space-y-6` |
| Entre grupos de bloques | 32 px | `mt-8` |

Regla de proximidad: el título de un bloque, más cerca de su contenido que del bloque anterior. Sin valores arbitrarios
(`p-[13px]`).

## 3. Densidad

| Contexto | Fila | Relleno de celda |
|---|---|---|
| Tabla de trabajo (Cartera, Datos, Rendimiento) | 36-40 px | `px-3 py-2` |
| Lista de la bandeja (Hoy) | 1 línea, 40-48 px | `px-3 py-2.5` |
| Formularios y ajustes | cómodo, 44 px por control | `py-3` entre campos |

Los avisos, ayudas y validaciones mantienen espaciado cómodo aunque la tabla sea compacta.

## 4. Color (tokens existentes)

| Significado | Texto | Fondo suave | Cuándo |
|---|---|---|---|
| Actuar (error, urgente, mal) | `text-destructive` | `bg-destructive-soft` | Solo si hay algo que hacer |
| Vigilar | `text-warning-strong` | `bg-warning-soft` | Desviación sin urgencia |
| Bien comprobado | `text-success` | `bg-success-soft` | Con moderación: el silencio también es «bien» |
| Informativo | `text-info` | `bg-info-soft` | Novedad neutra |
| Sin comprobar, sin dato | `text-muted-foreground` | `bg-muted` | Siempre gris, nunca verde |
| Acción principal, enlace, selección | `text-brand` / botón primario | — | Un acento por bloque |
| Series de gráficas | `--chart-1` … `--chart-5` | — | El mismo color para la misma serie en toda la app |

- Nunca solo color: icono (`lucide-react`, 16 px) o palabra.
- No codificar magnitud con color: para «cuánto», longitud (barra); el color, para el estado.
- El color de un delta depende de si subir es bueno (CPL al alza = rojo).
- Más de 5-6 indicadores de estado en una vista es ruido.

## 5. Superficies

- Panel: `rounded-xl border bg-card` + `p-4`. Sombra solo `shadow-xs` si ya la lleva la pieza común.
- Dentro de un panel no hay otro panel: se separa con espacio o con `border-t` / `divide-y`.
- Una sola ayuda de seguimiento en tablas: bordes finos **o** resaltado al pasar el ratón, no las dos con cebra.

## 6. Excepciones heredadas (piezas compartidas que esta skill no puede cambiar sola)

Cambiar `app/globals.css` o `components/ui/` es decisión de Enric. Mientras no decida, estas piezas se usan tal cual y no
cuentan como hallazgo; lo nuevo no las imita:

| Pieza | Qué hace | Choca con |
|---|---|---|
| `.data-table th` (`app/globals.css`) | Cabecera en mayúsculas | «Sin mayúsculas» |
| `KpiCard` (`components/ui/kpi.tsx`) | Etiqueta en mayúsculas | «Sin mayúsculas» |
| `StatCard` (`components/ui/page.tsx`) | Etiqueta `text-sm` | Etiqueta de cifra en `text-xs` |
| `EmptyState` (`components/ui/page.tsx`) | Título `text-base` | Escala de cuatro tamaños (cuenta como quinto permitido) |

Lo que sí es del módulo y se corrige al tocarlo: `SectionLabel` de `app/(dashboard)/dashboard/ads/_ui/panel.tsx` (11 px en
mayúsculas) y los `text-[Npx]` de la carpeta de Ads.
