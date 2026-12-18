import Link from 'next/link';

export function LegalFooter() {
  const style = 'inline-flex min-h-10 items-center underline-offset-4 hover:underline focus-visible:underline';
  return (
    <footer className="mt-5 border-t pt-2">
      <nav aria-label="Información legal" className="flex flex-wrap items-center justify-center gap-x-4 text-xs text-muted-foreground">
        <Link className={style} href="/brain">Sobre Brain</Link>
        <Link className={style} href="/privacidad">Política de privacidad</Link>
        <Link className={style} href="/condiciones">Condiciones del servicio</Link>
      </nav>
    </footer>
  );
}
