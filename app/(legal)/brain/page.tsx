export const metadata = { title: 'Brain', description: 'Cómo utiliza KijuTech Brain para gestionar proyectos y cuentas de Google Ads.' };

export default function BrainPage() {
  return (
    <article>
      <h1>Brain, la herramienta interna de KijuTech</h1>
      <p>El equipo de la agencia utiliza Brain para coordinar proyectos, analizar resultados y preparar informes para sus clientes. El acceso está reservado a las personas que autoriza la agencia.</p>
      <h2>Cómo se conecta con Google Ads</h2>
      <p>Un administrador conecta una cuenta de Google mediante OAuth. Brain utiliza el correo para identificar la conexión y consulta las cuentas publicitarias accesibles para que el equipo elija cuáles gestionar.</p>
      <p>En las cuentas seleccionadas, el equipo compara gasto, clics y conversiones, investiga incidencias y revisa propuestas de optimización. Por ejemplo, puede detectar horas con gasto sin conversiones y revisar el horario de una campaña.</p>
      <h2>Quién decide los cambios</h2>
      <p>El administrador habilita las escrituras por cuenta y designa a las personas autorizadas. Para aplicar una propuesta desde Brain, una de ellas debe revisar el cambio concreto y confirmarlo. Brain registra el resultado para su comprobación.</p>
      <p>Consulta la <a href="/privacidad">política de privacidad</a> para conocer el uso de los datos y cómo retirar el acceso de Google.</p>
    </article>
  );
}
