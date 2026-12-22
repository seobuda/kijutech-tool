# Ads v2 · Contrato de navegación

ADS-V2-N1, rama `codex/ads-v2`, base `feb306e7b64eb8fde491965ab1f90c84dd5124b8`. Riesgo medio. Incremento previo a la integración visual: no activa rutas ni sustituye pantallas. Opus 5.6 propone; Codex integra y valida. Referencias: especificación §§3, 6 y 9 y pantalla `Nav.dc.html` entregadas por Enric.

## Fase 1: catálogo y tipos

Nueve entradas globales y once de cuenta, con los grupos, orden y textos especificados. «Cambios por revisar» conserva entrada propia. Las tres entradas globales y dos de cuenta del grupo Responsable requieren admin. Los contadores son claves tipadas, sin cifras de ejemplo. La identidad distingue contactos, tienda y tipo desconocido; el texto «Por qué» no infiere el tipo.

Archivos: `_navigation/types.ts`, `_navigation/catalog.ts` y `tests/ads-v2-nav-catalog.test.ts`. Seis pruebas puras aprobadas en Docker. Revisión independiente aprobada sin hallazgos sobre estos tres archivos. Mapa: 136 pasos aprobados; índice: 110 referencias. Global: 4.580 aprobadas, dos fallos de patrones UX del incremento D2 y 216 omitidas. Se registra como avance sin aceptar la fase hasta corregir esos fallos. No acredita UI, datos de contadores ni autorización de servidor.

## Fase 2: destinos y estado

En preparación. Conservación del periodo solicitado, comparación desactivada, mes y filtro propio; resolución canónica y matriz legacy sin redirecciones activas. La revisión de propuestas detectó parámetros de periodo y mes incompatibles con el código real: se devuelven a Opus antes de aplicarlas. Los destinos requieren funciones equivalentes comprobadas y las rutas ambiguas conservan el acceso original.

## Arquitectura y límites

El inventario de producto confirma que el catálogo puede construirse antes de los destinos. Alternativas: activar enlaces a pantallas vacías impediría trabajar; sustituir todos los destinos de golpe mezcla dependencias; separar contrato puro, datos y componente visual permite probar cada pieza y activar solo con equivalencia comprobada. Producto exige fidelidad de grupos y funciones; ingeniería exige parámetros existentes y rutas no ambiguas; permisos exige ocultar Responsable mientras el rol sea desconocido, sin sustituir controles de servidor.

No se declara terminado el rediseño. D12, integración de la barra general y del menú contextual, las 19 pantallas, revisión visual, accesibilidad y lista §9 siguen pendientes. No se publica ni se ejecutan cambios en Google Ads.
