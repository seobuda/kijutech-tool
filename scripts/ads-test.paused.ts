// Ejecución voluntaria en un contenedor local sin worker. No carga tests/setup.ts.
import { it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, client } from '@/lib/db/drizzle';
import { tenants } from '@/lib/db/schema';
import { inspectPausedAccount } from '@/lib/ads/preview/paused-review';
import { trialTarget } from '@/lib/ads/execution/trial-target';

it('comprueba por API la cuenta pausada sin autorizar cambios',async()=>{
  const {ADS_TRIAL_CUSTOMER:trial,ADS_ANALYSIS_CUSTOMER:analysis,ADS_TEST_TENANT:slug}=process.env;
  try {
    const url=new URL(process.env.POSTGRES_URL!);
    if(url.hostname!=='ads17_db'||url.pathname!=='/kiju_ads_test_f65e084d'||url.search||
       !slug||!trial||!trialTarget({trial,analysis},trial))throw Error('Ámbito de laboratorio no válido');
    const [scope]=await db.select({id:tenants.id}).from(tenants).where(eq(tenants.slug,slug));
    if(!scope)throw Error('No existe la organización local');
    const report=await inspectPausedAccount(scope.id,trial,trial,'').catch(()=>null);
    if(!report)throw Error('No se pudo verificar una cuenta real accesible con todas sus campañas pausadas.');
    if(report.checks.length!==65||report.checks.some(c=>!c.reason))throw Error('Estado de aislamiento inesperado');
    console.log('Campañas pausadas verificadas',report.count,'· Operaciones bloqueadas sobre originales',report.checks.length);
  } finally {await client.end()}
});
