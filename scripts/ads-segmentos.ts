// Entrada exclusiva por tubería desde server-status.sh --ads-segmentos.
// No se escribe el informe en disco ni se devuelve la entrada en los errores.
import { readFileSync } from 'node:fs';
import { observedSummary } from '@/lib/ads/execution/observed-summary';

try {
  const raw=readFileSync(0,'utf8');
  if(raw.length>1024*1024)throw Error();
  const data=JSON.parse(raw);
  const result=observedSummary(data);
  if(!result)throw Error();
  console.log(JSON.stringify({from:data.from,to:data.to,...result}));
} catch {
  console.error('Informe ausente, incompleto o incompatible. No se genera un diagnóstico.');
  process.exitCode=1;
}
