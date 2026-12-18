const valid=(value:unknown):value is string=>{
  if(typeof value!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(value))return false;
  const day=new Date(value+'T00:00:00Z');
  return Number.isFinite(day.getTime())&&day.toISOString().slice(0,10)===value;
};
export function trialDate(input:unknown,today:string) {
  return valid(input)&&valid(today)&&input<=today?input:null;
}
