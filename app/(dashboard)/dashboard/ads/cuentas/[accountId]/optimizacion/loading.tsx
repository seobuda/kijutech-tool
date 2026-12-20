export default function Loading(){
  return <section role="status" className="space-y-3 p-4 text-sm">
    Comprobando datos de la cuenta…
    {[1,2,3].map(n=><div key={n} className="h-16 animate-pulse rounded-lg bg-muted" />)}
  </section>;
}
