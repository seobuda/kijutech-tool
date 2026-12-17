import { handleStageEventRequest } from '@/lib/ads/stages/webhook';
import { ingestStageEvent } from '@/lib/ads/stages/store';

// Eventos de etapa de GoHighLevel para Ads (ADS-17-HOOK). La llama GoHighLevel, no un navegador: no hay sesión. Abren la
// puerta la firma Ed25519 de Marketplace (X-GHL-Signature) o el secreto Bearer propio de cada cliente (workflow); el
// contrato completo está en lib/ads/stages/webhook.ts. Apagada salvo ADS_GHL_EVENTS_ENABLED=1. El cliente y la cuenta
// salen de la subcuenta (locationId) en el almacén, que también comprueba el secreto: nada de tenant en la URL.
// Solo guarda el evento; no escribe en GoHighLevel ni en Google Ads.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return handleStageEventRequest(request, { ingest: ingestStageEvent });
}
