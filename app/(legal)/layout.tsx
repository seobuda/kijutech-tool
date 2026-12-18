import Link from 'next/link';
import { LegalFooter } from '@/components/legal-footer';

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div lang="es" className="mx-auto max-w-3xl px-5 pb-8 sm:px-10">
      <header className="flex items-center justify-between gap-3 border-b py-5">
        <Link href="/brain" className="flex items-center gap-2 font-semibold">
          <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-brand text-white">K</span>
          Brain <span className="text-sm font-normal text-muted-foreground">KijuTech</span>
        </Link>
        <Link href="/sign-in" className="text-sm font-medium underline underline-offset-4">Iniciar sesión</Link>
      </header>
      <main className="py-10 leading-7 text-pretty [&_h1]:mb-4 [&_h1]:text-3xl [&_h1]:font-semibold [&_h1]:tracking-tight [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_p]:mt-3 [&_a]:underline [&_a]:underline-offset-4 [&_a]:break-words">
        {children}
      </main>
      <LegalFooter />
    </div>
  );
}
