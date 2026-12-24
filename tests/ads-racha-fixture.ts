import type { AccountInput, ActionIn } from '@/lib/ads/finding-rules';
import { addDays } from '@/lib/ads/rules';
import { FORM, days, input } from './ads-senales-fixture';

/** La cuenta vista el día `hoy`, con 200 días descargados, 40 clics al día y las conversiones de cada acción según `conv`. */
export function foto(accountId: string, hoy: string, conv: (day: string, action: ActionIn) => number, actions: ActionIn[] = [FORM]): AccountInput {
  const ds = days(200, addDays(hoy, -1));
  return input({
    accountId,
    today: hoy,
    now: new Date(`${hoy}T15:00:00Z`),
    accountType: 'contactos',
    covered: new Set(ds),
    actions,
    daily: ds.map((day) => ({ campaignNativeId: '1', day, cost: 50, impressions: 1000, clicks: 40, conversions: actions.reduce((s, x) => s + conv(day, x), 0) })),
    conversions: ds.flatMap((day) => actions.map((x) => ({ conversionAction: x.resourceName, day, conversionsByConvDate: conv(day, x) })))
  });
}
