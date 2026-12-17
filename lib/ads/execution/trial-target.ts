// La configuración procede exclusivamente del proceso local, nunca del formulario.
export function trialTarget(config:unknown,requested:unknown):string|null {
  const valid=(id:unknown):id is string=>typeof id==='string'&&/^(?!0{10})[0-9]{10}$/.test(id);
  try {
    if(!valid(requested)||!config||typeof config!=='object')return null;
    const proto=Object.getPrototypeOf(config);
    if((proto!==null&&proto!==Object.prototype)||Reflect.ownKeys(config).length!==2)return null;
    const trial=Object.getOwnPropertyDescriptor(config,'trial')?.value;
    const analysis=Object.getOwnPropertyDescriptor(config,'analysis')?.value;
    return valid(analysis)&&valid(trial)&&trial!==analysis&&requested===trial?trial:null;
  } catch {return null}
}
