import { Contacto, Titular } from '../titular';

export const metadata = { title: 'Condiciones del servicio de Brain', description: 'Reglas de acceso, uso de las integraciones y responsabilidades de las personas autorizadas en Brain.' };

export default function Condiciones() {
  return (
    <article>
      <h1>Condiciones del servicio de Brain</h1>
      <p className="text-sm text-muted-foreground">Última actualización · 19 de diciembre de 2026</p>
      <h2>Titular y finalidad</h2>
      <Titular />
      <p>Brain es la herramienta interna de Kijutech para coordinar el trabajo de la agencia, gestionar proyectos y analizar y optimizar cuentas publicitarias. Estas condiciones regulan el uso de la aplicación. Los servicios contratados por cada cliente se rigen además por su acuerdo con la agencia.</p>
      <h2>Acceso y uso autorizado</h2>
      <p>El administrador crea cuentas personales y asigna permisos. No hay registro público. Utiliza únicamente tu cuenta y los recursos que te correspondan. No compartas credenciales, extraigas información para fines ajenos al servicio ni intentes eludir las restricciones de acceso. Comunica cualquier uso no autorizado a <Contacto />.</p>
      <h2>Google Ads y otras integraciones</h2>
      <p>Conecta solo cuentas para las que tengas autorización. Revisa los permisos que muestra Google y respeta las políticas del proveedor y los límites acordados con el cliente. Puedes retirar el acceso desde las <a href="https://myaccount.google.com/connections">conexiones de Google</a>. La retirada no revierte cambios ya realizados ni detiene las campañas que sigan activas en Google Ads.</p>
      <p>Antes de confirmar una propuesta, comprueba la cuenta, la campaña, el periodo analizado y el efecto previsto. Los cambios pueden afectar al gasto, la cobertura y los resultados. El anunciante mantiene su relación de facturación con Google. Si Brain no puede verificar el resultado, revisa el historial de Google Ads antes de repetir la operación.</p>
      <h2>Recomendaciones y disponibilidad</h2>
      <p>Los informes dependen de la actualización de las fuentes y de sus límites de consulta. Las recomendaciones, incluidas las generadas con IA, pueden contener errores y requieren revisión profesional. No se garantiza un volumen de ventas, conversiones ni ahorro determinado. El servicio puede interrumpirse por mantenimiento, incidencias o cambios en las API externas.</p>
      <h2>Confidencialidad y derechos sobre el contenido</h2>
      <p>Los datos e informes de clientes son confidenciales. El acceso a Brain no transmite derechos de propiedad sobre la aplicación, las marcas ni los contenidos de terceros. Utiliza los materiales únicamente dentro del encargo autorizado y conforme a la <a href="/privacidad">política de privacidad</a>.</p>
      <h2>Fin del acceso y cambios en las condiciones</h2>
      <p>Kijutech puede restringir o retirar el acceso cuando finalice la autorización, se incumplan estas condiciones o exista un riesgo de seguridad. Publicaremos aquí las modificaciones con su fecha de actualización y comunicaremos los cambios relevantes a las personas afectadas.</p>
      <h2>Legislación y contacto</h2>
      <p>Se aplica la legislación española, sin perjuicio de las normas imperativas que correspondan. Para resolver dudas o comunicar una incidencia, escribe a <Contacto />.</p>
    </article>
  );
}
