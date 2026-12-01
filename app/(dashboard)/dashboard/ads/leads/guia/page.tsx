import Link from 'next/link';
import { ArrowLeft, BookOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { requirePagePermission } from '@/lib/auth/permissions';
import { FINAL_URL_SUFFIX, LEAD_CAPTURE_SCRIPT, LEAD_CAPTURE_VERSION } from '@/lib/ads/lead-capture-script';
import { CopyBox } from './copy-box';

export const dynamic = 'force-dynamic';

// Google Ads · guía de instalación del script de captura (paso 0b, MED-05, MED-15) para el equipo de web. El script se
// pega en la web del cliente; nunca se carga desde nuestra herramienta.
export default async function AdsLeadsGuidePage() {
  await requirePagePermission('view');
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={BookOpen}
        title="Guía: capturar el identificador de clic"
        description={`Script v${LEAD_CAPTURE_VERSION}. Lo instala el equipo de web, con un encargo por cliente y SOLO en clientes autorizados (Leads → cliente). Lo que no se captura hoy no se recupera.`}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/leads">
              <ArrowLeft aria-hidden /> Volver a Leads
            </Link>
          </Button>
        }
      />
      <Section title="1. Antes de empezar">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>El cliente está autorizado en la herramienta (consulta legal hecha y contrato de encargo). Si no, no se instala.</li>
          <li>La web tiene un banner de cookies que usa el modo de consentimiento de Google (gtag «consent update»), o el banner puede llamar a <code>KijuClick.consent(datosDeUsuario, personalizacion)</code>. Sin consentimiento, el script no guarda nada en el navegador.</li>
          <li>Sector sensible (clínicas, abogados…): no se instala sin el permiso expreso tras la asesoría.</li>
        </ul>
      </Section>
      <Section title="2. Pegar el script" description="En la web (antes de </body>), en el contenedor de etiquetas (etiqueta HTML personalizada en todas las páginas, que se dispare después del banner) o en GoHighLevel: Embudo → Ajustes → Código de seguimiento (pie de página).">
        <CopyBox text={LEAD_CAPTURE_SCRIPT} label="Copiar el script" />
      </Section>
      <Section title="3. Decirle qué formularios rellenar">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>
            Añade <code>data-kj-click</code> a cada formulario de contacto: <code>&lt;form data-kj-click …&gt;</code>. O, antes del script, <code>&lt;script&gt;window.KJ_CLICK = {'{'} forms: &apos;#contacto, .form-presupuesto&apos; {'}'};&lt;/script&gt;</code>. No lo pongas en boletines, buscadores ni chats: el identificador no debe salir a terceros.
          </li>
          <li>
            Los formularios de GoHighLevel incrustados (iframe de leadconnectorhq.com o msgsndr.com) se rellenan solos. En los formularios propios de GoHighLevel, crea campos ocultos con estos nombres de consulta: <code>gclid</code>, <code>gbraid</code>, <code>wbraid</code>, <code>kj_ct</code>, <code>kj_consent</code>, <code>kj_cp</code>, <code>kj_cid</code>.
          </li>
          <li>Si el formulario no va a GoHighLevel (lo procesa la web), que el envío incluya esos campos ocultos hacia GoHighLevel o díselo a Ads: sin ellos no hay enlace.</li>
        </ul>
      </Section>
      <Section title="4. Sufijo de URL final en Google Ads" description="Para saber la campaña de cada lead sin pedir nada a Google. Cuenta → Configuración de la cuenta → Seguimiento → Sufijo de URL final (lo pone el gestor de Ads).">
        <CopyBox text={FINAL_URL_SUFFIX} label="Copiar el sufijo" />
        <p className="mt-2 text-xs text-muted-foreground">No cambies utm_campaign: los informes de Analytics siguen por nombre.</p>
      </Section>
      <Section title="5. Comprobar">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>En Leads → el cliente → «Comprobar ahora»: pide las landings con gasto con un identificador de prueba y mira si sobrevive a las redirecciones y si se ve el script.</li>
          <li>
            Con el permiso del cliente marcado en la herramienta (crea un contacto en su CRM y puede disparar sus automatizaciones de SMS o correo): abre la landing con <code>?gclid=</code> + el código de prueba que sale en la página del cliente, acepta las cookies y envía el formulario. Al día siguiente la instalación sale «verificada». Borra después el contacto de prueba del CRM.
          </li>
          <li>Con el tiempo, la columna «Fuga» debe bajar del 20 %.</li>
        </ol>
      </Section>
    </PageContainer>
  );
}
