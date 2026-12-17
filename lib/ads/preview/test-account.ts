import 'server-only';
import { runQuery } from '@/lib/ads/client';
import { Q } from '@/lib/ads/queries';
import { connectionFor } from '@/lib/ads/settings';
import { verifiedTestPair, directTestChildren, verifiedTestManager } from '@/lib/ads/execution/test-pair';

// Comprobación técnica con registro de cupo, sin añadir la cuenta de test al descubrimiento de clientes.
// Este resultado no es un billete de escritura. Cada operación necesita su propia autorización.
export async function inspectTestAccount(tenantId:string, manager:string, customer?:string) {
  const valid=(id:string)=>typeof id==='string' && /^[0-9]{10}$/.test(id) && id!=='0000000000';
  if(!valid(manager)||(customer!==undefined&&(!valid(customer)||manager===customer))) return false;
  const {conn}=await connectionFor(tenantId);
  if(!conn||conn.tenantId!==tenantId||conn.mode==='sim') return false;
  const opts={loginCustomerId:manager};
  const m=await runQuery(conn,manager,Q.customer(),opts);
  if(!verifiedTestManager(manager,m)) return false;
  const links=await runQuery(conn,manager,Q.customerClients(),opts);
  const candidates=directTestChildren(manager,links);
  const target=customer??(candidates.length===1?candidates[0]:undefined);
  if(!target||!candidates.includes(target)) return false;
  const c=await runQuery(conn,target,Q.customer(),opts);
  return verifiedTestPair(manager,target,m,c,links);
}
