import { Contacto, Titular } from '../titular';

export const metadata = { title: 'Política de privacidad de Brain', description: 'Qué datos utiliza Brain, para qué los utiliza y cómo ejercer tus derechos o retirar el acceso de Google.' };

export default function Privacidad() {
  return (
    <article>
      <h1>Política de privacidad de Brain</h1>
      <p className="text-sm text-muted-foreground">Última actualización · 19 de diciembre de 2026</p>
      <h2>Quién trata tus datos</h2>
      <Titular />
      <p>El titular es responsable de la gestión de usuarios, la seguridad de Brain y la relación de la agencia con sus clientes. Cuando Kijutech gestiona datos personales por cuenta de un cliente, actúa como encargado del tratamiento conforme a sus instrucciones. En ese caso, el cliente determina los fines del tratamiento.</p>
      <h2>Qué información utilizamos y por qué</h2>
      <p>Para gestionar el acceso utilizamos nombre, correo profesional, rol y una huella de la contraseña. Registramos intentos de acceso, direcciones IP y actividad para detectar abusos, resolver incidencias y comprobar quién autorizó un cambio. Brain utiliza una cookie de sesión necesaria para mantener el acceso y guarda en el navegador la preferencia de apariencia.</p>
      <p>Para prestar los servicios contratados gestionamos contactos profesionales, proyectos, tareas, comunicaciones, informes y resultados de campañas. Si el cliente conecta su CRM, podemos tratar datos de contacto de interesados, identificadores de clic, formularios, etapas comerciales y conversiones para atribuir resultados a la publicidad.</p>
      <p>Las bases jurídicas son la ejecución del contrato cuando eres parte de él, las obligaciones legales aplicables y el interés legítimo en organizar el trabajo, mantener la seguridad y atender contactos profesionales. Cuando se requiera consentimiento, podrás retirarlo sin afectar al tratamiento anterior. Sin los datos de identificación necesarios no podemos darte acceso.</p>
      <h2>Acceso a Google y uso de sus datos</h2>
      <p>Mediante OAuth, Google muestra los permisos solicitados. Brain recibe el correo y el estado de verificación para identificar la conexión, junto con credenciales de autorización para mantener la sincronización. No recibe tu contraseña de Google.</p>
      <p>El permiso de Google Ads permite consultar y gestionar cuentas publicitarias. Brain identifica las cuentas accesibles y, en las seleccionadas, consulta campañas, anuncios, palabras clave, términos de búsqueda, segmentación, presupuestos, gasto, conversiones e historial de cambios. Usa estos datos para detectar incidencias, mostrar resultados, elaborar informes y proponer mejoras. Las operaciones de optimización requieren permisos internos y confirmación de una persona autorizada.</p>
      <p>Si se conectan por separado, Search Console y Analytics aportan datos de búsquedas, visitas y eventos para analizar el rendimiento web. El permiso de gestión de Perfil de Empresa permite trabajar con las fichas y reseñas autorizadas. Cada integración se utiliza para las funciones que el equipo haya habilitado.</p>
      <p>El uso y la transferencia de información recibida de las API de Google se rigen por la <a href="https://developers.google.com/terms/api-services-user-data-policy">política de datos de usuario de los servicios API de Google</a>, incluidos sus requisitos de uso limitado. No vendemos esos datos ni los utilizamos para crear perfiles publicitarios propios o entrenar modelos de inteligencia artificial de uso general.</p>
      <h2>Quién puede recibir información</h2>
      <p>El personal autorizado accede según sus funciones. Podemos compartir resultados con el cliente correspondiente y utilizar proveedores de alojamiento, copias de seguridad y soporte. Según las funciones activas, Brain puede enviar información de tareas o avisos a ClickUp, Telegram o servicios de correo, y contenido necesario para análisis y borradores a proveedores de IA como OpenAI, Anthropic o Google. Los resultados requieren revisión humana.</p>
      <p>Algunos proveedores pueden tratar información fuera del Espacio Económico Europeo. Cuando proceda, la transferencia debe basarse en una decisión de adecuación o en garantías como las cláusulas contractuales tipo de la Comisión Europea. Puedes solicitar información sobre los proveedores aplicables y una copia de las garantías en <Contacto />.</p>
      <h2>Seguridad, conservación y eliminación</h2>
      <p>Brain utiliza HTTPS, permisos por rol y cifrado para los tokens de renovación de Google Ads. Conservamos los datos de acceso mientras sean necesarios para gestionar la cuenta y los de proyectos e informes durante la prestación y seguimiento del servicio. Los registros de seguridad se conservan según las necesidades de investigación y auditoría. Al terminar su finalidad se eliminan o anonimizan, salvo los que deban mantenerse bloqueados durante los plazos legales o de reclamación. Las copias de seguridad se retiran según su ciclo de rotación.</p>
      <p>Puedes retirar la autorización en las <a href="https://myaccount.google.com/connections">conexiones de tu cuenta de Google</a>. El administrador también puede desconectar Google Ads en Brain. Desconectar impide nuevas consultas con esa autorización. Para solicitar la eliminación de datos ya importados, escribe a <Contacto /> e indica la cuenta o proyecto afectado, sin enviar contraseñas ni claves.</p>
      <h2>Tus derechos</h2>
      <p>Puedes solicitar acceso, rectificación, supresión, limitación, oposición y, cuando corresponda, portabilidad escribiendo a <Contacto />. Podemos pedir la información necesaria para verificar tu identidad. Si el responsable es nuestro cliente, le trasladaremos la solicitud. También puedes presentar una reclamación ante la <a href="https://www.aepd.es/">Agencia Española de Protección de Datos</a>.</p>
    </article>
  );
}
