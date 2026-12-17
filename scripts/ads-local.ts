// Contenedor desechable, puerto publicado exclusivamente en 127.0.0.1. Sin worker ni rutas de escritura.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { tenants, users } from '@/lib/db/schema';
import { saveOAuthClient,saveDeveloperToken,saveGeneral,completeOAuth } from '@/lib/ads/settings';
import { ADS_OAUTH_CALLBACK_PATH, ADS_OAUTH_COOKIE, pkcePair, pkceCookie, clearPkceCookie, readCookie,
  signAdsState, verifyAdsState, adsAuthUrl } from '@/lib/ads/oauth';
import { localClient } from '@/lib/ads/preview/local-client';
import { trialTarget } from '@/lib/ads/execution/trial-target';
import { trialReport } from '@/lib/ads/execution/trial-report';
import { inspectPausedAccount } from '@/lib/ads/preview/paused-review';

const origin='http://127.0.0.1:3217';
async function main(){
  const {ADS_TRIAL_CUSTOMER:trial,ADS_ANALYSIS_CUSTOMER:analysis,ADS_LOCAL_PROJECT:project,ADS_LOCAL_MANAGER:manager}=process.env;
  const url=new URL(process.env.POSTGRES_URL!);
  if(!trial||!trialTarget({trial,analysis},trial)||!project||!manager||!/^\d{10}$/.test(manager)||
     url.hostname!=='ads17_db'||url.pathname!=='/kiju_ads_test_f65e084d'||url.search||process.env.BASE_URL!==origin)throw Error();
  const [user]=await db.select({id:users.id,tenantId:tenants.id,email:users.email,name:users.name}).from(users)
    .innerJoin(tenants,eq(tenants.id,users.tenantId)).where(eq(users.email,'seed@example.invalid'));
  if(!user)throw Error();
  const tenant=user.tenantId;
  let pending='',busy=false,connected=false;
  const form=randomBytes(32).toString('hex');
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://accounts.google.com");
    res.setHeader('Content-Type','text/html; charset=utf-8');
    const message=(text:string,status=400)=>{res.statusCode=status;res.end('<meta charset=utf-8><h1>Brain · Ads local</h1><p>'+text+'</p>')};
    if(req.headers.host!=='127.0.0.1:3217'||!req.url?.startsWith('/')||req.url.startsWith('//'))return message('Host incorrecto.');
    const route=new URL(req.url,origin);
    if(busy||connected)return message('Sesión en curso o ya completada.',409);
    if(req.method==='GET'&&req.url==='/'){
      res.end(`<!doctype html><html lang="es"><meta charset="utf-8"><title>Brain · Conexión local</title>
      <h1>Google Ads · Laboratorio local</h1><p>Solo lectura. Comprueba el estado de las campañas sin publicar cambios.</p>
      <form method="post" action="/connect/${form}" autocomplete="off">
      <p><label>ID del cliente local <input name="clientId" required size="55"></label></p>
      <p><label>Secreto local <input name="clientSecret" type="password" required autocomplete="new-password"></label></p>
      <p><label>Token de desarrollador, si corresponde <input name="developerToken" type="password" autocomplete="new-password"></label></p>
      <button>Continuar a Google</button></form></html>`);return;
    }
    busy=true;
    try {
      if(req.method==='POST'&&req.url==='/connect/'+form&&req.headers.origin===origin&&
        req.headers['content-type']==='application/x-www-form-urlencoded'){
        let body='';
        for await(const part of req){body+=part;if(body.length>2048)return message('Entrada demasiado grande.')}
        const creds=localClient(new URLSearchParams(body),project);
        if(!creds)return message('Comprueba el cliente local, el proyecto y el formato de los campos.');
        pending='';
        await saveOAuthClient(tenant,creds.clientId,creds.clientSecret,'local');
        await saveDeveloperToken(tenant,creds.developerToken,'local');
        await saveGeneral(tenant,{mccCustomerId:manager,syncEnabled:false},'local');
        const pair=pkcePair();
        pending=signAdsState(tenant,user.id);
        res.writeHead(303,{'Set-Cookie':pkceCookie(pair.verifier,false),Location:adsAuthUrl(creds.clientId,pending,pair.challenge,{loginHint:process.env.ADS_LOCAL_LOGIN_HINT})});
        res.end();return;
      }
      if(req.method!=='GET'||route.pathname!==ADS_OAUTH_CALLBACK_PATH)return message('Ruta no disponible.',404);
      const state=route.searchParams.get('state'),code=route.searchParams.get('code');
      const verifier=readCookie(req.headers.cookie??null,ADS_OAUTH_COOKIE);
      if(!code||!state||state!==pending||!verifier||verifyAdsState(state)?.tenantId!==tenant)return message('Sesión no válida o caducada.');
      pending='';
      res.setHeader('Set-Cookie',clearPkceCookie(false));
      const result=await completeOAuth(tenant,user,code,verifier);
      if(!['ok','ok-cambio'].includes(result.code))return message('Google no completó la autorización. Revisa los permisos.');
      const inspection=await inspectPausedAccount(tenant,trial,trial,'');
      const report=trialReport(inspection);
      if(!report)return message('Acceso OAuth concedido. No se pudo verificar el aislamiento. Escrituras bloqueadas.');
      connected=true;
      const note=inspection?.plannedResources===3?'Borrador local sin enviar · presupuesto independiente de 1 €/día, campaña y grupo pausados, sin anuncios.':'Sin borrador compatible.';
      message(`Campañas pausadas verificadas · ${report.campaigns}. Las ${report.protected} operaciones están bloqueadas sobre originales. Solo ${report.candidates} se pueden considerar para ensayos en copias aisladas. ${note} Sin cambios.`,200);
    }catch{message('No se pudo completar la comprobación. Escrituras bloqueadas.',502)}
    finally{busy=false}
  });
  server.listen(3217,'0.0.0.0',()=>console.log('Laboratorio preparado'));
  setTimeout(()=>process.exit(0),3600000).unref();
}
main().catch(()=>{console.error('Laboratorio no disponible');process.exit(1)});
