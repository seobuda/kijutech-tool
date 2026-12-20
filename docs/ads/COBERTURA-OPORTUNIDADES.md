# Oportunidades de Google Ads · Qué cubre cada vía

Se cuentan 65 casos de práctica y 59 operaciones del editor PPC. Las cifras del catálogo no representan mejoras detectadas en una cuenta. Entre las cuatro vías de asociación de recomendaciones hay 32 operaciones distintas, con solapamientos. Las filas de rendimiento dan acceso a otras 13. El resto exige revisar el contexto o usar otro flujo.

La tabla identifica accesos a la **preparación**. Además, [la detección en Resumen](../sessions/2026-12-19-ads-detecta.md) busca señales para revisar los otros 33 casos. Algunas dependen de lotes, autorizaciones o datos de terceros. Un caso sin evidencia no se propone por completar el catálogo.

**Optimización.** Google indica solo compatibilidad con la tarjeta externa. Nunca se suma a las propuestas propias. Las técnicas 48, 49 y 51 tienen además detección independiente de revisión con recursos de la cuenta. Ver [ADS-OPT-CENTRO](../sessions/2026-12-20-ads-opt-centro.md).

## Cómo interpretar las vías

- **Plan** vincula una propuesta de Planificación a opciones de cambio según su clave y, en dispositivos, la entidad. Son 15 operaciones distintas. Ver `lib/ads/plan-rules.ts`, `plan-views.ts` y `execution/guidance.ts`.
- **Alerta**, **Auditoría** y **Google** asocian opciones a un hallazgo abierto, un control o un tipo de recomendación externa. **Fila** ofrece una entrada manual desde Rendimiento. Ver `findingChange`, `auditChange`, `googleChange` y `rowChange` en `lib/ads/ppc-context.ts`. Un vínculo exige comprobar los recursos y permisos antes de actuar.
- **Manual** significa que ninguna de esas cinco vías preselecciona la operación. Puede haber evidencia en otro sitio. Por ejemplo, `preview/observations.ts` analiza días y franjas y muestra cobertura para los 65 casos. Tener datos descargados no confirma una oportunidad.
- **PPC** indica pertenencia a `PPC_IDS` de `lib/ads/ppc-types.ts`. Los casos 17, 54 y 55 siguen flujos propios en `write-actions.ts`. Para 62 a 64, consultar `stages/offline-preview.ts` y `stages/pipelines.ts`. El ensayo no confirma el envío a Google.
- **Práctica** corresponde a `trainingCases` en `lib/ads/execution/sandbox.ts`, con ejemplos de `fixture.ts` y reglas de `inspection.ts` o `detection.ts`. No implica automatización ni ejecución real.

## Inventario

| ID | Operación | Vías | Preparación | Práctica |
|---|---|---|---|---|
| 1 | Excluir franja de madrugada | Plan | PPC | Sí |
| 2 | Excluir franja horaria cara | Plan | PPC | Sí |
| 3 | Excluir día de la semana | Manual | PPC | Sí |
| 4 | Ajustar horario de recurso de llamada | Plan, Alerta, Auditoría | PPC | Sí |
| 5 | Alinear horario con atención al cliente | Manual | PPC | Sí |
| 6 | Ajustar puja por franja horaria | Manual | PPC | Sí |
| 7 | Segmentar solo presencia física | Auditoría | PPC | Sí |
| 8 | Retirar localidad segmentada | Auditoría | PPC | Sí |
| 9 | Excluir zona geográfica | Auditoría | PPC | Sí |
| 10 | Añadir zona geográfica | Plan, Auditoría | PPC | Sí |
| 11 | Ajustar puja geográfica | Auditoría | PPC | Sí |
| 12 | Añadir negativas geográficas | Auditoría | PPC | Sí |
| 13 | Añadir negativa de concordancia exacta | Fila | PPC | Sí |
| 14 | Añadir negativa de concordancia de frase | Fila | PPC | Sí |
| 15 | Excluir un término con gasto repentino | Alerta, Fila | PPC | Sí |
| 16 | Aplicar lote de negativas | Manual | PPC | Sí |
| 17 | Deshacer negativas propias | Manual | Deshacer | Sí |
| 18 | Retirar negativa ajena | Auditoría | PPC | Sí |
| 19 | Añadir palabra clave positiva | Plan, Fila | PPC | Sí |
| 20 | Pausar palabra clave | Plan, Fila | PPC | Sí |
| 21 | Restringir concordancia | Fila | PPC | Sí |
| 22 | Consolidar palabras duplicadas | Fila | PPC | Sí |
| 23 | Separar campaña de marca | Auditoría | PPC | Sí |
| 24 | Reducir puja en móvil | Plan, Fila | PPC | Sí |
| 25 | Subir puja en escritorio | Fila | PPC | Sí |
| 26 | Excluir tablet | Plan, Fila | PPC | Sí |
| 27 | Quitar socios de búsqueda | Plan, Auditoría | PPC | Sí |
| 28 | Quitar Red de Display | Plan, Auditoría | PPC | Sí |
| 29 | Excluir emplazamiento | Manual | PPC | Sí |
| 30 | Excluir aplicaciones móviles | Manual | PPC | Sí |
| 31 | Excluir marca en PMax | Manual | PPC | Sí |
| 32 | Desactivar recomendaciones automáticas | Auditoría | PPC | Sí |
| 33 | Subir presupuesto limitado | Fila | PPC | Sí |
| 34 | Reducir presupuesto de campaña cara | Fila | PPC | Sí |
| 35 | Redistribuir presupuesto | Plan, Fila | PPC | Sí |
| 36 | Frenar sobregasto | Alerta, Fila | PPC | Sí |
| 37 | Corregir infraejecución | Alerta, Fila | PPC | Sí |
| 38 | Escalar campaña rentable | Manual | PPC | Sí |
| 39 | Reducir inversión por agenda llena | Plan | PPC | Sí |
| 40 | Subir CPC máximo de grupo | Plan, Fila | PPC | Sí |
| 41 | Bajar CPC máximo de grupo | Fila | PPC | Sí |
| 42 | Subir CPA objetivo | Manual | PPC | Sí |
| 43 | Bajar CPA objetivo | Manual | PPC | Sí |
| 44 | Cambiar estrategia de puja | Plan | PPC | Sí |
| 45 | Ajustar puja de palabra clave | Fila | PPC | Sí |
| 46 | Corregir anuncio rechazado | Alerta | PPC | Sí |
| 47 | Pausar anuncio perdedor | Fila | PPC | Sí |
| 48 | Sustituir titular | Google, Fila | PPC | Sí |
| 49 | Mejorar descripción | Google, Fila | PPC | Sí |
| 50 | Añadir enlaces de sitio | Auditoría, Google | PPC | Sí |
| 51 | Añadir textos destacados | Google | PPC | Sí |
| 52 | Retirar recursos caducados | Auditoría | PPC | Sí |
| 53 | Probar variante de anuncio | Fila | PPC | Sí |
| 54 | Pausar por web caída | Manual | Pausa | Sí |
| 55 | Reanudar tras recuperar web | Manual | Reanudación | Sí |
| 56 | Pausar por formulario roto | Manual | PPC | Sí |
| 57 | Cambiar URL final | Fila | PPC | Sí |
| 58 | Probar nueva landing | Fila | PPC | Sí |
| 59 | Corregir conversiones duplicadas | Manual | PPC | Sí |
| 60 | Reemplazar señal de conversión débil | Manual | PPC | Sí |
| 61 | Excluir periodo de datos rotos | Plan | PPC | Sí |
| 62 | Importar leads cualificados | Manual | CRM | Sí |
| 63 | Importar ventas cerradas | Manual | CRM | Sí |
| 64 | Mapear una etapa del embudo | Manual | CRM | Sí |
| 65 | Ajustar objetivos por calidad de lead | Manual | PPC | Sí |
