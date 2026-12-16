'use server';

import { redirect } from 'next/navigation';
import { getUserIfAllowed } from '@/lib/auth/permissions';
import { savePrivateBriefConfig } from '@/lib/operaciones/private-brief';

const PAGE = '/dashboard/operaciones/informes?vista=parte';

export async function savePrivateBriefAction(formData: FormData) {
  const user = await getUserIfAllowed('admin');
  if (!user) redirect('/dashboard?sin_permiso=admin');
  const sources = Array.from({ length: 3 }, (_, index) => ({
    personId: String(formData.get('person-' + index) ?? '').trim(),
    threadId: String(formData.get('thread-' + index) ?? '').trim(),
  })).filter((source) => source.personId || source.threadId);
  let result = 'guardado';
  try {
    await savePrivateBriefConfig(user.tenantId, { enabled: formData.get('enabled') === 'on', sources });
  } catch {
    result = 'error';
  }
  redirect(PAGE + '&cierres=' + result);
}
