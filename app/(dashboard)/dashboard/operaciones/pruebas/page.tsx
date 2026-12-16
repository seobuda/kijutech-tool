import { requirePagePermission } from '@/lib/auth/permissions';
import { ensureSimEnvironment, simChats } from '@/lib/operaciones/sim/env';
import { getScenarioOverview, getSimChat } from '@/lib/operaciones/sim/runner';
import { listTestRequests } from '@/lib/operaciones/sim/requests';
import { listPromoInbox } from '@/lib/operaciones/sim/promo-club';
import { PruebasView } from './pruebas-view';

export const dynamic = 'force-dynamic';

// Sistema → Pruebas: escenarios simulados de punta a punta en el entorno de pruebas aislado, con su último resultado,
// y el Telegram simulado para ver lo que se probó (o probar a mano). Solo administración.
export default async function PruebasPage() {
  const user = await requirePagePermission('admin');
  const env = await ensureSimEnvironment(user.tenantId);
  const chats = simChats(env.simTenantId);
  const [scenarios, messages, requests, promoInbox] = await Promise.all([
    getScenarioOverview(user.tenantId),
    getSimChat(env.simTenantId, chats[0].chatId),
    listTestRequests(user.tenantId),
    listPromoInbox(user.tenantId)
  ]);
  return (
    <PruebasView
      initialScenarios={scenarios}
      initialMessages={messages}
      initialRequests={requests}
      initialPromoInbox={promoInbox}
      promoDraftScope={`t${user.tenantId}-u${user.id}`}
      chats={chats.map((c) => ({ key: c.key, name: c.name, role: c.role }))}
    />
  );
}
