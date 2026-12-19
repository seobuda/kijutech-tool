'use client';
import { MORE_PPC_IDS, type PpcInput, type PpcInventory } from '@/lib/ads/ppc-types';

type Row = Record<string, unknown>;
type Extra = PpcInventory & {
  assets?: { id: string; type: string; text: string }[]; exclusions?: { id: string; kind: string; value: string }[];
  brands?: { id: string; name: string; excluded: boolean }[]; search?: { id: string; name: string }[]; subs?: string[];
  money?: { all: { id: string; name: string; daily: number }[] }; actions?: { id: string; name: string; primary: boolean; recent: number }[];
  goals?: { category: string; origin: string; biddable: boolean }[];
};
const box = 'w-full rounded border px-2 py-1 text-sm';
const has = (op: number, ...ids: number[]) => ids.includes(op);

  const toNum = (s: string) => (s === '' ? undefined : Number(s));
  const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="grid gap-1 text-xs">{label}{children}</label>;
  const Num = ({ num,put,k, label, step = '1' }: { put:(p:Row)=>void;num:(k:string)=>string;k: string; label: string; step?: string }) =>
    <Field label={label}><input type="number" step={step} min="0" className={box} value={num(k)} onChange={e => put({ [k]: toNum(e.target.value) })} /></Field>;
  const Txt = ({ str,put,k, label, type = 'text' }: { put:(p:Row)=>void;str:(k:string)=>string;k: string; label: string; type?: string }) =>
    <Field label={label}><input type={type} className={box} value={str(k)} onChange={e => put({ [k]: e.target.value || undefined })} /></Field>;
  const Sel = ({ str,put,k, label, opts }: { put:(p:Row)=>void;str:(k:string)=>string;k: string; label: string; opts: [string, string][] }) =>
    <Field label={label}><select className={box} value={str(k)} onChange={e => put({ [k]: e.target.value || undefined })}>
      <option value="">Elegir</option>{opts.map(([val, t]) => <option key={val} value={val}>{t}</option>)}</select></Field>;

export function PpcExtra({ x, v, set }: { x: PpcInput; v: PpcInventory; set: (patch: Partial<PpcInput>) => void }) {
  if (!MORE_PPC_IDS.some(n => n === x.op)) return null;
  const y = x as PpcInput & Row, w = v as Extra, op = x.op;
  const put = (p: Row) => set(p as Partial<PpcInput>);
  const str = (k: string) => (typeof y[k] === 'string' ? (y[k] as string) : '');
  const num = (k: string) => (typeof y[k] === 'number' ? String(y[k]) : '');
  const ad = v.ads.find(a => a.id === x.adId && a.groupId===x.groupId);
  const current=v.keywords.find(k=>k.id===x.criterionId&&k.groupId===x.groupId);
  const same=v.keywords.filter(k=>current&&k!==current&&k.status==='ENABLED'&&k.text.trim().toLowerCase()===current.text.trim().toLowerCase()&&k.match===current.match&&k.urls?.length&&JSON.stringify(k.urls)===JSON.stringify(current.urls)&&v.groups.some(g=>g.id===k.groupId&&g.status==='ENABLED'));
  const budget=w.money?.all.find(c=>c.id===x.campaignId);
  const campaigns = (w.money?.all ?? []).filter(c => c.id !== x.campaignId);

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {budget&&op>=33&&op<=39&&<p className="sm:col-span-2">Presupuesto actual · {budget.daily} {v.currency}/día</p>}
      {op===22&&current&&!same.length&&<p role="status">No hay otra palabra activa con la misma URL y concordancia.</p>}
      {has(op, 4, 5) && <><Num num={num} put={put} k="from" label="Desde (hora, L-V)" /><Num num={num} put={put} k="to" label="Hasta (hora, L-V)" /></>}
      {has(op, 4, 52) && <Sel str={str} put={put} k="target" label="Recurso" opts={(w.assets ?? []).filter(a => (op === 4) === (a.type === 'CALL')).map(a => [a.id, `${a.type} · ${a.text}`])} />}
      {has(op, 12, 16, 23) && <Field label="Términos (uno por línea)"><textarea rows={4} className={box}
        value={Array.isArray(y.terms) ? (y.terms as string[]).join('\n') : ''} onChange={e => put({ terms: e.target.value.split('\n') })} /></Field>}
      {op === 18 && <Sel str={str} put={put} k="criterionId" label="Negativa" opts={(w.exclusions ?? []).filter(e => e.kind === 'KEYWORD').map(e => [e.id, e.value])} />}
      {op === 22 && <Sel str={str} put={put} k="target" label="Palabra que se conserva" opts={same.map(k => [k.groupId+'~'+k.id, (v.groups.find(g=>g.id===k.groupId)?.name??'Grupo')+' · '+k.text+' · '+k.id])} />}
      {op === 23 && <><Num num={num} put={put} k="amount" label="Presupuesto diario autorizado" step="0.01" /><Num num={num} put={put} k="bid" label="CPC del grupo Marca" step="0.01" />
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={y.target === 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING'}
          onChange={e => put({ target: e.target.checked ? 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING' : undefined })} />Confirmo que no es publicidad política UE</label></>}
      {op === 31 && <><Sel str={str} put={put} k="target" label="Lista de marca" opts={(w.brands ?? []).filter(b => !b.excluded).map(b => [b.id, b.name])} />
        <Sel str={str} put={put} k="second" label="Campaña de marca activa" opts={(w.search ?? []).map(s => [s.id, s.name])} /></>}
      {op === 32 && <Sel str={str} put={put} k="target" label="Tipo de recomendación" opts={(w.subs ?? []).map(s => [s, s])} />}
      {op >= 33 && op <= 39 && <><Num num={num} put={put} k="amount" label="Nuevo presupuesto diario" step="0.01" /><Num num={num} put={put} k="cap" label="Tope mensual aprobado" step="0.01" /></>}
      {op === 35 && <Sel str={str} put={put} k="second" label="Otra campaña" opts={campaigns.map(c => [c.id, `${c.name} · ${c.daily}`])} />}
      {has(op, 38, 39) && <Txt str={str} put={put} k="reviewDate" label="Fecha de revisión" type="date" />}
      {has(op, 42, 43, 44) && <><Num num={num} put={put} k="amount" label="CPA objetivo" step="0.01" /><Num num={num} put={put} k="ceiling" label="Techo aprobado" step="0.01" /></>}
      {has(op, 46, 48, 49, 53) && <>
        {ad && <div className="text-xs sm:col-span-2"><p>Titulares {ad.headlines.map((h, i) => `${i}·${h}`).join(' | ')}</p>
          <p>Descripciones {ad.descriptions.map((d, i) => `${i}·${d}`).join(' | ')}</p></div>}
        <Num num={num} put={put} k="index" label="Posición (desde 0)" />
        {op !== 49 && <Txt str={str} put={put} k="headline" label="Nuevo titular" />}
        {op !== 48 && <Txt str={str} put={put} k="description" label="Nueva descripción" />}
      </>}
      {has(op, 50, 51) && <Txt str={str} put={put} k="headline" label={op === 50 ? 'Texto del enlace' : 'Texto destacado'} />}
      {has(op, 50, 58) && <Txt str={str} put={put} k="url" label="URL HTTPS" type="url" />}
      {has(op, 59, 60) && <Sel str={str} put={put} k="target" label="Acción de conversión" opts={(w.actions ?? []).map(a => [a.id, `${a.name}${a.primary ? ' · principal' : ''}`])} />}
      {op === 60 && <Sel str={str} put={put} k="second" label="Nueva acción principal" opts={(w.actions ?? []).filter(a => !a.primary && a.recent > 0).map(a => [a.id, a.name])} />}
      {op === 61 && <><Txt str={str} put={put} k="start" label="Inicio" type="date" /><Txt str={str} put={put} k="end" label="Fin (no incluido)" type="date" /></>}
      {op === 65 && <Sel str={str} put={put} k="target" label="Objetivo" opts={(w.goals ?? []).filter(g => !g.biddable).map(g => [`${g.category}~${g.origin}`, `${g.category} · ${g.origin}`])} />}
      {op === 56 && <p className="text-xs text-warning-strong sm:col-span-2">La campaña quedará en pausa hasta revisar el formulario.</p>}
      {has(op, 32, 59, 60) && <p className="text-xs text-warning-strong sm:col-span-2">Este cambio afecta a toda la cuenta.</p>}
      <Field label="Evidencia de aprobación (mín. 12 caracteres, sin datos personales)">
        <textarea rows={2} required minLength={12} maxLength={300} className={box} value={str('evidence')} onChange={e => put({ evidence: e.target.value || undefined })} />
      </Field>
    </div>
  );
}
