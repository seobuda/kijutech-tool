// Módulo Google Ads · ensayo de cambios en Planificación (ADS-17-EXECUI). Contratos de integración.
//
//  - Pantalla (cliente): importa SOLO de `@/lib/ads/preview/contract` y la acción `@/lib/ads/preview/actions`. Este índice
//    arrastra el motor (`node:crypto`) y no debe llegar al navegador.
//  - Servidor: `loadRehearsal` / `loadRealRehearsal` en `@/lib/ads/preview/load` (server-only, no se reexporta aquí).
//  - Lógica pura (pruebas y otros consumidores del servidor): construir, traducir peticiones, aplicar cambios y ensayar.
export * from '@/lib/ads/preview/contract';
export { applyChanges, buildRehearsal, requestToChanges, scheduleText, type RawAccount, type RawAdGroup, type RawBudget, type RawCampaign, type RawProposal, type RawSlot, type RehearsalContext } from '@/lib/ads/preview/build';
export { EXAMPLE_SCOPE, exampleAccount } from '@/lib/ads/preview/example';
export { simulateRehearsal } from '@/lib/ads/preview/simulate';
