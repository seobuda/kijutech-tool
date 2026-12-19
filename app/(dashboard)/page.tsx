import { ArrowRight, ArrowUpRight, ChartNoAxesCombined, FileText, FolderKanban, ScanSearch } from 'lucide-react';
import { BrainDemo } from './brain-demo';

export const metadata = {
  title: 'Brain · Gestión de campañas y proyectos para agencias',
  description: 'Descubre cómo KijuTech utiliza Brain para coordinar el trabajo de la agencia, analizar Google Ads y preparar mejoras e informes para sus clientes.',
};

const tools = [
  [FolderKanban, 'Clientes y proyectos', 'Reúne la información del cliente, consulta las tareas del equipo y recupera el contexto antes de cada reunión.'],
  [ChartNoAxesCombined, 'Google Ads', 'Compara el gasto y las conversiones de cada campaña. Investiga búsquedas, horarios y ubicaciones antes de cambiar la inversión.'],
  [ScanSearch, 'Posicionamiento orgánico', 'Revisa la evolución de las consultas y las páginas de cada proyecto para decidir qué contenidos necesitan atención.'],
  [FileText, 'Informes de cliente', 'Prepara el cierre del mes con cifras, cambios y próximos pasos. El equipo puede revisar la explicación antes de compartirla.'],
] as const;

const steps = [
  ['Detecta una oportunidad', 'Brain compara los resultados y señala patrones que merece la pena investigar, como una franja con gasto y sin conversiones.'],
  ['Decide con contexto', 'Revisa los datos y la propuesta. Para aplicar un cambio compatible desde Brain, una persona autorizada debe confirmar la operación concreta.'],
  ['Comprueba el resultado', 'Consulta el registro del cambio y vuelve a comparar los resultados cuando la campaña haya acumulado datos suficientes.'],
] as const;

const contact = 'mailto:hola@kijutech.com?subject=Quiero%20conocer%20Brain';
const wrap = 'mx-auto max-w-6xl px-5 sm:px-8';
const title = 'text-balance text-3xl font-semibold tracking-tight sm:text-4xl';
const copy = 'mt-3 max-w-prose leading-7 text-muted-foreground';
const button = 'inline-flex items-center gap-3 rounded-xl bg-brand px-5 py-3 text-sm font-medium text-brand-foreground hover:underline underline-offset-4';

export default function HomePage() {
  return <>
    <header className={wrap}>
      <nav aria-label="Principal" className="flex items-center justify-between gap-3 border-b py-5 text-sm font-medium">
        <a href="/" className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-brand text-brand-foreground">K</span>
          Brain <span className="hidden text-sm font-normal text-muted-foreground sm:inline">por KijuTech</span>
        </a>
        <div className="hidden gap-7 md:flex">
          <a className="hover:underline" href="#funciones">Funciones</a>
          <a className="hover:underline" href="#proceso">Cómo funciona</a>
          <a className="hover:underline" href="#datos">Uso de datos</a>
        </div>
        <a className="flex items-center gap-2 rounded-lg border px-4 py-2 hover:bg-muted" href="/sign-in">Iniciar sesión <ArrowUpRight size={16} aria-hidden /></a>
      </nav>
    </header>
    <main>
      <div className={wrap+' grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-2 lg:gap-14 lg:py-24'}>
        <div>
          <p className="font-medium text-brand">Brain para agencias de marketing</p>
          <h1 className="mt-5 text-balance text-5xl font-semibold leading-[1.04] tracking-[-0.05em] sm:text-6xl lg:text-7xl">Cada cuenta con un próximo paso claro.</h1>
          <p className="mt-6 max-w-lg text-lg leading-8 text-muted-foreground">Brain reúne campañas, proyectos y tareas para que tu equipo sepa qué revisar hoy, por qué importa y cómo explicárselo al cliente.</p>
          <div className="mt-8 flex flex-wrap items-center gap-6">
            <a className={button} href={contact}>Solicitar una demo <ArrowRight size={17} aria-hidden /></a>
            <a className="text-sm font-medium underline underline-offset-4" href="#funciones">Explorar funciones</a>
          </div>
        </div>
        <BrainDemo />
      </div>
      <section id="funciones" className="border-y bg-muted/40">
        <div className={wrap+' py-16 sm:py-20'}>
          <h2 className={title}>El trabajo de la agencia, en un solo lugar</h2>
          <p className={copy}>Así utiliza hoy Brain el equipo de KijuTech.</p>
          <div className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {tools.map(([Icon,name,detail])=><div key={name}>
              <Icon size={24} className="text-brand" aria-hidden />
              <h3 className="mt-5 text-lg font-semibold tracking-tight">{name}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{detail}</p>
            </div>)}
          </div>
        </div>
      </section>
      <div className={wrap}>
        <section id="proceso" className="grid gap-10 py-16 sm:py-24 lg:grid-cols-2">
          <div>
            <p className="mb-3 font-medium text-brand">Google Ads</p>
            <h2 className={title}>De la primera señal al cambio verificado</h2>
            <p className={copy}>El administrador decide qué cuentas admiten cambios y quién puede aplicarlos. El resto del equipo trabaja según sus permisos.</p>
          </div>
          <ol className="divide-y">
            {steps.map(([name,detail],i)=><li className="flex gap-5 py-6 first:pt-0 last:pb-0" key={name}>
              <span className="font-mono text-brand">0{i+1}</span>
              <div><h3 className="text-lg font-semibold">{name}</h3><p className={copy}>{detail}</p></div>
            </li>)}
          </ol>
        </section>
        <section id="datos" className="border-y py-16">
          <h2 className={title}>Cómo usa Brain los datos de Google</h2>
          <div className="mt-4 grid gap-5 md:grid-cols-2 md:gap-12">
            <p className={copy}>Un administrador autoriza la conexión mediante Google OAuth. Brain utiliza el correo para identificar la conexión, muestra las cuentas de Google Ads accesibles y permite elegir cuáles gestionar.</p>
            <p className={copy}>En las cuentas elegidas, Brain consulta campañas, búsquedas, gasto y conversiones para detectar incidencias, elaborar informes y proponer mejoras. Solo aplica operaciones autorizadas y registra el resultado.</p>
          </div>
          <div className="mt-6 flex flex-wrap gap-5 text-sm font-medium underline underline-offset-4">
            <a href="/privacidad">Política de privacidad y retirada del acceso</a>
            <a href="/brain">Más sobre la conexión con Google Ads</a>
          </div>
        </section>
        <section className="grid gap-6 py-16 sm:py-20 md:grid-cols-2">
          <div>
            <p className="mb-3 font-medium text-brand">En desarrollo</p>
            <h2 className={title}>Del primer contacto a la venta</h2>
          </div>
          <p className="max-w-prose leading-7 text-muted-foreground">Queremos ampliar la integración con GoHighLevel para comparar campañas según el avance de los contactos por las etapas de cada negocio. También prevemos ampliar las recomendaciones que el equipo puede aplicar directamente desde Brain.</p>
        </section>
        <section className="rounded-3xl bg-foreground px-6 py-14 text-center text-background sm:py-20">
          <h2 className={title}>¿Cómo encajaría Brain en tu agencia?</h2>
          <p className="mx-auto mt-4 max-w-xl leading-7">Brain es la plataforma interna de KijuTech. El acceso está reservado a usuarios autorizados. Escríbenos para solicitar una demostración o consultar la disponibilidad para tu equipo.</p>
          <a className="mt-7 inline-flex items-center gap-3 rounded-xl bg-background px-5 py-3 font-medium text-foreground hover:underline" href={contact}>hola@kijutech.com <ArrowUpRight size={17} aria-hidden /></a>
        </section>
      </div>
    </main>
    <footer className={wrap+' flex flex-wrap items-center gap-x-6 gap-y-3 py-10 text-sm text-muted-foreground'}>
      <span className="mr-auto font-medium text-foreground">Brain · KijuTech</span>
      <a className="hover:underline" href="/privacidad">Política de privacidad</a>
      <a className="hover:underline" href="/condiciones">Condiciones del servicio</a>
      <a className="hover:underline" href="/sign-in">Iniciar sesión</a>
    </footer>
  </>;
}
