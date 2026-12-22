# Ads v2 · Lateral, selector y barra general

ADS-V2-N2, base `b2ea19a4991bbe08b813f4889a746e18dd52d4be`, con contrato N1 integrado posteriormente en `2a31e23e`. Riesgo medio. Tres propuestas Opus 5.6 con propiedad disjunta: lateral, selector y barra general. Codex integra y corrige. Sin publicación ni acciones externas de Ads.

## Construcción

Lateral de 240 px con los dos modos del catálogo, indicadores recibidos por props, estado desconocido distinto de cero, tipo explícito y tarjeta de cuenta simulada cuando corresponde. El componente no consulta datos ni inventa enlaces. Selector sobre una lista ya autorizada, búsqueda por nombre y número, carga, error y vacío separados, cierre y recuperación de foco previstos con Radix.

Barra general de 60 px solo dentro de Ads. Conserva los destinos principales y sus hijos por rol; accesos directos a Ads y Proyectos SEO cuando existen en el menú autorizado. No modifica la preferencia guardada. Los destinos restantes se alcanzan por sus desplegables. Menú móvil, controles de cabecera y menús portados adaptados a 44 px.

El tema oscuro se encapsula en el shell de Ads y se propaga a los menús portados y a la paleta mediante una prop de estilo opcional, sin importar el módulo Ads desde el núcleo. Fuera de Ads se mantiene el comportamiento anterior. Se incluye Inter variable normal y su licencia OFL desde [Google Fonts](https://github.com/google/fonts/tree/main/ofl/inter), con origen y hash en `public/fonts/inter/README.md`. La fuente se sirve localmente; no requiere abrir la red del preview.

## Contraste con el diseño

El arquitecto detectó diferencias en la primera propuesta: iconos añadidos a las entradas, color activo incorrecto, tarjeta más alta y pérdida de la distinción de Responsable. Corregidas contra `Nav.dc.html`: entradas de texto sin iconos, selección gris, nombre/tipo compartiendo fila, Responsable azul y escala tipográfica del diseño. Estos rótulos propios del nuevo diseño se centralizan en CSS local; los controles de 40 px del ejemplo se elevan a 44 px por R13. No se modifican las pruebas para ocultar fallos.

También se corrigieron el tipo del contador del shell, el destino real de SEO, los roles incompletos de la propuesta, la duplicación de `aria-current`, el tema de los portales y el tamaño de controles móviles. La revisión de código inicial y la supervisión estática posterior no encuentran bloqueantes en sus respectivos alcances.

## Evidencia y límites

46 pruebas de renderizado, filtro y patrones aprobadas en Docker. El primer TypeScript detectó dos accesos sin estrechar correctamente el estado de cuentas; corregidos con comprobación explícita de `ready`, repetición con salida 0. Otras 106 pruebas de navegación, roles, ayuda, perfiles y arquitectura aprobadas. Revisión independiente del delta final aprobada. Por HTTP, el preview sirve la fuente local (200, `font/ttf`, 876.576 bytes) y el acceso (200, HTML). SSR y HTTP no acreditan clics, tamaños, contraste, foco ni fuente efectivamente renderizada. Global N2 y navegador pendientes.

El lateral y el selector **no están montados** en los layouts de Ads. La barra general sí está integrada en código. Antes de montar el lateral faltan la fuente común de datos D12, destinos funcionalmente equivalentes y acciones reales de ayuda e IA. Se conservan las pestañas actuales mientras esas funciones no tengan reemplazo; no se activan enlaces incompletos.

## Criterios de la especificación aún abiertos

- [ ] «No queda ninguna pestaña de sección en la parte superior del módulo».
- [ ] «El menú cambia de modo al entrar y salir de una cuenta, y la entrada activa queda marcada»: contrato y componente probados, falta recorrido integrado.
- [ ] «Todos los contadores salen de una única fuente (ver D12)».
- [ ] «En pantallas estrechas el menú se apila encima del contenido»: preparado, falta comprobación visual integrada.
- [ ] «Las rutas antiguas redirigen a la pantalla nueva equivalente (tabla de la sección 6)».

La revisión del navegador interno continúa bloqueada por falta de herramienta de interacción expuesta en esta sesión. Abrir el panel mediante `open_in_codex` no acredita sesión ni carga. Esta limitación no se presenta como aceptación del diseño ni como cierre de las 19 pantallas.
