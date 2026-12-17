// Solo el formulario del laboratorio local. No registrar el cuerpo ni devolverlo al navegador.
export function localClient(body:URLSearchParams,project:string) {
  if(!/^[0-9]{6,20}$/.test(project))return null;
  for(const key of body.keys()){
    if(!['clientId','clientSecret','developerToken'].includes(key)||body.getAll(key).length!==1)return null;
  }
  const clientId=body.get('clientId'),clientSecret=body.get('clientSecret'),developerToken=body.get('developerToken')||null;
  if(!clientId||!clientId.startsWith(project+'-')||!/^\d{6,20}-[a-z0-9]{8,100}\.apps\.googleusercontent\.com$/.test(clientId))return null;
  if(!clientSecret||!/^[-\w]{12,100}$/.test(clientSecret))return null;
  if(developerToken&&!/^[-\w]{10,64}$/.test(developerToken))return null;
  return {clientId,clientSecret,developerToken};
}
