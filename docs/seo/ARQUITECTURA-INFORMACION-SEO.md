# Arquitectura de información del proyecto SEO (13 dic 2026)

Dónde va cada cosa dentro de un proyecto SEO. Diseño completo: `DISENO-PANEL-METODOLOGIA-2026-12-13.md`. Aplica lo aprendido
en Google Ads (`docs/ads/ARQUITECTURA-INFORMACION-ADS.md`, `docs/diseno/APLICAR-AL-RESTO.md`).

## La columna vertebral: la metodología

Las 7 fases (`lib/seo/metodologia/rules.ts`) son el orden en que trabaja un SEO y el orden del Resumen:

| # | Fase | Dónde se trabaja | Hecha cuando |
|---|------|------------------|--------------|
| 1 | Investigación del negocio | Análisis → Expediente | La ficha del negocio está confirmada |
| 2 | Competencia | Análisis → Palabras y temas → Competencia | Hay competidores confirmados y ninguno por revisar |
| 3 | Palabras clave | Análisis → Palabras y temas | Hay temas del mapa (o demanda con volumen si Search Console no tiene historial) |
| 4 | Web | Análisis → Salud técnica | Hay rastreo de menos de 30 días (o el proyecto no tiene web) |
| 5 | Search Console, Analytics y posiciones | Resultados → Leads y visitas | Search Console con datos y posiciones medidas |
| 6 | Plan de mejora | Plan → Plan de servicio | Plan de servicio aprobado |
| 7 | Estrategia de contenido | Plan → Estrategia | Estrategia del trimestre activa |

## Navegación (6 pestañas, por momento del trabajo)

- **Resumen**: ¿cómo va y qué hago ahora? Tira de 5 cifras → «Ahora» + Metodología → una tarjeta por fase.
- **Análisis**: Expediente · Palabras y temas · Salud técnica · Autoridad.
- **Plan**: Plan de servicio · Estrategia · Plan de mejora.
- **Contenido**: Briefs y artículos.
- **Local**: ficha de Google, reseñas y mapa por zonas.
- **Resultados**: Leads y visitas · Posiciones · Asistentes de IA.
- «Editar proyecto» (web, Search Console, horas) a la derecha, siempre.

Ninguna ruta cambió al reagrupar: las secciones son las mismas carpetas de `app/(dashboard)/dashboard/projects/[projectId]`.

## Reglas para pantallas nuevas del SEO

- Una sección nueva entra en `SECTIONS` de `seo-nav.tsx`; un grupo no pasa de 4 secciones (prueba).
- Sin párrafo en `PageHeader` en el Resumen; las cabeceras de las sub-vistas se recortan en la siguiente tanda.
- Estados honestos con icono y palabra («sin datos suficientes», «sin web», «no se pudo cargar»), nunca un 0 falso.
- Lo que espera a una persona va en «Ahora» con su enlace; lo didáctico, plegado.
- El SEO no importa piezas de Ads ni de Web (barreras de arquitectura): lo común va a `components/ui` o a `lib/core`.
